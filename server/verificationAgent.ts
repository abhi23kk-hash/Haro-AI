import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { executeCode } from './codeRunner.ts';
import {
  createInitialSimulation,
  parseMermaidAutomaton,
  stepSimulation,
} from '../src/utils/automatonSimulator.ts';
import { extractNumericValue } from '../src/utils/mathVerificationEngine.ts';
import { extractVisualContentFromText } from '../src/utils/visualContentParser.ts';
import type { VisualContentData } from '../src/types.ts';

export interface VerificationLoopResult {
  text: string;
  visualContent?: VisualContentData;
  toolCalls: string[];
}

function isRunnableInNodeOrPython(language: string, code: string): boolean {
  const lang = (language || '').toLowerCase().trim();
  const trimmed = (code || '').trim();
  if (!trimmed) return false;

  if (lang === 'python' || lang === 'py' || lang === 'python3') {
    // Skip servers / GUI loops that intentionally block forever
    if (/\b(flask|fastapi|uvicorn|tkinter|pygame|matplotlib\.pyplot\.show|while\s+True\s*:)\b/i.test(trimmed)) {
      if (/\b(while\s+True\s*:)\b/i.test(trimmed) && !/\bbreak\b/.test(trimmed)) {
        return false;
      }
      if (/\b(flask|fastapi|uvicorn|tkinter|pygame)\b/i.test(trimmed)) {
        return false;
      }
    }
    return true;
  }

  if (lang === 'javascript' || lang === 'js' || lang === 'node') {
    // Do NOT run browser DOM / React JSX components in Node CLI sandbox
    if (
      /\b(document\.|window\.|ReactDOM|createRoot|useState|useEffect|express\(|app\.listen)\b/.test(trimmed) ||
      /^\s*import\s+React\b/m.test(trimmed) ||
      /<[A-Z][A-Za-z0-9]*[\s/>]/.test(trimmed)
    ) {
      return false;
    }
    return true;
  }

  return false;
}

function replaceFirstCodeBlock(rawText: string, language: string, newCode: string): string {
  const regex = /```([a-zA-Z0-9_-]*)\s*\n[\s\S]*?```/;
  if (!regex.test(rawText)) {
    return `${rawText.trim()}\n\n\`\`\`${language}\n${newCode.trim()}\n\`\`\``;
  }
  return rawText.replace(regex, `\`\`\`${language}\n${newCode.trim()}\n\`\`\``);
}

function replaceFirstMermaidBlock(rawText: string, newDiagram: string): string {
  const regex = /```mermaid\s*\n[\s\S]*?```/i;
  if (!regex.test(rawText)) {
    return `${rawText.trim()}\n\n\`\`\`mermaid\n${newDiagram.trim()}\n\`\`\``;
  }
  return rawText.replace(regex, `\`\`\`mermaid\n${newDiagram.trim()}\n\`\`\``);
}

async function askGeminiFastRepair(
  client: GoogleGenAI,
  prompt: string
): Promise<string | null> {
  const timerPromise = new Promise<null>((resolve) => {
    setTimeout(() => resolve(null), 13000);
  });

  const apiCall = client.models
    .generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    })
    .then((res) => (res?.text || '').trim() || null)
    .catch(() => null);

  return Promise.race([apiCall, timerPromise]);
}

