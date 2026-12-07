import type { VisualContentData, MathStep, VisualizerSpec } from '../types.ts';
import { verifyAnswer } from './mathVerificationEngine.ts';
import {
  buildDeterministicVisualizerFromPrompt,
  normalizeVisualizerSpec,
} from './universalVisualizerEngine.ts';

/**
 * Parses step-by-step mathematical solutions and formulas from response text,
 * and executes independent deterministic answer verification.
 */
function tryParseMathSolution(text: string, problemText?: string): {
  cleanText: string;
  visualContent: VisualContentData;
} | null {
  if (!text) return null;

  // Indicators that this response contains a mathematical solution
  const hasLatexCommands =
    text.includes('\\equiv') ||
    text.includes('\\pmod') ||
    text.includes('\\bmod') ||
    text.includes('\\frac') ||
    text.includes('\\sqrt') ||
    text.includes('\\sum') ||
    text.includes('\\int') ||
    text.includes('\\boxed') ||
    text.includes('$$') ||
    text.includes('\\[') ||
    text.includes('\\times') ||
    text.includes('\\cdot');

  const hasStepStructure =
    /(?:^|\n)(?:\*\*)?Step\s*\d+/i.test(text) &&
    (/\$[^$]+\$|\b[a-zA-Z]\^\{?\d+\}?|\b\d+\^\{?\d+\}?|\\equiv|\\pmod|\bmod|=|\/|\*/i.test(text));

  const hasKnownMathTopics =
    /(?:fermat's little theorem|modular arithmetic|quadratic equation|derivative|integral|eigenvalue|matrix multiplication|remainder theorem|speed|distance|profit|loss|work-rate|ratio)/i.test(
      `${problemText || ''} ${text}`
    ) && (text.includes('^') || text.includes('mod') || text.includes('\\') || text.includes('$') || text.includes('=') || text.includes('/'));

  if (!hasLatexCommands && !hasStepStructure && !hasKnownMathTopics) {
    return null;
  }

  // Determine a title for the mathematical solution card
  let title = 'Step-by-Step Mathematical Solution';
  const lower = `${problemText || ''} ${text}`.toLowerCase();
  if (lower.includes("fermat's little theorem") || lower.includes("fermat")) {
    title = "Fermat's Little Theorem Solution";
  } else if (lower.includes('modular arithmetic') || lower.includes('remainder')) {
    title = 'Modular Arithmetic & Remainder Solution';
  } else if (lower.includes('quadratic equation') || lower.includes('roots')) {
    title = 'Quadratic Equation Solution';
  } else if (lower.includes('derivative') || lower.includes('differentiat')) {
    title = 'Calculus: Derivative Solution';
  } else if (lower.includes('integral') || lower.includes('integrat')) {
    title = 'Calculus: Integral Solution';
  } else if (lower.includes('matrix') || lower.includes('determinant')) {
    title = 'Linear Algebra Solution';
  } else if (lower.includes('profit') || lower.includes('loss')) {
    title = 'Commercial Arithmetic: Profit & Loss';
  } else if (lower.includes('speed') || lower.includes('distance')) {
    title = 'Time, Speed & Distance Solution';
  }

  // Extract final answer if boxed or marked
  let finalAnswer: string | undefined;
  const boxedMatch = text.match(/\\boxed\{([^{}]+(?:\{[^{}]*\}[^{}]*)*)\}/);
  if (boxedMatch) {
    finalAnswer = boxedMatch[1].trim();
  } else {
    const finalAnswerRegex = /(?:Final Answer|Answer|Result|Therefore)[^\n:]*[:—–-]\s*([^\n]+)/i;
    const ansMatch = text.match(finalAnswerRegex);
    if (ansMatch) {
      finalAnswer = ansMatch[1].replace(/^[*\s]+|[*\s]+$/g, '').trim();
    }
  }

  // Extract problem statement if present
  let mathProblem = problemText;
  if (!mathProblem) {
    const probMatch = text.match(/(?:Problem Statement|Given Problem|Question|Problem)[:—–-]?\s*([^\n]+)/i);
    if (probMatch) {
      mathProblem = probMatch[1].trim();
    }
  }

  // Run independent mathematical answer verification
  const verification = verifyAnswer(problemText || text, text, finalAnswer);

  // If finalAnswer was not found via boxed or regex, use verified value
  if (!finalAnswer && verification.verifiedValue) {
    finalAnswer = verification.verifiedValue;
  }

  // Extract discrete steps: "Step 1 — ...", "**Step 1:** ...", "Step 1: ..."
  const steps: MathStep[] = [];
  const stepSplitRegex = /(?:^|\n)(?:\*\*)?Step\s*(\d+)[\s:—–-]+([^\n*]+)(?:\*\*)?/gi;

  const matches: { index: number; stepNum: number; title: string; fullMatchLen: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = stepSplitRegex.exec(text)) !== null) {
    matches.push({
      index: m.index,
      stepNum: parseInt(m[1], 10),
      title: m[2].replace(/^[\s—–-]+|[\s—–-]+$/g, '').trim(),
      fullMatchLen: m[0].length,
    });
  }

  if (matches.length >= 2) {
    for (let i = 0; i < matches.length; i++) {
      const current = matches[i];
      const nextIndex = i + 1 < matches.length ? matches[i + 1].index : text.length;
      const stepBody = text.slice(current.index + current.fullMatchLen, nextIndex).trim();

      // Separate verbal explanation from LaTeX formula block
      let explanation = stepBody;
      let formula: string | undefined;

      // Extract block formula if present
      const blockFormulaMatch = stepBody.match(/(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\])/);
      if (blockFormulaMatch) {
        formula = blockFormulaMatch[0].replace(/^(\$\$|\\\[)|(\$\$|\\\])$/g, '').trim();
        explanation = stepBody.replace(blockFormulaMatch[0], '').trim();
      } else {
        const lines = stepBody.split('\n').map((l) => l.trim()).filter(Boolean);
        const formulaLines = lines.filter(
          (l) => l.startsWith('$') || l.startsWith('\\[') || l.includes('\\equiv') || (l.includes('=') && !l.includes(' '))
        );
        const textLines = lines.filter((l) => !formulaLines.includes(l));

        if (formulaLines.length > 0) {
          formula = formulaLines.join('\n');
          explanation = textLines.join('\n');
        }
      }

      steps.push({
        stepNumber: current.stepNum,
        title: current.title,
        explanation: explanation || undefined,
        formula: formula || undefined,
      });
    }
  }

  // Preserve full readable explanation rather than discarding context into a 1-line summary
  let cleanSpokenText = text.trim();
  if (verification.optionMatchStatus === 'No matching option' && !cleanSpokenText.toLowerCase().includes('does not match')) {
    cleanSpokenText += '\n\nNote: This verified result does not match any of the provided choices.';
  }

  return {
    cleanText: cleanSpokenText,
    visualContent: {
      type: 'math',
      title,
      mathProblem,
      mathSteps: steps.length > 0 ? steps : undefined,
      finalAnswer: finalAnswer || verification.verifiedValue || 'Answer Calculated',
      rawSolution: text,
      verification,
      mcqOptions: verification.mcqOptions,
      matchedOption: verification.matchedOption,
      optionMatchStatus: verification.optionMatchStatus,
      discrepancyNote: verification.discrepancyNote,
      shortExplanation: verification.shortExplanation,
      summary: finalAnswer ? `Final Answer: ${finalAnswer.replace(/[{}\\$]/g, '')}` : undefined,
    },
  };
}

