import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { FunctionDeclaration } from '@google/genai';
import { executeCode } from './codeRunner.ts';
import { storage } from './storage.ts';
import { buildMemoryContextPrompt, resolveConversationReferences } from './memoryManager.ts';
import { validateAutomatonTransitions, verifyAndAutoRepairResponse } from './verificationAgent.ts';
import { verifyAnswer } from '../src/utils/mathVerificationEngine.ts';
import {
  buildDeterministicVisualizerFromPrompt,
  normalizeVisualizerSpec,
} from '../src/utils/universalVisualizerEngine.ts';
import { extractVisualContentFromText } from '../src/utils/visualContentParser.ts';
import type { VisualContentData, VisualizerSpec, VoiceNote } from '../src/types.ts';

export interface ToolChainResult {
  text: string;
  language: string;
  visualContent?: VisualContentData;
  citations?: { title: string; url: string }[];
  followUps?: string[];
  toolCalls?: string[];
  savedNote?: VoiceNote;
}

function detectReplyLanguage(text: string): string {
  if (/[\u0C00-\u0C7F]/.test(text)) return 'te';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn';
  if (/[\u0D00-\u0D7F]/.test(text)) return 'ml';
  if (/[\u0980-\u09FF]/.test(text)) return 'bn';
  if (/[\u0600-\u06FF]/.test(text)) return 'ur';
  return 'en';
}