function validateAutomatonTransitions(
  mermaidCode: string,
  title: string,
  userMessage: string
): {
  parsedOk: boolean;
  ok: boolean;
  checkedInputs: Array<{ input: string; result: string; steps: number }>;
  issues: string[];
  summary: string;
} {
  const machine = parseMermaidAutomaton(mermaidCode, title);
  if (!machine) {
    return {
      parsedOk: false,
      ok: false,
      checkedInputs: [],
      issues: [
        'Could not parse valid states and transitions. Use `flowchart LR` with `start(( )) --> q0((q0))`, triple-paren accept state `q_acc(((Accept)))`, and quoted edge labels like `q0 -->|"0"| q1` or `q0 -->|"0 -> X, R"| q1`.',
      ],
      summary: 'Diagram could not be parsed as an automaton.',
    };
  }

  const issues: string[] = [];
  const stateList = Object.values(machine.states);
  const acceptStates = stateList.filter((s) => s.isAccept);
  if (acceptStates.length === 0) {
    issues.push('No accepting state detected (mark accepting states with triple parentheses like `q_acc(((Accept)))`).');
  }

  const combined = `${userMessage} ${title}`.toLowerCase();
  let testCases: Array<{ input: string; expected?: 'accepted' | 'rejected' }> = [];

  if (/\b0\^n\s*1\^n\b|0n1n|equal.*0.*1/i.test(combined)) {
    testCases = [
      { input: '0011', expected: 'accepted' },
      { input: '01', expected: 'accepted' },
      { input: '001', expected: 'rejected' },
    ];
  } else if (/\ba\^n\s*b\^n\s*c\^n\b/i.test(combined)) {
    testCases = [
      { input: 'abc', expected: 'accepted' },
      { input: 'aabbcc', expected: 'accepted' },
      { input: 'aabbc', expected: 'rejected' },
    ];
  } else if (/\ba\^n\s*b\^n\b|anbn/i.test(combined)) {
    testCases = [
      { input: 'ab', expected: 'accepted' },
      { input: 'aabb', expected: 'accepted' },
      { input: 'aab', expected: 'rejected' },
    ];
  } else if (/\bww\b|\{ww/i.test(combined)) {
    const uses01 = machine.alphabet.includes('0') && machine.alphabet.includes('1');
    testCases = uses01
      ? [
          { input: '0101', expected: 'accepted' },
          { input: '00', expected: 'accepted' },
          { input: '010', expected: 'rejected' },
        ]
      : [
          { input: 'abab', expected: 'accepted' },
          { input: 'aa', expected: 'accepted' },
          { input: 'aba', expected: 'rejected' },
        ];
  } else if (/palindrome/i.test(combined)) {
    const uses01 = machine.alphabet.includes('0') && machine.alphabet.includes('1');
    testCases = uses01
      ? [
          { input: '1001', expected: 'accepted' },
          { input: '101', expected: 'accepted' },
          { input: '110', expected: 'rejected' },
        ]
      : [
          { input: 'abba', expected: 'accepted' },
          { input: 'aba', expected: 'accepted' },
          { input: 'aab', expected: 'rejected' },
        ];
  } else {
    testCases = machine.sampleInputs.slice(0, 3).map((inp) => ({ input: inp }));
  }

  const checkedInputs: Array<{ input: string; result: string; steps: number }> = [];
  let stuckCount = 0;

  for (const tc of testCases) {
    let snap = createInitialSimulation(machine, tc.input);
    for (let s = 0; s < 320; s++) {
      if (snap.status === 'accepted' || snap.status === 'rejected' || snap.status === 'step_limit') {
        break;
      }
      snap = stepSimulation(machine, snap, 320);
    }
    checkedInputs.push({
      input: tc.input || 'ε',
      result: snap.status,
      steps: snap.stepCount,
    });
    if (snap.status === 'step_limit') {
      stuckCount++;
    }
    if (tc.expected && snap.status !== tc.expected) {
      issues.push(
        `Input "${tc.input}" resulted in "${snap.status}" (${snap.statusNote}), expected "${tc.expected}".`
      );
    }
  }

  if (testCases.length > 0 && stuckCount === testCases.length) {
    issues.push('All test inputs hit the 320-step limit (possible infinite loop on transitions).');
  }

  const passedSemantics = issues.length === 0;
  const summaryText = checkedInputs
    .map((c) => `"${c.input}": ${c.result} (${c.steps} steps)`)
    .join(' · ');

  return {
    parsedOk: true,
    ok: passedSemantics,
    checkedInputs,
    issues,
    summary: passedSemantics
      ? `Self-verified ${checkedInputs.length} sample trace(s): ${summaryText}`
      : `Checked ${checkedInputs.length} trace(s) with notes: ${issues[0]}`,
  };
}

/**
 * #1 Self-Testing Code Agent + #5 Automaton & Math Self-Verification Loop
 * Runs quietly on the server before delivering code, automata diagrams, or math solutions.
 */
export async function verifyAndAutoRepairResponse(params: {
  userMessage: string;
  replyText: string;
  visualContent?: VisualContentData;
  client?: GoogleGenAI | null;
}): Promise<VerificationLoopResult> {
  let currentText = params.replyText;
  let currentVisual = params.visualContent;
  const toolCalls: string[] = [];

  if (!currentVisual && currentText) {
    const parsed = extractVisualContentFromText(currentText, params.userMessage);
    currentVisual = parsed.visualContent;
  }

  // --- #1 SELF-TESTING CODE AGENT ---
  if (
    currentVisual?.type === 'code' &&
    currentVisual.code &&
    isRunnableInNodeOrPython(currentVisual.language || 'python', currentVisual.code)
  ) {
    const lang = (currentVisual.language || 'python').toLowerCase();
    const usesPythonInput = lang.startsWith('py') && /\binput\s*\(/.test(currentVisual.code);
    const defaultStdin = usesPythonInput ? '5\n10\n15\n' : undefined;

    let execRes = await executeCode(lang, currentVisual.code, defaultStdin);
    toolCalls.push(`code_self_test:${lang}`);

    if (!execRes.success && params.client) {
      const repairPrompt = `You previously wrote the following ${lang} code for this request: "${params.userMessage}".

Code:
\`\`\`${lang}
${currentVisual.code}
\`\`\`

Running it in the isolated sandbox failed with:
Exit code: ${execRes.exitCode}
Stderr: ${execRes.stderr || 'None'}
Stdout: ${execRes.stdout || 'None'}

Fix the bug cleanly and return ONLY a single corrected \`\`\`${lang} ... \`\`\` code block with no extra explanation.`;

      const repairedRaw = await askGeminiFastRepair(params.client, repairPrompt);
      const codeMatch = repairedRaw?.match(/```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)```/);
      if (codeMatch && codeMatch[1].trim()) {
        const candidateCode = codeMatch[1].trim();
        const retest = await executeCode(lang, candidateCode, defaultStdin);
        toolCalls.push(`code_auto_repair:${retest.success ? 'passed' : 'retried'}`);
        if (retest.success || !execRes.stderr) {
          execRes = retest;
          currentVisual = {
            ...currentVisual,
            code: candidateCode,
          };
          currentText = replaceFirstCodeBlock(currentText, lang, candidateCode);
        }
      }
    }

    currentVisual = {
      ...currentVisual,
      executionOutput: execRes.stdout || undefined,
      executionError: execRes.success ? undefined : execRes.stderr || 'Execution failed',
      executionTimeMs: execRes.executionTimeMs,
      executionVerified: execRes.success,
      summary: execRes.success
        ? `Self-tested & verified in sandbox (${execRes.executionTimeMs}ms)`
        : currentVisual.summary,
    };
  }

  // --- #5 AUTOMATON SELF-VERIFICATION LOOP ---
  if (
    currentVisual?.type === 'diagram' &&
    (currentVisual.diagramCode || currentVisual.code)
  ) {
    let diagCode = currentVisual.diagramCode || currentVisual.code || '';
    const diagTitle = currentVisual.title || 'Automaton Diagram';
    const looksLikeAutomaton =
      /\b(turing|dfa|nfa|automaton|automata|state diagram|finite state|fsm)\b/i.test(
        `${params.userMessage} ${diagTitle} ${diagCode}`
      );

    if (looksLikeAutomaton) {
      let check = validateAutomatonTransitions(diagCode, diagTitle, params.userMessage);
      toolCalls.push('automaton_self_test');

      if (!check.ok && params.client) {
        const repairPrompt = `Fix this Mermaid automaton/Turing Machine diagram for the user's request: "${params.userMessage}".

Current Mermaid diagram:
\`\`\`mermaid
${diagCode}
\`\`\`

Automated simulator verification found these issues:
${check.issues.map((iss, idx) => `${idx + 1}. ${iss}`).join('\n')}

Rules for a valid interactive Mermaid automaton:
- Use \`flowchart LR\`
- Mark start state with \`start(( )) --> q0((q0))\`
- Mark accepting states with triple parentheses \`q_acc(((Accept)))\`
- Quote ALL edge labels:
  - For Turing Machines: \`q0 -->|"0 -> X, R"| q1\` (multiple rules separated by semicolons \`"0 -> 0, R; 1 -> 1, R"\`, blank symbol \`_\`)
  - For DFA/NFA: \`q0 -->|"0"| q1\`
- Ensure transitions accurately accept valid strings and reject invalid ones without infinite loops.

Return ONLY a single corrected \`\`\`mermaid ... \`\`\` block.`;

        const repairedRaw = await askGeminiFastRepair(params.client, repairPrompt);
        const mermaidMatch = repairedRaw?.match(/```mermaid\s*\n([\s\S]*?)```/i);
        if (mermaidMatch && mermaidMatch[1].trim()) {
          const candidateDiag = mermaidMatch[1].trim();
          const recheck = validateAutomatonTransitions(candidateDiag, diagTitle, params.userMessage);
          toolCalls.push(`automaton_auto_repair:${recheck.ok ? 'verified' : 'checked'}`);
          if (recheck.parsedOk && (recheck.ok || !check.parsedOk || recheck.issues.length < check.issues.length)) {
            diagCode = candidateDiag;
            check = recheck;
            currentVisual = {
              ...currentVisual,
              diagramCode: candidateDiag,
              code: candidateDiag,
            };
            currentText = replaceFirstMermaidBlock(currentText, candidateDiag);
          }
        }
      }

      if (check.parsedOk) {
        currentVisual = {
          ...currentVisual,
          automatonVerification: {
            status: check.ok ? 'verified' : 'warning',
            checkedInputs: check.checkedInputs,
            summary: check.summary,
          },
          summary: check.summary,
        };
      }
    }
  }

  // --- #5 MATH SELF-VERIFICATION & DISCREPANCY AUTO-REPAIR ---
  if (currentVisual?.type === 'math' && currentVisual.verification) {
    toolCalls.push(`math_verify:${currentVisual.verification.status}`);
    const v = currentVisual.verification;
    const claimedNum = extractNumericValue(currentVisual.finalAnswer);
    const verifiedNum = extractNumericValue(v.verifiedValue);
    const numericDiscrepancy =
      v.status === 'verified' &&
      claimedNum !== null &&
      verifiedNum !== null &&
      Math.abs(claimedNum - verifiedNum) > 1e-2;

    if ((v.status === 'inconsistent' || numericDiscrepancy) && params.client) {
      const repairPrompt = `Double-check your math solution for this question: "${params.userMessage}".

An independent deterministic calculation check found:
- Verified result: ${v.verifiedValue || 'N/A'}
- Verification steps: ${(v.verificationSteps || []).join(' -> ')}
- Your previous claimed answer: ${currentVisual.finalAnswer || 'N/A'}
${v.discrepancyNote ? `- Note: ${v.discrepancyNote}` : ''}

Recompute carefully step-by-step and provide the corrected, warm conversational explanation with the right final answer in $$\\boxed{...}$$. Keep [FOLLOWUPS: ...] at the end if appropriate.`;

      const repairedReply = await askGeminiFastRepair(params.client, repairPrompt);
      if (repairedReply) {
        const reparsed = extractVisualContentFromText(repairedReply, params.userMessage);
        if (reparsed.visualContent) {
          toolCalls.push('math_auto_repair');
          currentText = reparsed.cleanText || repairedReply;
          currentVisual = reparsed.visualContent;
        }
      }
    }
  }

  return {
    text: currentText,
    visualContent: currentVisual,
    toolCalls,
  };
}

export { validateAutomatonTransitions };