/**
 * Extracts visual companion data (math, code, link, command, table, steps)
 * from response text if not explicitly provided by tool call.
 */
export function extractVisualContentFromText(
  text: string,
  problemText?: string
): {
  cleanText: string;
  visualContent?: VisualContentData;
} {
  if (!text) return { cleanText: text };

  // -1. Extract structured [CLARIFY: {...}] block if the assistant asked for confirmation/missing details
  const clarifyStartIdx = text.search(/\[CLARIFY:\s*\{/i);
  if (clarifyStartIdx !== -1) {
    const braceStart = text.indexOf('{', clarifyStartIdx);
    let depth = 0;
    let inStr = false;
    let escapeNext = false;
    let braceEnd = -1;
    for (let i = braceStart; i < text.length; i++) {
      const ch = text[i];
      if (escapeNext) {
        escapeNext = false;
        continue;
      }
      if (ch === '\\' && inStr) {
        escapeNext = true;
        continue;
      }
      if (ch === '"') {
        inStr = !inStr;
        continue;
      }
      if (!inStr) {
        if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            braceEnd = i;
            break;
          }
        }
      }
    }

    if (braceEnd !== -1) {
      const closingBracket = text.indexOf(']', braceEnd);
      const blockEnd = closingBracket !== -1 ? closingBracket + 1 : braceEnd + 1;
      const rawJson = text.slice(braceStart, braceEnd + 1);
      const clean = `${text.slice(0, clarifyStartIdx)} ${text.slice(blockEnd)}`
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      try {
        const parsed = JSON.parse(rawJson);
        if (parsed && typeof parsed.question === 'string' && parsed.question.trim()) {
          const validOptions = Array.isArray(parsed.options)
            ? parsed.options
                .filter(
                  (o: any) =>
                    o &&
                    typeof o.label === 'string' &&
                    o.label.trim() &&
                    typeof o.query === 'string' &&
                    o.query.trim()
                )
                .slice(0, 4)
                .map((o: any) => ({
                  label: o.label.trim().slice(0, 48),
                  query: o.query.trim().slice(0, 180),
                }))
            : undefined;
          return {
            cleanText: clean || parsed.question.trim(),
            visualContent: {
              type: 'clarification',
              title: 'Confirm What You Wanted',
              clarification: {
                question: parsed.question.trim(),
                understoodAs:
                  typeof parsed.understoodAs === 'string' && parsed.understoodAs.trim()
                    ? parsed.understoodAs.trim()
                    : undefined,
                originalQuery:
                  typeof parsed.originalQuery === 'string' && parsed.originalQuery.trim()
                    ? parsed.originalQuery.trim()
                    : problemText || '',
                confirmQuery:
                  typeof parsed.confirmQuery === 'string' && parsed.confirmQuery.trim()
                    ? parsed.confirmQuery.trim()
                    : undefined,
                missingInfoHint:
                  typeof parsed.missingInfoHint === 'string' && parsed.missingInfoHint.trim()
                    ? parsed.missingInfoHint.trim()
                    : undefined,
                options: validOptions,
                allowCustomInput: true,
              },
            },
          };
        }
      } catch {
        // Fall through with raw tag stripped if JSON was malformed
      }
      text = clean;
    } else {
      text = text.slice(0, clarifyStartIdx).trim();
    }
  }

  // 0. Prioritize Universal Step-by-Step Visualizer JSON blocks (```visualizer ... ```)
  const visualizerBlockRegex = /```visualizer\s*\n([\s\S]*?)```/i;
  const visualizerMatch = text.match(visualizerBlockRegex);
  if (visualizerMatch) {
    const rawJson = visualizerMatch[1].trim();
    const clean = text.replace(visualizerBlockRegex, '').trim();
    try {
      const parsed = JSON.parse(rawJson) as VisualizerSpec;
      if (parsed && Array.isArray(parsed.frames) && parsed.frames.length > 0) {
        const normalized = normalizeVisualizerSpec(parsed);
        return {
          cleanText: clean || `Here is the step-by-step ${normalized.title}.`,
          visualContent: {
            type: 'visualizer',
            title: normalized.title,
            visualizer: normalized,
          },
        };
      }
    } catch {
      // Ignore malformed/incomplete visualizer JSON during streaming; fallback below can recover
    }
  }

  // 1. Prioritize Mermaid diagram blocks before math parsing so LaTeX language definitions (e.g. $0^n 1^n$) don't shadow a diagram
  const mermaidBlockRegex = /```mermaid\s*\n([\s\S]*?)```/i;
  const mermaidMatch = text.match(mermaidBlockRegex);
  if (mermaidMatch) {
    const code = mermaidMatch[1].trim();
    const clean = text.replace(mermaidBlockRegex, '').trim();
    const combinedLower = `${problemText || ''} ${text}`.toLowerCase();
    let diagramTitle = 'State & Flow Diagram';
    if (combinedLower.includes('turing')) {
      diagramTitle = 'Turing Machine State Diagram';
    } else if (combinedLower.includes('dfa') || combinedLower.includes('nfa') || combinedLower.includes('automata')) {
      diagramTitle = 'Automaton State Diagram';
    } else if (combinedLower.includes('state diagram')) {
      diagramTitle = 'State Transition Diagram';
    } else if (combinedLower.includes('sequence')) {
      diagramTitle = 'Sequence Diagram';
    }
    return {
      cleanText: clean || `Here is the ${diagramTitle}.`,
      visualContent: {
        type: 'diagram',
        title: diagramTitle,
        diagramCode: code,
        code,
        language: 'mermaid',
      },
    };
  }

  // 1b. Deterministic Universal Visualizer fallback if user explicitly asked for an algorithm/simulation visualizer
  if (problemText) {
    const deterministicVis = buildDeterministicVisualizerFromPrompt(problemText);
    if (deterministicVis) {
      return {
        cleanText: text.replace(visualizerBlockRegex, '').trim() || `Here is the ${deterministicVis.title}.`,
        visualContent: {
          type: 'visualizer',
          title: deterministicVis.title,
          visualizer: deterministicVis,
        },
      };
    }
  }

  // 2. Check for Mathematical Solution & Verification
  const mathResult = tryParseMathSolution(text, problemText);
  if (mathResult) {
    return mathResult;
  }

  // 3. Detect markdown code blocks
  const codeBlockRegex = /```([a-zA-Z0-9_-]*)\s*\n([\s\S]*?)```/;
  const codeMatch = text.match(codeBlockRegex);
  if (codeMatch) {
    const language = codeMatch[1].trim().toLowerCase() || 'python';
    const code = codeMatch[2].trim();

    // If it's bash/sh command
    if (
      language === 'bash' ||
      language === 'sh' ||
      language === 'shell' ||
      code.startsWith('npm ') ||
      code.startsWith('pip ') ||
      code.startsWith('brew ')
    ) {
      const clean = text.replace(codeBlockRegex, '').trim();
      return {
        cleanText: clean || `Here's the ${language} command you can run.`,
        visualContent: {
          type: 'command',
          title: 'Terminal Command',
          command: code,
          language,
        },
      };
    }

    const clean = text.replace(codeBlockRegex, '').trim();
    return {
      cleanText: clean || `Here's the ${language} code for that.`,
      visualContent: {
        type: 'code',
        title: `${language.charAt(0).toUpperCase() + language.slice(1)} Code`,
        code,
        language,
      },
    };
  }

  // 3. Detect markdown table
  if (text.includes('|') && text.includes('\n|') && text.includes('---')) {
    const lines = text.split('\n');
    const tableLines = lines.filter((l) => l.trim().startsWith('|') && l.trim().endsWith('|'));
    if (tableLines.length >= 3) {
      const headerLine = tableLines[0];
      const headers = headerLine
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean);
      // skip divider row
      const rowLines = tableLines.slice(2);
      const rows = rowLines.map((rl) =>
        rl
          .split('|')
          .map((c) => c.trim())
          .filter(Boolean)
      );

      const clean = lines.filter((l) => !l.trim().startsWith('|')).join('\n').trim();
      return {
        cleanText: clean || 'Here is the comparison table you requested.',
        visualContent: {
          type: 'table',
          title: 'Comparison Table',
          tableHeaders: headers,
          tableRows: rows,
        },
      };
    }
  }

  // 4. Detect markdown or standalone URLs (especially government / official / portal links)
  const mdLinkMatch = text.match(/\[([^\]]{2,80})\]\((https?:\/\/[^\s)]+)\)/i);
  const urlRegex = /(https?:\/\/[^\s<>"')]+)/i;
  const knownBareDomainMatch = text.match(
    /\b(myaadhaar\.uidai\.gov\.in(?:\/[^\s<>"')]*)?|uidai\.gov\.in(?:\/[^\s<>"')]*)?|nfsa\.gov\.in(?:\/[^\s<>"')]*)?|passportindia\.gov\.in(?:\/[^\s<>"')]*)?|parivahan\.gov\.in(?:\/[^\s<>"')]*)?|digilocker\.gov\.in(?:\/[^\s<>"')]*)?|incometax\.gov\.in(?:\/[^\s<>"')]*)?)\b/i
  );
  const rawUrlMatch = mdLinkMatch
    ? mdLinkMatch[2]
    : text.match(urlRegex)?.[1] || (knownBareDomainMatch ? `https://${knownBareDomainMatch[1]}` : undefined);
  if (rawUrlMatch) {
    const cleanedUrl = rawUrlMatch.replace(/[.,;:!?)]+$/, '');
    let safeParsedUrl: string | null = null;
    try {
      const parsed = new URL(cleanedUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        safeParsedUrl = parsed.toString();
      }
    } catch {}

    if (safeParsedUrl) {
      const lowerText = text.toLowerCase();
      const lowerUrl = safeParsedUrl.toLowerCase();
      let title = mdLinkMatch?.[1]?.trim() || 'Official Web Portal';
      if (lowerUrl.includes('uidai.gov.in') || lowerText.includes('aadhaar') || lowerText.includes('aadhar')) {
        title = lowerUrl.includes('myaadhaar')
          ? 'myAadhaar Official Update Portal (UIDAI)'
          : 'UIDAI Official Aadhaar Portal';
      } else if (lowerUrl.includes('nfsa.gov.in') || lowerText.includes('ration')) {
        title = 'National Food Security Portal (Ration Card)';
      } else if (lowerUrl.includes('incometax.gov.in') || lowerText.includes('pan card')) {
        title = 'Income Tax e-Filing Portal';
      } else if (lowerUrl.includes('passportindia.gov.in')) {
        title = 'Passport Seva Official Portal';
      } else if (lowerUrl.includes('parivahan.gov.in')) {
        title = 'Parivahan Sewa Official Portal';
      } else if (lowerUrl.includes('digilocker.gov.in')) {
        title = 'DigiLocker Official Portal';
      } else if (lowerUrl.includes('github.com')) {
        title = 'GitHub Repository';
      } else if (lowerUrl.includes('python.org')) {
        title = 'Official Python Website';
      }

      return {
        cleanText: text,
        visualContent: {
          type: 'link',
          title,
          url: safeParsedUrl,
          urlLabel: 'Open Official Portal',
        },
      };
    }
  }

  return { cleanText: text };
}