function extractFollowUpsLocal(rawText: string): {
  textWithoutFollowUps: string;
  followUps: string[];
} {
  if (!rawText) return { textWithoutFollowUps: '', followUps: [] };
  const match = rawText.match(/\[FOLLOWUPS:\s*([^\]]+)\]\s*$/i);
  if (!match) {
    return {
      textWithoutFollowUps: rawText.replace(/\[FOLLOWUPS:[^\]]*$/i, '').trim(),
      followUps: [],
    };
  }
  const followUps = match[1]
    .split('|')
    .map((s) => s.trim().replace(/^["']|["']$/g, ''))
    .filter((s) => s.length >= 3 && s.length <= 70)
    .slice(0, 3);
  return {
    textWithoutFollowUps: rawText.slice(0, match.index).trim(),
    followUps,
  };
}

export function isExplicitSaveNoteIntent(userMessage: string): boolean {
  const msg = (userMessage || '').toLowerCase();
  return /\b(save\s+(a\s+|this\s+|it\s+(?:as|to)\s+)?(study\s+)?notes?|save\s+to\s+notes?|cheat\s*-?\s*sheet|add\s+to\s+(?:my\s+)?notes?|create\s+(?:a\s+)?study\s+note)\b/i.test(
    msg
  );
}

/**
 * Triggers multi-step end-to-end tool chaining ONLY for explicit multi-step workflows
 * or save-note / cheat-sheet study requests so normal casual Q&A stays fast single-turn.
 */
export function detectToolChainIntent(userMessage: string): boolean {
  const msg = (userMessage || '').trim();
  if (msg.length < 12) return false;

  if (isExplicitSaveNoteIntent(msg)) return true;

  if (
    /\b(end[\s-]+to[\s-]+end|research\s+and|visualize\s+and\s+test|verify\s+and\s+save|test\s+and\s+save)\b/i.test(
      msg
    )
  ) {
    return true;
  }

  let domains = 0;
  if (/\b(research|search|look\s+up|find\s+out|compare)\b/i.test(msg)) domains++;
  if (
    /\b(visualize|visualizer|animate|simulate|simulation|diagram|flowchart|turing|dfa|nfa|step[\s-]+by[\s-]+step)\b/i.test(
      msg
    )
  ) {
    domains++;
  }
  if (/\b(code|python|javascript|program|script|run|execute|test)\b/i.test(msg)) domains++;
  if (/\b(save|note|notes|cheat\s*-?\s*sheet|summary\s+sheet)\b/i.test(msg)) domains++;

  return domains >= 2;
}

export function maybeAutoSaveStudyNote(params: {
  userId: string;
  userMessage: string;
  replyText: string;
  visualContent?: VisualContentData;
  existingNote?: VoiceNote;
}): VoiceNote | undefined {
  if (params.existingNote) return params.existingNote;
  if (!isExplicitSaveNoteIntent(params.userMessage)) return undefined;

  const titleFromVisual = params.visualContent?.title?.trim();
  const cleanPromptTitle = params.userMessage
    .replace(/\b(please|and\s+save.*|save\s+(?:a\s+|this\s+|it\s+)?(?:to\s+)?(?:study\s+)?notes?.*)\b/gi, '')
    .trim()
    .slice(0, 64);
  const title = titleFromVisual || cleanPromptTitle || 'Modi Cheat Sheet Note';

  const tags = ['Study', 'Cheat-Sheet'];
  if (params.visualContent?.type) {
    tags.push(params.visualContent.type.toUpperCase());
  }

  const contentParts: string[] = [];
  if (params.replyText?.trim()) {
    contentParts.push(params.replyText.trim().slice(0, 1200));
  }
  if (params.visualContent?.type === 'code' && params.visualContent.executionOutput) {
    contentParts.push(`Verified Output:\n${params.visualContent.executionOutput.slice(0, 350)}`);
  }
  if (params.visualContent?.automatonVerification?.summary) {
    contentParts.push(params.visualContent.automatonVerification.summary);
  }

  return storage.addNote({
    userId: params.userId,
    title,
    content: contentParts.join('\n\n') || 'Saved study note from Modi.',
    tags: Array.from(new Set(tags)).slice(0, 5),
    visualContent: params.visualContent,
    sourceSessionTitle: title,
  });
}

function buildToolDeclarations(enableWebSearch: boolean): FunctionDeclaration[] {
  const decls: FunctionDeclaration[] = [];

  if (enableWebSearch) {
    decls.push({
      name: 'web_research',
      description:
        'Search the web with Google Grounding for up-to-date facts, benchmarks, definitions, or references before building an explanation or visualizer.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'Focused search query to research.',
          },
        },
        required: ['query'],
      },
    });
  }

  decls.push(
    {
      name: 'run_and_verify_code',
      description:
        'Execute Python or JavaScript code in the isolated sandbox to verify syntax, logic, and actual stdout before presenting it to the user.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          language: {
            type: Type.STRING,
            description: 'Programming language: "python" or "javascript".',
          },
          title: {
            type: Type.STRING,
            description: 'Short descriptive title for the code snippet.',
          },
          code: {
            type: Type.STRING,
            description: 'Complete runnable Python or JavaScript code.',
          },
          stdin: {
            type: Type.STRING,
            description: 'Optional stdin input if the script calls input().',
          },
        },
        required: ['language', 'code'],
      },
    },
    {
      name: 'build_visualizer',
      description:
        'Create and validate an interactive step-by-step Universal Visualizer (sorting, searching, BFS/DFS/Dijkstra, stack/queue, DP matrix, CPU scheduling timeline, or math/physics canvas).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          topic_or_prompt: {
            type: Type.STRING,
            description: 'Algorithm or concept name and optional sample input.',
          },
          visualizer_json: {
            type: Type.STRING,
            description:
              'Optional JSON string matching VisualizerSpec {mode, title, subtitle, inputLabel, defaultInput, pseudocode, frames}. Leave empty for known algorithms to use the built-in engine.',
          },
        },
        required: ['topic_or_prompt'],
      },
    },
    {
      name: 'verify_automaton_or_math',
      description:
        'Verify a Mermaid DFA/NFA/Turing Machine diagram using the step simulator OR deterministically verify a math/MCQ answer.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          kind: {
            type: Type.STRING,
            description: '"automaton" or "math"',
          },
          title: {
            type: Type.STRING,
            description: 'Title of the automaton diagram or math problem.',
          },
          mermaid_code: {
            type: Type.STRING,
            description: 'Mermaid flowchart LR automaton code when kind is "automaton".',
          },
          problem_text: {
            type: Type.STRING,
            description: 'Original math problem text when kind is "math".',
          },
          solution_text: {
            type: Type.STRING,
            description: 'Worked math solution text when kind is "math".',
          },
          claimed_answer: {
            type: Type.STRING,
            description: 'Claimed final answer string when kind is "math".',
          },
        },
        required: ['kind'],
      },
    },
    {
      name: 'save_study_note',
      description:
        'Save a clean cheat-sheet study note into the user Study Notes history with concise takeaways, complexity/formulas, and attached visual/verified code.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: 'Concise study note title.',
          },
          content: {
            type: Type.STRING,
            description: 'Well-structured cheat-sheet summary, key rules, and takeaways.',
          },
          tags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '2 to 4 short topic tags.',
          },
        },
        required: ['title', 'content'],
      },
    }
  );

  return decls;
}

export async function runEndToEndToolChain(params: {
  client: GoogleGenAI;
  userId: string;
  userMessage: string;
  conversationHistory: { role: 'user' | 'assistant'; text: string }[];
  enableWebSearch?: boolean;
  languageMode?: string;
  onStatusUpdate?: (statusText: string) => void;
}): Promise<ToolChainResult | null> {
  const {
    client,
    userId,
    userMessage,
    conversationHistory,
    enableWebSearch = true,
    languageMode = 'auto',
    onStatusUpdate,
  } = params;

  const { enhancedPrompt } = resolveConversationReferences(userId, userMessage);
  const toolDeclarations = buildToolDeclarations(enableWebSearch);
  const toolCalls: string[] = [];
  const collectedCitations: { title: string; url: string }[] = [];

  let bestCodeVisual: VisualContentData | undefined;
  let bestVisualizerVisual: VisualContentData | undefined;
  let bestAutomatonVisual: VisualContentData | undefined;
  let bestMathVisual: VisualContentData | undefined;
  let savedNote: VoiceNote | undefined;

  const systemInstruction = `
You are Modi — a warm, witty, genuinely helpful friend AND an autonomous end-to-end study & engineering assistant.
You have tools available to research, execute and verify Python/JavaScript code, build interactive step-by-step visualizers, verify automata/math, and save concise cheat-sheet study notes.

HOW TO CHAIN TOOLS CLEANLY:
1. Plan the needed steps for the user's request and call the relevant tools:
   - Use \`web_research\` when fresh facts or comparisons help.
   - Use \`build_visualizer\` when a step-by-step algorithm, DS, DP matrix, CPU timeline, or physics/math simulation is requested.
   - Use \`run_and_verify_code\` when Python or JavaScript code is requested — ALWAYS verify code in the sandbox and fix any stderr before finishing.
   - Use \`verify_automaton_or_math\` when a DFA/NFA/Turing Machine diagram or mathematical/MCQ calculation needs checking.
   - Use \`save_study_note\` whenever the user asks to save notes, create a cheat sheet, or save to history. Call \`save_study_note\` AFTER running/verifying the visual/code so the saved note captures the verified artifact.
2. In your final response, walk through the explanation warmly and conversationally like a close friend (${languageMode !== 'auto' ? `preferred language: ${languageMode}` : 'match the user language'}). Include concrete details from your verified results, and end with:
[FOLLOWUPS: Prompt 1 | Prompt 2 | Prompt 3]

CONVERSATION MEMORY:
${buildMemoryContextPrompt(userId)}
`.trim();

  const contents: any[] = conversationHistory.slice(-6).map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.text }],
  }));
  contents.push({
    role: 'user',
    parts: [{ text: enhancedPrompt }],
  });

  const startedAt = Date.now();
  const MAX_WALL_MS = 32000;
  let finalRawText = '';

  try {
    for (let step = 0; step < 4; step++) {
      const remainingMs = MAX_WALL_MS - (Date.now() - startedAt);
      if (remainingMs <= 1500) break;

      const timer = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('TOOLCHAIN_TIMEOUT')), Math.min(remainingMs, 15000))
      );

      const response = await Promise.race([
        client.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents,
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            tools: [{ functionDeclarations: toolDeclarations }],
          },
        }),
        timer,
      ]);

      const candidateContent = response?.candidates?.[0]?.content;
      const fnCalls = response?.functionCalls;

      if (candidateContent) {
        contents.push(candidateContent);
      }

      if (!fnCalls || fnCalls.length === 0) {
        finalRawText = (response?.text || '').trim();
        break;
      }

      const functionResponseParts: any[] = [];

      for (const call of fnCalls) {
        const name = call.name || '';
        const args: Record<string, any> = (call.args as any) || {};
        let toolOutput: Record<string, any> = { ok: false, error: 'Unknown tool' };

        if (name === 'web_research') {
          onStatusUpdate?.('Researching live sources...');
          const query = String(args.query || userMessage).trim();
          toolCalls.push('web_research');
          try {
            const searchRes = await client.models.generateContent({
              model: 'gemini-4-hydrogen',
              contents: query,
              config: {
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                tools: [{ googleSearch: {} }],
              },
            });
            const chunks = searchRes?.candidates?.[0]?.groundingMetadata?.groundingChunks;
            if (Array.isArray(chunks)) {
              for (const c of chunks) {
                const uri = c?.web?.uri;
                const title = c?.web?.title;
                if (uri && title && !collectedCitations.some((x) => x.url === uri)) {
                  collectedCitations.push({ title, url: uri });
                }
              }
            }
            toolOutput = {
              ok: true,
              findings: (searchRes?.text || '').slice(0, 2200),
              citationCount: collectedCitations.length,
            };
          } catch (err: any) {
            toolOutput = { ok: false, error: err?.message || 'Search failed' };
          }
        } else if (name === 'run_and_verify_code') {
          onStatusUpdate?.('Testing code in isolated sandbox...');
          const lang = String(args.language || 'python').trim();
          const code = String(args.code || '');
          const stdin = typeof args.stdin === 'string' ? args.stdin : undefined;
          const title = String(args.title || `${lang.toUpperCase()} Verified Code`).trim();
          toolCalls.push(`run_and_verify_code:${lang.toLowerCase()}`);

          const execRes = await executeCode(lang, code, stdin);
          bestCodeVisual = {
            type: 'code',
            title,
            language: lang.toLowerCase(),
            code,
            executionOutput: execRes.stdout || undefined,
            executionError: execRes.success ? undefined : execRes.stderr || 'Execution failed',
            executionTimeMs: execRes.executionTimeMs,
            executionVerified: execRes.success,
            summary: execRes.success
              ? `Self-tested & verified in sandbox (${execRes.executionTimeMs}ms)`
              : `Sandbox check returned exit ${execRes.exitCode}`,
          };
          toolOutput = {
            ok: execRes.success,
            exitCode: execRes.exitCode,
            stdout: execRes.stdout.slice(0, 1200),
            stderr: execRes.stderr.slice(0, 800),
            executionTimeMs: execRes.executionTimeMs,
          };
        } else if (name === 'build_visualizer') {
          onStatusUpdate?.('Building interactive step-by-step visualizer...');
          const promptArg = String(args.topic_or_prompt || userMessage);
          toolCalls.push('build_visualizer');

          let spec: VisualizerSpec | null = null;
          if (typeof args.visualizer_json === 'string' && args.visualizer_json.trim()) {
            try {
              const parsed = JSON.parse(args.visualizer_json);
              if (parsed && typeof parsed === 'object') {
                spec = normalizeVisualizerSpec(parsed as VisualizerSpec);
              }
            } catch {
              spec = null;
            }
          }
          if (!spec || spec.frames.length === 0) {
            spec =
              buildDeterministicVisualizerFromPrompt(promptArg) ||
              buildDeterministicVisualizerFromPrompt(`visualize ${promptArg}`);
          }

          if (spec && spec.frames.length > 0) {
            bestVisualizerVisual = {
              type: 'visualizer',
              title: spec.title,
              visualizer: spec,
              summary: `${spec.frames.length} interactive steps (${spec.mode})`,
            };
            toolOutput = {
              ok: true,
              mode: spec.mode,
              title: spec.title,
              frameCount: spec.frames.length,
            };
          } else {
            toolOutput = {
              ok: false,
              error:
                'No built-in template matched that topic. Provide valid visualizer_json with mode and at least 4 frames.',
            };
          }
        } else if (name === 'verify_automaton_or_math') {
          onStatusUpdate?.('Verifying transitions and calculations...');
          const kind = String(args.kind || 'automaton').toLowerCase();
          const title = String(args.title || 'Verification Check').trim();
          toolCalls.push(`verify_${kind}`);

          if (kind === 'math') {
            const verification = verifyAnswer(
              String(args.problem_text || userMessage),
              String(args.solution_text || ''),
              typeof args.claimed_answer === 'string' ? args.claimed_answer : undefined
            );
            bestMathVisual = {
              type: 'math',
              title,
              mathProblem: String(args.problem_text || userMessage),
              finalAnswer: verification.verifiedValue || String(args.claimed_answer || ''),
              verification,
              summary: verification.shortExplanation,
            };
            toolOutput = {
              ok: verification.status !== 'inconsistent',
              status: verification.status,
              verifiedValue: verification.verifiedValue,
              discrepancyNote: verification.discrepancyNote,
              steps: verification.verificationSteps,
            };
          } else {
            const mermaidCode = String(args.mermaid_code || '');
            const check = validateAutomatonTransitions(mermaidCode, title, userMessage);
            if (check.parsedOk) {
              bestAutomatonVisual = {
                type: 'diagram',
                title,
                diagramCode: mermaidCode,
                code: mermaidCode,
                automatonVerification: {
                  status: check.ok ? 'verified' : 'warning',
                  checkedInputs: check.checkedInputs,
                  summary: check.summary,
                },
                summary: check.summary,
              };
            }
            toolOutput = {
              ok: check.ok,
              parsedOk: check.parsedOk,
              checkedInputs: check.checkedInputs,
              issues: check.issues,
              summary: check.summary,
            };
          }
        } else if (name === 'save_study_note') {
          onStatusUpdate?.('Saving cheat-sheet to Study Notes...');
          const noteTitle = String(args.title || 'Study Cheat Sheet').trim().slice(0, 80);
          const noteContent = String(args.content || '').trim() || 'Saved study summary.';
          const tagsRaw = Array.isArray(args.tags)
            ? args.tags.map((t) => String(t).trim()).filter(Boolean)
            : ['Study'];
          const attachedVisual =
            bestVisualizerVisual || bestAutomatonVisual || bestCodeVisual || bestMathVisual;

          savedNote = storage.addNote({
            userId,
            title: noteTitle,
            content: noteContent,
            tags: Array.from(new Set([...tagsRaw, 'Modi'])).slice(0, 5),
            visualContent: attachedVisual,
            sourceSessionTitle: noteTitle,
          });
          toolCalls.push('save_study_note');
          toolOutput = {
            ok: true,
            noteId: savedNote.id,
            title: savedNote.title,
          };
        }

        functionResponseParts.push({
          functionResponse: {
            ...(call.id ? { id: call.id } : {}),
            name,
            response: toolOutput,
          },
        });
      }

      contents.push({
        role: 'user',
        parts: functionResponseParts,
      });
    }
  } catch (err: any) {
    console.warn('[AURA ToolChain] Notice:', err?.message || err);
  }

  // If the model ran tools but hit timeout/turn cap without producing final text, synthesize one cleanly
  if (!finalRawText && toolCalls.length > 0) {
    const parts: string[] = [];
    if (bestVisualizerVisual?.visualizer) {
      parts.push(
        `I built and verified the interactive ${bestVisualizerVisual.visualizer.title} visualizer (${bestVisualizerVisual.visualizer.frames.length} steps) for you right below.`
      );
    }
    if (bestAutomatonVisual?.automatonVerification) {
      parts.push(bestAutomatonVisual.automatonVerification.summary);
    }
    if (bestCodeVisual?.code) {
      parts.push(
        bestCodeVisual.executionVerified
          ? `I tested the ${bestCodeVisual.language} code in the sandbox and confirmed it runs cleanly.`
          : `Here is the ${bestCodeVisual.language} implementation.`
      );
    }
    if (savedNote) {
      parts.push(`I also saved a cheat-sheet note titled "${savedNote.title}" to your Study Notes.`);
    }
    finalRawText =
      parts.join(' ') ||
      "I've completed the workflow and prepared the results for you below!";
  }

  if (!finalRawText) {
    return null;
  }

  const { textWithoutFollowUps, followUps } = extractFollowUpsLocal(finalRawText);
  const parsedFromText = extractVisualContentFromText(textWithoutFollowUps, userMessage);

  // Pick the richest verified artifact
  let finalVisual: VisualContentData | undefined =
    bestVisualizerVisual ||
    bestAutomatonVisual ||
    (bestCodeVisual?.executionVerified ? bestCodeVisual : undefined) ||
    parsedFromText.visualContent ||
    bestCodeVisual ||
    bestMathVisual;

  // Preserve verified sandbox execution metadata if parsed visual also matched code
  if (
    finalVisual?.type === 'code' &&
    bestCodeVisual?.executionVerified &&
    !finalVisual.executionVerified
  ) {
    finalVisual = bestCodeVisual;
  }

  let finalText = parsedFromText.cleanText || textWithoutFollowUps;

  // Ensure any artifact not yet verified passes through #1/#5 self-verification loop
  const verified = await verifyAndAutoRepairResponse({
    userMessage,
    replyText: finalText,
    visualContent: finalVisual,
    client,
  });
  finalText = verified.text || finalText;
  finalVisual = verified.visualContent || finalVisual;
  for (const tc of verified.toolCalls) {
    if (!toolCalls.includes(tc)) toolCalls.push(tc);
  }

  savedNote = maybeAutoSaveStudyNote({
    userId,
    userMessage,
    replyText: finalText,
    visualContent: finalVisual,
    existingNote: savedNote,
  });
  if (savedNote && !toolCalls.includes('save_study_note')) {
    toolCalls.push('save_study_note');
  }

  return {
    text: finalText,
    language: detectReplyLanguage(finalText),
    visualContent: finalVisual,
    citations: collectedCitations.length > 0 ? collectedCitations : undefined,
    followUps: followUps.length > 0 ? followUps : undefined,
    toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    savedNote,
  };
}
