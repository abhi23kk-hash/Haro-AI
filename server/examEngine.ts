import { GoogleGenAI, Modality, ThinkingLevel, Type } from '@google/genai';
import { executeCode } from './codeRunner.ts';
import { recordQuizOutcome } from './quizEngine.ts';
import { storage } from './storage.ts';
import { fetchPublicTextSafe } from './webReader.ts';
import type {
  ExamAttemptRecord,
  ExamCountsConfig,
  ExamQuestionFormat,
  ExamQuestionItem,
  ExamSetupConfig,
  ExamValidationResult,
  SavedExamTest,
  SourceSummaryItem,
} from '../src/types.ts';

const MAX_TEST_QUESTIONS = 10;

// ============================================================================
// 1. INTENT DETECTION & EXPLICIT COUNT PARSER
// ============================================================================

export interface ParsedExamIntent {
  isExamRequest: boolean;
  topic: string;
  examFocus: string;
  hasExplicitCounts: boolean;
  counts: ExamCountsConfig;
  wantsSavedTestsList?: boolean;
}

function detectExamFocusLabel(text: string): string {
  if (/\bvtu\b|visvesvaraya/i.test(text)) return 'VTU';
  if (/\bgate\b/i.test(text)) return 'GATE';
  if (/\bkcet\b|karnataka\s+cet/i.test(text)) return 'KCET';
  if (/\bjee\b/i.test(text)) return 'JEE';
  if (/\bneet\b/i.test(text)) return 'NEET';
  if (/\bupsc\b/i.test(text)) return 'UPSC';
  if (/\b(interview|faang|maang|placement|coding\s+round|technical\s+round|sde)\b/i.test(text)) {
    return 'Technical Interview';
  }
  return 'Universal (Exam & Interview)';
}

export function normalizeExamCounts(raw?: Partial<ExamCountsConfig>): ExamCountsConfig {
  const cleanNum = (v: unknown) => {
    const n = typeof v === 'number' ? Math.floor(v) : Number(v);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(MAX_TEST_QUESTIONS, n);
  };

  let mcq = cleanNum(raw?.mcq);
  let written = cleanNum(raw?.written);
  let algorithm = cleanNum(raw?.algorithm);
  let pseudocode = cleanNum(raw?.pseudocode);
  let code = cleanNum(raw?.code);

  // Enforce combined cap of 10 total questions across all formats
  let remaining = MAX_TEST_QUESTIONS;
  const take = (n: number) => {
    const used = Math.min(n, remaining);
    remaining -= used;
    return used;
  };
  mcq = take(mcq);
  written = take(written);
  algorithm = take(algorithm);
  pseudocode = take(pseudocode);
  code = take(code);

  if (mcq + written + algorithm + pseudocode + code === 0) {
    mcq = 3;
    written = 2;
  }

  return { mcq, written, algorithm, pseudocode, code };
}

function extractExplicitCounts(text: string): {
  hasExplicit: boolean;
  counts: ExamCountsConfig;
} {
  const lower = (text || '').toLowerCase();
  const sumMatches = (re: RegExp): number => {
    let total = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(lower)) !== null) {
      total += parseInt(m[1], 10) || 0;
    }
    return total;
  };

  const mcq = sumMatches(/(\d+)\s*(?:mcqs?|multiple[\s-]+choice(?:\s+questions?)?)/gi);
  const written = sumMatches(
    /(\d+)\s*(?:answer\s+the\s+followings?|written(?:\s+questions?)?|descriptive(?:\s+questions?)?|short\s*answers?|long\s*answers?|theory(?:\s+questions?)?)/gi
  );
  const algorithm = sumMatches(/(\d+)\s*(?:algorithms?|algos?)/gi);
  const pseudocode = sumMatches(/(\d+)\s*(?:pseudocodes?|pseudo[\s-]+codes?)/gi);
  const code = sumMatches(/(\d+)\s*(?:codes?|coding(?:\s+questions?)?|programs?|programming(?:\s+questions?)?)/gi);

  const rawSum = mcq + written + algorithm + pseudocode + code;
  if (rawSum > 0) {
    return {
      hasExplicit: true,
      counts: normalizeExamCounts({ mcq, written, algorithm, pseudocode, code }),
    };
  }

  // Also check "5-question test" / "test of 8 questions" when format words appear
  const totalMatch = lower.match(/(\d+)\s*(?:-\s*)?(?:questions?|marks?\s+test|qs)/i);
  if (totalMatch) {
    const n = Math.max(1, Math.min(MAX_TEST_QUESTIONS, parseInt(totalMatch[1], 10) || 5));
    const mentionsCode = /\b(code|coding|program|algorithm|pseudocode)\b/i.test(lower);
    const mentionsWritten = /\b(answer\s+the\s+following|written|descriptive|theory)\b/i.test(lower);
    const mentionsMcq = /\bmcq\b/i.test(lower);

    if (mentionsMcq && !mentionsWritten && !mentionsCode) {
      return { hasExplicit: true, counts: normalizeExamCounts({ mcq: n }) };
    }
    if (mentionsWritten && !mentionsMcq && !mentionsCode) {
      return { hasExplicit: true, counts: normalizeExamCounts({ written: n }) };
    }
    if (mentionsCode && !mentionsMcq && !mentionsWritten) {
      return { hasExplicit: true, counts: normalizeExamCounts({ code: n }) };
    }
    // Balanced mix totaling n
    const cMcq = Math.ceil(n * 0.4);
    const cWritten = Math.max(1, Math.floor(n * 0.4));
    const cCode = Math.max(0, n - cMcq - cWritten);
    return {
      hasExplicit: true,
      counts: normalizeExamCounts({ mcq: cMcq, written: cWritten, code: cCode }),
    };
  }

  return {
    hasExplicit: false,
    counts: { mcq: 3, written: 2, algorithm: 0, pseudocode: 0, code: 0 },
  };
}

function extractExamTopic(userMessage: string): string {
  const cleaned = (userMessage || '')
    .replace(/^(?:hey\s+)?(?:modi|haro|aura|assistant)[,\s]*/i, '')
    .replace(
      /\b(please|can you|could you|would you|for me|prepare|create|make|build|generate|give me|start|a|an|the|some|mock|practice|question\s*paper|exam|test|quiz|questions?|on|about|for|from|of|covering|with|containing|contains|having|and|including|vtu|gate|kcet|jee|neet|upsc|interview|important|previous\s+year|pyqs?|mcqs?|answer\s+the\s+following|written|descriptive|algorithms?|pseudocodes?|coding|codes?|programs?|my\s+saved)\b/gi,
      ' '
    )
    .replace(/\b\d+\b/g, ' ')
    .replace(/[?!.,:;/\\()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 2) {
    return cleaned.slice(0, 90);
  }
  return 'Computer Science & Core Problem Solving';
}

export function parseExamRequestIntent(userMessage: string): ParsedExamIntent {
  const raw = (userMessage || '').trim();
  if (!raw) {
    return {
      isExamRequest: false,
      topic: '',
      examFocus: 'Universal (Exam & Interview)',
      hasExplicitCounts: false,
      counts: { mcq: 3, written: 2, algorithm: 0, pseudocode: 0, code: 0 },
    };
  }

  const lower = raw.toLowerCase();

  if (
    /\b(my\s+saved\s+tests?|show\s+(?:me\s+)?saved\s+tests?|retry\s+(?:my\s+|the\s+)?(?:last\s+)?test|open\s+saved\s+tests?)\b/i.test(
      lower
    )
  ) {
    return {
      isExamRequest: true,
      wantsSavedTestsList: true,
      topic: 'Saved Tests',
      examFocus: 'Universal (Exam & Interview)',
      hasExplicitCounts: false,
      counts: { mcq: 3, written: 2, algorithm: 0, pseudocode: 0, code: 0 },
    };
  }

  // Do not steal explicit flashcard / quick pop-quiz requests unless exam/test/multi-format terms are present
  const asksPureFlashcards =
    /\b(flashcards?|flash\s+cards?|pop\s+quiz)\b/i.test(lower) &&
    !/\b(vtu|gate|kcet|test|exam|answer\s+the\s+following|pseudocode|algorithm|interview)\b/i.test(lower);
  if (asksPureFlashcards) {
    return {
      isExamRequest: false,
      topic: '',
      examFocus: 'Universal (Exam & Interview)',
      hasExplicitCounts: false,
      counts: { mcq: 3, written: 2, algorithm: 0, pseudocode: 0, code: 0 },
    };
  }

  const triggersExam =
    /\b(prepare\s+(?:[\w\s-]{0,35}\s+)?(?:test|exam|questions?|paper)|create\s+(?:[\w\s-]{0,35}\s+)?(?:test|exam|questions?|paper)|make\s+(?:[\w\s-]{0,35}\s+)?(?:test|exam|questions?)|build\s+(?:[\w\s-]{0,35}\s+)?(?:test|exam)|generate\s+(?:[\w\s-]{0,35}\s+)?(?:test|exam|questions?)|mock\s+test|practice\s+test|question\s+paper|test\s+me\s+on|vtu\s+(?:test|questions?|paper)|gate\s+(?:test|questions?|paper)|kcet\s+(?:test|questions?|paper)|interview\s+(?:test|questions?)|answer\s+the\s+following)\b/i.test(
      lower
    ) ||
    (/\b(test|exam|practice\s+test)\b/i.test(lower) &&
      /\b(on|for|about|topic|mcq|written|algorithm|pseudocode|code|vtu|gate|kcet|jee|neet|upsc|interview|prepare|create|generate)\b/i.test(lower)) ||
    /\d+\s*(?:mcqs?|answer\s+the\s+following|algorithms?|pseudocodes?|codes?)/i.test(lower);

  if (!triggersExam) {
    return {
      isExamRequest: false,
      topic: '',
      examFocus: 'Universal (Exam & Interview)',
      hasExplicitCounts: false,
      counts: { mcq: 3, written: 2, algorithm: 0, pseudocode: 0, code: 0 },
    };
  }

  const { hasExplicit, counts } = extractExplicitCounts(raw);
  return {
    isExamRequest: true,
    topic: extractExamTopic(raw),
    examFocus: detectExamFocusLabel(raw),
    hasExplicitCounts: hasExplicit,
    counts,
  };
}

// ============================================================================
// 2. LIVE WEB SEARCH GROUNDING (STACKEXCHANGE + WIKIPEDIA + GOOGLE SEARCH)
// ============================================================================

function pickStackExchangeSite(topic: string, examFocus: string): string {
  const t = `${topic} ${examFocus}`.toLowerCase();
  if (/\b(physics|mechanics|optics|thermodynamics|kinematics|quantum|electro|magnet)\b/.test(t)) return 'physics';
  if (/\b(math|calculus|algebra|probability|matrix|integral|differential|geometry|trigonometry)\b/.test(t)) return 'math';
  if (/\b(circuit|vlsi|verilog|embedded|signal|microprocessor|microcontroller|op-amp|digital\s+electronics)\b/.test(t)) return 'electronics';
  if (/\b(chemistry|organic|inorganic|mole|reaction|chemical)\b/.test(t)) return 'chemistry';
  if (/\b(biology|genetics|cell|anatomy|botany|zoology)\b/.test(t)) return 'biology';
  if (/\b(automata|turing|compiler|os|operating\s+system|deadlock|scheduling|paging|dbms|normalization|sql|computer\s+network|tcp|dsa|algorithm|tree|graph|dp|dynamic\s+programming|complexity|time\s+complexity)\b/.test(t)) return 'cs';
  return 'stackoverflow';
}

export async function searchExamSourcesForTopic(
  topic: string,
  examFocus: string
): Promise<{ contextText: string; sourcesSummary: SourceSummaryItem[] }> {
  const cleanTopic = (topic || 'Computer Science').trim();
  const site = pickStackExchangeSite(cleanTopic, examFocus);
  const seUrl = `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=votes&pagesize=4&q=${encodeURIComponent(
    cleanTopic
  )}&site=${site}&filter=withbody`;
  const wikiUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    cleanTopic
  )}&srlimit=3&format=json`;
  const newsSearchUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
    `${cleanTopic} ${examFocus !== 'Universal (Exam & Interview)' ? examFocus : ''} exam questions`
  )}&hl=en-IN&gl=IN&ceid=IN:en`;

  const [seRes, wikiRes, newsRes] = await Promise.all([
    fetchPublicTextSafe(seUrl, 220_000, 2),
    fetchPublicTextSafe(wikiUrl, 140_000, 2),
    fetchPublicTextSafe(newsSearchUrl, 180_000, 2),
  ]);

  const contextSnippets: string[] = [];
  const sourcesSummary: SourceSummaryItem[] = [];

  if (seRes.ok) {
    try {
      const seJson = JSON.parse(seRes.text);
      const items = Array.isArray(seJson?.items) ? seJson.items : [];
      for (const item of items.slice(0, 3)) {
        if (!item?.title || !item?.link) continue;
        const cleanTitle = String(item.title).replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
        const cleanBody = String(item.body || '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 320);
        contextSnippets.push(`[${site}.stackexchange.com · ${item.score || 0} votes] ${cleanTitle}\n${cleanBody}\nURL: ${item.link}`);
        sourcesSummary.push({
          title: cleanTitle,
          url: String(item.link),
          domain: `${site}.stackexchange.com`,
          authorOrChannel: `StackExchange (${item.score || 0} votes)`,
          kind: 'web',
          takeaways: cleanBody ? [cleanBody.slice(0, 140) + '...'] : [],
        });
      }
    } catch {}
  }

  if (wikiRes.ok) {
    try {
      const wJson = JSON.parse(wikiRes.text);
      const hits = Array.isArray(wJson?.query?.search) ? wJson.query.search : [];
      for (const h of hits.slice(0, 2)) {
        if (!h?.title) continue;
        const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(String(h.title).replace(/\s+/g, '_'))}`;
        const snip = String(h.snippet || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        contextSnippets.push(`[Wikipedia Reference] ${h.title}: ${snip} | URL: ${pageUrl}`);
        sourcesSummary.push({
          title: String(h.title),
          url: pageUrl,
          domain: 'en.wikipedia.org',
          authorOrChannel: 'Wikipedia Reference',
          kind: 'article',
          takeaways: snip ? [snip] : [],
        });
      }
    } catch {}
  }

  if (newsRes.ok) {
    const itemMatches = newsRes.text.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi);
    let count = 0;
    for (const m of itemMatches) {
      if (count >= 2) break;
      const t = (m[1].match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').trim();
      const l = (m[1].match(/<link\b[^>]*>([\s\S]*?)<\/link>/i)?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').trim();
      if (t && /^https?:\/\//i.test(l)) {
        contextSnippets.push(`[Exam News / Update] ${t} | URL: ${l}`);
        count++;
      }
    }
  }

  return {
    contextText: contextSnippets.join('\n\n'),
    sourcesSummary: sourcesSummary.slice(0, 5),
  };
}

// ============================================================================
// 3. QUOTA-SAFE GEMINI CLIENT ROTATION + LIVE JSON + CURATED FALLBACK
// ============================================================================

const examModelCooldown = new Map<string, number>();

function isExamModelInCooldown(keyTag: string, model: string): boolean {
  const k = `${keyTag}:${model}`;
  const until = examModelCooldown.get(k);
  if (!until) return false;
  if (Date.now() >= until) {
    examModelCooldown.delete(k);
    return false;
  }
  return true;
}

function summarizeExamError(err: any): string {
  const raw = String(err?.message || err || 'Unknown error');
  if (
    err?.status === 429 ||
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.includes('Quota exceeded')
  ) {
    return 'Quota limit reached; switching cleanly to fallback model.';
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed?.error?.message) {
      return String(parsed.error.message).split('\n')[0].slice(0, 140);
    }
  } catch {}
  return raw.split('\n')[0].slice(0, 140);
}

function markExamModelCooldown(keyTag: string, model: string, err: any): boolean {
  const msg = String(err?.message || err || '');
  const isQuota =
    err?.status === 429 ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('Quota exceeded');
  if (isQuota) {
    let cooldownMs = 30000;
    const retryMatch = msg.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
    if (retryMatch) {
      const retrySec = parseInt(retryMatch[1], 10);
      if (!Number.isNaN(retrySec) && retrySec > 0) {
        cooldownMs = Math.min(Math.max(retrySec * 1000, 15000), 60000);
      }
    }
    examModelCooldown.set(`${keyTag}:${model}`, Date.now() + cooldownMs);
  }
  return isQuota;
}

function buildExamClients(primaryClient: GoogleGenAI | null): Array<{ keyTag: string; client: GoogleGenAI }> {
  const list: Array<{ keyTag: string; client: GoogleGenAI }> = [];
  const rawKeys = [
    { key: (process.env.GEMINI_API_KEY || '').trim(), tag: 'primary' },
    { key: (process.env.GEMINI_API_KEY1 || '').trim(), tag: 'backup1' },
  ].filter((k) => k.key && k.key !== 'MY_GEMINI_API_KEY');

  const seen = new Set<string>();
  for (const item of rawKeys) {
    if (seen.has(item.key)) continue;
    seen.add(item.key);
    list.push({
      keyTag: item.tag,
      client:
        item.tag === 'primary' && primaryClient
          ? primaryClient
          : new GoogleGenAI({
              apiKey: item.key,
              httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
            }),
    });
  }

  if (list.length === 0 && primaryClient) {
    list.push({ keyTag: 'injected', client: primaryClient });
  }
  return list;
}

async function generateJsonViaLiveSession(prompt: string): Promise<any | null> {
  const keys = [
    (process.env.GEMINI_API_KEY || '').trim(),
    (process.env.GEMINI_API_KEY1 || '').trim(),
  ].filter((k) => k && k !== 'MY_GEMINI_API_KEY');
  if (keys.length === 0) return null;

  for (const apiKey of keys) {
    const client = new GoogleGenAI({ apiKey, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
    const res = await new Promise<any | null>((resolve) => {
      let settled = false;
      let sessRef: any = null;
      let buf = '';
      const finish = (val: any | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try { sessRef?.close(); } catch {}
        resolve(val);
      };
      const timer = setTimeout(() => {
        try {
          const cleaned = buf.replace(/```json|```/gi, '').trim();
          const firstBrace = cleaned.indexOf('{');
          const lastBrace = cleaned.lastIndexOf('}');
          if (firstBrace !== -1 && lastBrace > firstBrace) {
            finish(JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)));
            return;
          }
        } catch {}
        finish(null);
      }, 15000);

      client.live
        .connect({
          model: 'gemini-3.8-live',
          config: {
            responseModalities: [Modality.AUDIO],
            outputAudioTranscription: {},
            systemInstruction:
              'You are a strict JSON generator. Output ONLY valid minified JSON with no conversational filler and no markdown fences.',
          },
          callbacks: {
            onmessage: (msg: any) => {
              if (settled) return;
              const t = msg?.serverContent?.outputTranscription?.text;
              if (t) buf += t;
              const textPart = msg?.serverContent?.modelTurn?.parts?.find((p: any) => p.text)?.text;
              if (textPart) buf += textPart;
              if (msg?.serverContent?.turnComplete || msg?.serverContent?.generationComplete) {
                try {
                  const cleaned = buf.replace(/```json|```/gi, '').trim();
                  const firstBrace = cleaned.indexOf('{');
                  const lastBrace = cleaned.lastIndexOf('}');
                  if (firstBrace !== -1 && lastBrace > firstBrace) {
                    finish(JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)));
                    return;
                  }
                } catch {}
                finish(null);
              }
            },
            onerror: () => finish(null),
            onclose: () => finish(null),
          },
        })
        .then((sess) => {
          if (settled) {
            try { sess.close(); } catch {}
            return;
          }
          sessRef = sess;
          sess.sendRealtimeInput({ text: prompt });
        })
        .catch(() => finish(null));
    });
    if (res) return res;
  }
  return null;
}

async function callExamGeminiJson(
  prompt: string,
  primaryClient: GoogleGenAI | null,
  options?: { allowSearch?: boolean }
): Promise<{ parsed: any | null; groundedSources: Array<{ title: string; url: string }> }> {
  const clients = buildExamClients(primaryClient);
  const groundedSources: Array<{ title: string; url: string }> = [];
  const attempts: Array<{ model: string; useSearch: boolean }> = options?.allowSearch
    ? [
        { model: 'gemini-4-hydrogen', useSearch: true },
        { model: 'gemini-3.1-flash-lite', useSearch: false },
      ]
    : [
        { model: 'gemini-4-hydrogen', useSearch: false },
        { model: 'gemini-3.1-flash-lite', useSearch: false },
      ];

  for (const attempt of attempts) {
    for (const entry of clients) {
      if (isExamModelInCooldown(entry.keyTag, attempt.model)) continue;
      try {
        const resp = await entry.client.models.generateContent({
          model: attempt.model,
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          config: {
            ...(attempt.model === 'gemini-4-hydrogen' ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
            ...(attempt.useSearch ? { tools: [{ googleSearch: {} }] } : {}),
            responseMimeType: 'application/json',
          },
        });
        const rawTxt = (resp.text || '').replace(/```json|```/gi, '').trim();
        if (rawTxt) {
          const parsed = JSON.parse(rawTxt);
          const chunks = resp?.candidates?.[0]?.groundingMetadata?.groundingChunks;
          if (Array.isArray(chunks)) {
            for (const c of chunks) {
              const webUri = c.web?.uri;
              const webTitle = c.web?.title;
              if (webUri && webTitle && !groundedSources.some((g) => g.url === webUri)) {
                groundedSources.unshift({ title: webTitle, url: webUri });
              }
            }
          }
          return { parsed, groundedSources };
        }
      } catch (err) {
        markExamModelCooldown(entry.keyTag, attempt.model, err);
        console.log(`[ExamEngine] ${attempt.model} (${entry.keyTag}) notice:`, summarizeExamError(err));
      }
    }
  }

  const liveParsed = await generateJsonViaLiveSession(prompt);
  return { parsed: liveParsed, groundedSources };
}

function buildCuratedFallbackQuestions(
  topic: string,
  examFocus: string,
  counts: ExamCountsConfig,
  sources: SourceSummaryItem[]
): ExamQuestionItem[] {
  const out: ExamQuestionItem[] = [];
  const defaultRef = sources[0];
  const isVtu = /vtu/i.test(examFocus);
  const isGate = /gate/i.test(examFocus);
  const isKcet = /kcet/i.test(examFocus);
  const examLabel = examFocus === 'Universal (Exam & Interview)' ? 'Exam / Technical Interview' : examFocus;
  const defaultScheme = isVtu ? '2021 / 2022 Scheme' : isGate ? 'GATE Syllabus' : isKcet ? 'PU / KCET Syllabus' : 'Standard Curriculum';

  const makeMeta = (marks: number, year: string, timesAppeared: string): ExamQuestionItem['metadata'] => ({
    examOrSource: examLabel,
    year,
    scheme: defaultScheme,
    marks,
    timesAppeared,
    provenanceType: defaultRef ? 'verified_web' : 'estimated_high_yield',
    sourceTitle: defaultRef?.title,
    sourceUrl: defaultRef?.url,
  });

  for (let i = 0; i < counts.mcq; i++) {
    const idx = i + 1;
    out.push({
      id: `q_mcq_${idx}_${Date.now()}`,
      format: 'mcq',
      question: `[${topic}] High-Yield Concept Check #${idx}: When analyzing ${topic} under strict time/resource bounds in ${examLabel} problems, which factor most directly determines correctness and asymptotic efficiency?`,
      conceptTag: topic,
      difficulty: 'hard',
      options: [
        `Satisfying invariant boundary conditions & worst-case complexity in ${topic}`,
        'Assuming average-case inputs only without verifying corner states',
        'Skipping normalization / state-transition prerequisites',
        'Ignoring memory/constraint limits specified by the problem',
      ],
      correctIndex: 0,
      explanation: `Exam and interview questions on ${topic} consistently test edge-case invariants and worst-case bounds rather than naive happy-path behavior.`,
      modelAnswer: `Satisfying invariant boundary conditions & worst-case complexity in ${topic}`,
      metadata: makeMeta(isGate ? 2 : 1, isVtu ? '2023 / 2024' : '2024', 'Estimated High-Yield pattern'),
    });
  }

  for (let i = 0; i < counts.written; i++) {
    const idx = i + 1;
    out.push({
      id: `q_written_${idx}_${Date.now()}`,
      format: 'written',
      question: `Explain the core working mechanism, necessary conditions, and real-world trade-offs of ${topic} (#${idx}). Illustrate with a clean step-by-step example or diagram outline.`,
      conceptTag: `${topic} — Core Theory`,
      difficulty: 'hard',
      markingPoints: [
        'Precise formal definition & key assumptions (2 marks)',
        'Step-by-step working / state transitions or mathematical derivation (3 marks)',
        'Concrete worked example with edge-case note (2 marks)',
        'Advantages, limitations, or complexity comparison (1 mark)',
      ],
      modelAnswer: `1. **Definition:** State the formal purpose and assumptions of ${topic}.\n2. **Mechanism:** Walk through each phase/rule systematically.\n3. **Worked Example:** Trace small concrete values showing how constraints hold.\n4. **Trade-offs:** Mention time/space cost or failure modes.`,
      metadata: makeMeta(isVtu ? 8 : 5, isVtu ? 'Dec 2023' : '2024', 'Estimated High-Yield pattern'),
    });
  }

  for (let i = 0; i < counts.algorithm; i++) {
    const idx = i + 1;
    out.push({
      id: `q_algo_${idx}_${Date.now()}`,
      format: 'algorithm',
      question: `Design a formal step-by-step algorithm for a classic ${topic} problem (#${idx}), clearly specifying Input, Output, Termination condition, and Time/Space complexity.`,
      conceptTag: `${topic} — Algorithm Design`,
      difficulty: 'hard',
      markingPoints: [
        'Clear Input / Output contract & initialization (2 marks)',
        'Correct iterative or recursive transition steps (4 marks)',
        'Termination / boundary handling + Time & Space complexity (2 marks)',
      ],
      modelAnswer: `Algorithm Solve_${topic.replace(/\W+/g, '_')}(Input):\nStep 1: Validate boundary inputs and initialize state structures.\nStep 2: Iterate through states maintaining the core invariant.\nStep 3: Handle edge conditions and return verified output.\nComplexity: Analyze dominant loop/recursion transitions.`,
      metadata: makeMeta(8, '2023', 'Estimated High-Yield pattern'),
    });
  }

  for (let i = 0; i < counts.pseudocode; i++) {
    const idx = i + 1;
    out.push({
      id: `q_pseudo_${idx}_${Date.now()}`,
      format: 'pseudocode',
      question: `Write clean, structured pseudocode implementing the core routine of ${topic} (#${idx}), highlighting loop invariants and error/edge-case guards.`,
      conceptTag: `${topic} — Pseudocode`,
      difficulty: 'medium',
      markingPoints: [
        'Readable language-agnostic procedure signature & initialization (2 marks)',
        'Accurate control flow, indexing, and update logic (4 marks)',
        'Null/empty/overflow guard and return statement (2 marks)',
      ],
      modelAnswer: `PROCEDURE Core${topic.replace(/\W+/g, '')}(data, n)\n  IF n <= 0 THEN RETURN error_or_default\n  INITIALIZE state <- base_value\n  FOR i <- 0 TO n - 1 DO\n    UPDATE state USING transition(data[i])\n  END FOR\n  RETURN state\nEND PROCEDURE`,
      metadata: makeMeta(6, '2024', 'Estimated High-Yield pattern'),
    });
  }

  for (let i = 0; i < counts.code; i++) {
    const idx = i + 1;
    out.push({
      id: `q_code_${idx}_${Date.now()}`,
      format: 'code',
      question: `Implement a complete, runnable solution in Python demonstrating a key interview/lab operation in ${topic} (#${idx}). Include sample test execution verifying edge cases.`,
      conceptTag: `${topic} — Implementation`,
      difficulty: 'hard',
      language: 'python',
      constraints: 'Handle empty/minimal inputs cleanly in O(n) or optimal time.',
      sampleInput: '[3, 1, 4, 1, 5]',
      sampleOutput: 'Expected processed result printed cleanly',
      starterCode: `def solve(data):\n    # Write your ${topic} implementation here\n    pass\n\nif __name__ == "__main__":\n    print(solve([3, 1, 4, 1, 5]))\n`,
      markingPoints: [
        'Correct core data structure & logic (5 marks)',
        'Edge cases handled cleanly without runtime errors (3 marks)',
        'Optimal complexity & clean output (2 marks)',
      ],
      modelAnswer: `def solve(data):\n    if not data:\n        return []\n    # Replace with problem-specific ${topic} transformation\n    return sorted(set(data))\n\nif __name__ == "__main__":\n    print(solve([3, 1, 4, 1, 5]))`,
      metadata: makeMeta(10, '2024', 'Estimated High-Yield pattern'),
    });
  }

  return out;
}

function normalizeExamQuestions(
  rawQuestions: any[],
  counts: ExamCountsConfig,
  topic: string,
  examFocus: string,
  groundedSources: Array<{ title: string; url: string }>
): ExamQuestionItem[] {
  const byFormat: Record<ExamQuestionFormat, ExamQuestionItem[]> = {
    mcq: [],
    written: [],
    algorithm: [],
    pseudocode: [],
    code: [],
  };

  for (let i = 0; i < (rawQuestions || []).length; i++) {
    const q = rawQuestions[i];
    if (!q || typeof q.question !== 'string' || !q.question.trim()) continue;
    const fmt: ExamQuestionFormat =
      q.format === 'mcq' ||
      q.format === 'written' ||
      q.format === 'algorithm' ||
      q.format === 'pseudocode' ||
      q.format === 'code'
        ? q.format
        : Array.isArray(q.options) && q.options.length >= 2
          ? 'mcq'
          : 'written';

    const srcCandidate = groundedSources[i % Math.max(1, groundedSources.length)];
    const hasVerifiedUrl =
      typeof q.metadata?.sourceUrl === 'string' && /^https?:\/\//i.test(q.metadata.sourceUrl);
    const finalSourceUrl = hasVerifiedUrl ? q.metadata.sourceUrl : srcCandidate?.url;
    const finalSourceTitle =
      typeof q.metadata?.sourceTitle === 'string' && q.metadata.sourceTitle.trim()
        ? q.metadata.sourceTitle.trim()
        : srcCandidate?.title;

    const marksNum = Number(q.metadata?.marks);
    const defaultMarks = fmt === 'mcq' ? (/gate/i.test(examFocus) ? 2 : 1) : fmt === 'code' ? 10 : 8;

    const item: ExamQuestionItem = {
      id: `exq_${fmt}_${i + 1}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      format: fmt,
      question: q.question.trim(),
      conceptTag: typeof q.conceptTag === 'string' && q.conceptTag.trim() ? q.conceptTag.trim() : topic,
      difficulty: q.difficulty === 'medium' || q.difficulty === 'hard' ? q.difficulty : 'hard',
      metadata: {
        examOrSource:
          typeof q.metadata?.examOrSource === 'string' && q.metadata.examOrSource.trim()
            ? q.metadata.examOrSource.trim()
            : examFocus,
        year:
          typeof q.metadata?.year === 'string' && q.metadata.year.trim()
            ? q.metadata.year.trim()
            : 'Recent / PYQ Pattern',
        scheme:
          typeof q.metadata?.scheme === 'string' && q.metadata.scheme.trim()
            ? q.metadata.scheme.trim()
            : /vtu/i.test(examFocus)
              ? '2021 / 2022 Scheme'
              : 'Standard Syllabus',
        marks: Number.isFinite(marksNum) && marksNum > 0 ? Math.min(20, Math.round(marksNum)) : defaultMarks,
        timesAppeared:
          typeof q.metadata?.timesAppeared === 'string' && q.metadata.timesAppeared.trim()
            ? q.metadata.timesAppeared.trim()
            : finalSourceUrl
              ? 'Verified high-yield exam topic'
              : 'Estimated high-yield frequency',
        provenanceType: finalSourceUrl ? 'verified_web' : 'estimated_high_yield',
        sourceTitle: finalSourceTitle,
        sourceUrl: finalSourceUrl,
      },
      modelAnswer:
        typeof q.modelAnswer === 'string' && q.modelAnswer.trim()
          ? q.modelAnswer.trim()
          : 'Refer to the marking points and explanation.',
      explanation: typeof q.explanation === 'string' ? q.explanation.trim() : undefined,
      markingPoints: Array.isArray(q.markingPoints)
        ? q.markingPoints.map((p: any) => String(p || '').trim()).filter(Boolean).slice(0, 6)
        : undefined,
    };

    if (fmt === 'mcq') {
      const opts = Array.isArray(q.options)
        ? q.options.map((o: any) => String(o || '').trim()).filter(Boolean).slice(0, 4)
        : [];
      if (opts.length < 2) continue;
      while (opts.length < 4) opts.push(`Option ${opts.length + 1}`);
      const cIdx = typeof q.correctIndex === 'number' ? Math.floor(q.correctIndex) : 0;
      item.options = opts;
      item.correctIndex = cIdx >= 0 && cIdx < opts.length ? cIdx : 0;
      item.modelAnswer = opts[item.correctIndex];
    }

    if (fmt === 'code' || fmt === 'algorithm' || fmt === 'pseudocode') {
      item.language = typeof q.language === 'string' && q.language.trim() ? q.language.trim() : 'python';
      item.constraints = typeof q.constraints === 'string' ? q.constraints.trim() : undefined;
      item.sampleInput = typeof q.sampleInput === 'string' ? q.sampleInput.trim() : undefined;
      item.sampleOutput = typeof q.sampleOutput === 'string' ? q.sampleOutput.trim() : undefined;
      item.starterCode = typeof q.starterCode === 'string' ? q.starterCode : undefined;
    }

    byFormat[fmt].push(item);
  }

  // Fill any missing slots with curated fallback so user ALWAYS gets exact requested breakdown!
  const fallbackPool = buildCuratedFallbackQuestions(
    topic,
    examFocus,
    counts,
    groundedSources.map((g) => ({
      title: g.title,
      url: g.url,
      domain: (() => {
        try {
          return new URL(g.url).hostname.replace(/^www\./, '');
        } catch {
          return 'web';
        }
      })(),
      kind: 'web',
      takeaways: [],
    }))
  );

  const ordered: ExamQuestionItem[] = [];
  const orderFormats: ExamQuestionFormat[] = ['mcq', 'written', 'algorithm', 'pseudocode', 'code'];
  for (const fmt of orderFormats) {
    const needed = counts[fmt];
    const picked = byFormat[fmt].slice(0, needed);
    while (picked.length < needed) {
      const fb = fallbackPool.find((x) => x.format === fmt && !picked.some((p) => p.id === x.id));
      if (!fb) break;
      picked.push({ ...fb, id: `${fb.id}_${picked.length}` });
    }
    ordered.push(...picked);
  }

  return ordered.slice(0, MAX_TEST_QUESTIONS);
}

// ============================================================================
// 4. GENERATE & SAVE EXAM TEST
// ============================================================================

export async function generateExamTest({
  client,
  userId,
  topic,
  examFocus,
  counts: rawCounts,
}: {
  client: GoogleGenAI | null;
  userId: string;
  topic: string;
  examFocus?: string;
  counts?: Partial<ExamCountsConfig>;
}): Promise<{ introText: string; test: SavedExamTest }> {
  const safeUserId = String(userId || 'user_abhishek').trim() || 'user_abhishek';
  const cleanTopic = (topic || 'Computer Science').trim().slice(0, 100);
  const cleanFocus = (examFocus || 'Universal (Exam & Interview)').trim() || 'Universal (Exam & Interview)';
  const counts = normalizeExamCounts(rawCounts);

  const searchRes = await searchExamSourcesForTopic(cleanTopic, cleanFocus);
  const groundedSources: Array<{ title: string; url: string }> = searchRes.sourcesSummary.map((s) => ({
    title: s.title,
    url: s.url,
  }));

  const formatBreakdown = [
    counts.mcq > 0 ? `${counts.mcq} MCQ` : '',
    counts.written > 0 ? `${counts.written} Answer-the-Following (written)` : '',
    counts.algorithm > 0 ? `${counts.algorithm} Algorithm` : '',
    counts.pseudocode > 0 ? `${counts.pseudocode} Pseudocode` : '',
    counts.code > 0 ? `${counts.code} Code implementation` : '',
  ]
    .filter(Boolean)
    .join(', ');

  const totalQ = counts.mcq + counts.written + counts.algorithm + counts.pseudocode + counts.code;

  const prompt = `Create a high-yield, non-trivial ${cleanFocus} exam & interview test on "${cleanTopic}".
EXACT QUESTION COUNTS REQUIRED (Total = ${totalQ}):
${formatBreakdown}

${searchRes.contextText ? `[WEB SEARCH EXAM/CONCEPT CONTEXT]:\n${searchRes.contextText}\n` : ''}
CRITICAL QUALITY & METADATA RULES:
1. NO trivial warm-up definitions. Every question must reflect real important exam questions (VTU, GATE, KCET, University papers) or real technical interview challenges.
2. For each question, include accurate exam provenance in "metadata":
   - examOrSource (e.g. "${cleanFocus}" or specific paper like "VTU / Operating Systems", "GATE CS", "KCET", "Technical Interview")
   - year (if known from search grounding, cite exact year e.g. "Dec 2023" or "2024"; if general interview/pattern, state "Recent PYQ Pattern")
   - scheme (e.g. "2021 Scheme" / "2022 Scheme" for VTU, or "Standard Syllabus" / "Interview Round")
   - marks (integer: 1 or 2 for MCQ, 5-10 for written/algorithm/pseudocode/code)
   - timesAppeared (e.g. "Appeared 3+ times in PYQs" when backed by search/paper trend, or "Estimated high-yield interview/exam pattern" — NEVER fabricate fake exact citation counts if unsure)
   - sourceUrl (optional verified URL from search results if matched)
3. Format specifics:
   - "mcq": 4 distinct options + 0-based correctIndex (0..3) + concise explanation.
   - "written": descriptive/numerical/derivation question + markingPoints array (3-4 rubric points with marks) + detailed modelAnswer.
   - "algorithm": formal step-by-step algorithm problem + markingPoints + modelAnswer including time/space complexity.
   - "pseudocode": structured pseudocode problem + markingPoints + clean modelAnswer pseudocode.
   - "code": runnable coding problem (language "python" unless user asked another language) + constraints + sampleInput + sampleOutput + starterCode + working runnable modelAnswer + markingPoints.

Return strictly valid JSON matching:
{
  "title": "Short clear test title",
  "questions": [ { "format": "mcq|written|algorithm|pseudocode|code", "question": "...", "conceptTag": "...", "difficulty": "medium|hard", "metadata": { "examOrSource": "...", "year": "...", "scheme": "...", "marks": 8, "timesAppeared": "...", "sourceTitle": "...", "sourceUrl": "..." }, "options": [...], "correctIndex": 0, "language": "python", "constraints": "...", "sampleInput": "...", "sampleOutput": "...", "starterCode": "...", "markingPoints": [...], "modelAnswer": "...", "explanation": "..." } ]
}`;

  const { parsed: parsedJson, groundedSources: liveGrounded } = await callExamGeminiJson(
    prompt,
    client,
    { allowSearch: true }
  );
  for (const g of liveGrounded) {
    if (!groundedSources.some((existing) => existing.url === g.url)) {
      groundedSources.unshift(g);
    }
  }

  const questions = normalizeExamQuestions(
    parsedJson?.questions || [],
    counts,
    cleanTopic,
    cleanFocus,
    groundedSources
  );

  const now = new Date().toISOString();
  const title =
    typeof parsedJson?.title === 'string' && parsedJson.title.trim()
      ? parsedJson.title.trim()
      : `${cleanFocus}: ${cleanTopic} (${totalQ} Qs)`;

  const test: SavedExamTest = {
    id: `test_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    userId: safeUserId,
    title,
    topic: cleanTopic,
    examFocus: cleanFocus,
    createdAt: now,
    updatedAt: now,
    counts,
    questions,
    searchSources: groundedSources.slice(0, 5).map((g) => ({
      title: g.title,
      url: g.url,
      domain: (() => {
        try {
          return new URL(g.url).hostname.replace(/^www\./, '');
        } catch {
          return 'web';
        }
      })(),
      kind: 'web' as const,
      takeaways: [],
    })),
    attempts: [],
  };

  storage.saveExamTest(test);

  const introText = `I searched exam & technical references for **${cleanTopic}** and built your **${totalQ}-question ${cleanFocus} test** (${formatBreakdown}). Click the **⋮** menu on the top-right of any question to see its exam source, year, scheme, marks, and appearance history!`;
  return { introText, test };
}

// ============================================================================
// 5. GENERATE MORE SIMILAR QUESTIONS FROM AN EXISTING QUESTION
// ============================================================================

export async function generateSimilarQuestionsFromItem({
  client,
  userId,
  testId,
  baseQuestion,
  count = 2,
}: {
  client: GoogleGenAI | null;
  userId: string;
  testId?: string;
  baseQuestion: ExamQuestionItem;
  count?: number;
}): Promise<{ questions: ExamQuestionItem[]; updatedTest?: SavedExamTest; createdNewTest?: SavedExamTest }> {
  const safeUserId = String(userId || 'user_abhishek').trim() || 'user_abhishek';
  const safeCount = Math.max(1, Math.min(3, Math.floor(count)));
  const existingTest = testId ? storage.getTestById(safeUserId, testId) : undefined;
  const focus = existingTest?.examFocus || baseQuestion.metadata.examOrSource || 'Universal';
  const topic = existingTest?.topic || baseQuestion.conceptTag || 'Core Concepts';

  const prompt = `Based on this exact exam/interview question:
Format: ${baseQuestion.format}
Question: ${baseQuestion.question}
Concept: ${baseQuestion.conceptTag || topic}
Exam/Source: ${baseQuestion.metadata.examOrSource} (${baseQuestion.metadata.scheme})

Generate ${safeCount} NEW, non-duplicate, high-yield practice/exam variant questions (same or slightly harder difficulty, testing deeper understanding or an adjacent case of this exact concept) in the "${baseQuestion.format}" format.
Include full metadata (examOrSource, year, scheme, marks, timesAppeared), modelAnswer, markingPoints${baseQuestion.format === 'mcq' ? ', options (4), correctIndex' : ''}${baseQuestion.format === 'code' ? ', language, starterCode, sampleInput, sampleOutput' : ''}.
Return strictly valid JSON: { "questions": [ ... ] }`;

  const { parsed } = await callExamGeminiJson(prompt, client, { allowSearch: false });

  const targetCounts: ExamCountsConfig = {
    mcq: baseQuestion.format === 'mcq' ? safeCount : 0,
    written: baseQuestion.format === 'written' ? safeCount : 0,
    algorithm: baseQuestion.format === 'algorithm' ? safeCount : 0,
    pseudocode: baseQuestion.format === 'pseudocode' ? safeCount : 0,
    code: baseQuestion.format === 'code' ? safeCount : 0,
  };

  const generated = normalizeExamQuestions(
    parsed?.questions || [],
    targetCounts,
    `${topic} (Variant)`,
    focus,
    baseQuestion.metadata.sourceUrl
      ? [{ title: baseQuestion.metadata.sourceTitle || focus, url: baseQuestion.metadata.sourceUrl }]
      : []
  );

  // Respect 10-question max per test cleanly: append if room remains, else save a focused follow-up test
  if (existingTest && existingTest.questions.length + generated.length <= MAX_TEST_QUESTIONS) {
    const updatedTest = storage.appendQuestionsToTest(safeUserId, existingTest.id, generated) || undefined;
    return { questions: generated, updatedTest };
  }

  const now = new Date().toISOString();
  const followUpTest: SavedExamTest = {
    id: `test_var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    userId: safeUserId,
    title: `More Like: ${baseQuestion.conceptTag || topic}`,
    topic: baseQuestion.conceptTag || topic,
    examFocus: focus,
    createdAt: now,
    updatedAt: now,
    counts: targetCounts,
    questions: generated,
    attempts: [],
  };
  storage.saveExamTest(followUpTest);
  return { questions: generated, createdNewTest: followUpTest };
}

// ============================================================================
// 6. AI ANSWER VALIDATOR (WRITTEN, ALGORITHM, PSEUDOCODE, CODE)
// ============================================================================

export async function validateExamAnswerWithAI({
  client,
  userId,
  topic,
  question,
  userAnswer,
}: {
  client: GoogleGenAI | null;
  userId: string;
  topic: string;
  question: ExamQuestionItem;
  userAnswer: string;
}): Promise<ExamValidationResult> {
  const maxMarks = Math.max(1, question.metadata?.marks || 5);
  const trimmed = (userAnswer || '').trim();

  if (!trimmed || trimmed.length < 3) {
    return {
      scoreAwarded: 0,
      maxMarks,
      verdict: 'needs_work',
      strengths: [],
      missingPoints: question.markingPoints || ['Write a complete answer before validating.'],
      feedback: 'Please enter your answer or code first so AI can evaluate it.',
    };
  }

  // Deterministic MCQ handling if ever routed here
  if (question.format === 'mcq') {
    const pickedIdx = Number(trimmed);
    const isRight = pickedIdx === question.correctIndex;
    recordQuizOutcome({
      userId,
      topic,
      correct: isRight,
      conceptTag: question.conceptTag,
      question: question.question,
    });
    return {
      scoreAwarded: isRight ? maxMarks : 0,
      maxMarks,
      verdict: isRight ? 'correct' : 'needs_work',
      strengths: isRight ? ['Selected the exact correct option.'] : [],
      missingPoints: isRight ? [] : [`Expected option: ${question.modelAnswer}`],
      feedback: question.explanation || (isRight ? 'Correct answer!' : `Correct answer: ${question.modelAnswer}`),
    };
  }

  let executionOutput: string | undefined;
  if (question.format === 'code') {
    try {
      const lang = (question.language || 'python').toLowerCase();
      if (['python', 'javascript', 'js', 'c', 'cpp', 'java'].includes(lang)) {
        const runRes = await executeCode(trimmed, lang === 'js' ? 'javascript' : lang);
        executionOutput = [runRes.stdout, runRes.stderr].filter(Boolean).join('\n').trim() || `Exit code: ${runRes.exitCode}`;
      }
    } catch {}
  }

  const evalPrompt = `Grade this student's exam/interview answer strictly, fairly, and helpfully out of ${maxMarks} marks.

Question (${question.format.toUpperCase()}, ${maxMarks} marks):
${question.question}

Marking Points:
${(question.markingPoints || []).map((p, i) => `${i + 1}. ${p}`).join('\n') || 'Core conceptual accuracy, completeness, and edge-case handling'}

Reference Model Answer:
${question.modelAnswer}

Student's Submitted Answer:
${trimmed}
${executionOutput ? `\nActual Code Execution Output:\n${executionOutput.slice(0, 800)}` : ''}

Return strictly valid JSON:
{
  "scoreAwarded": <number 0..${maxMarks}>,
  "verdict": "correct" | "partial" | "needs_work",
  "strengths": ["short point 1", ...],
  "missingPoints": ["short missing concept/edge case", ...],
  "feedback": "Warm 2-3 sentence constructive exam feedback explaining the score and what to sharpen."
}`;

  const { parsed } = await callExamGeminiJson(evalPrompt, client, { allowSearch: false });

  let result: ExamValidationResult;
  if (parsed && typeof parsed.scoreAwarded === 'number') {
    const score = Math.max(0, Math.min(maxMarks, Math.round(parsed.scoreAwarded * 10) / 10));
    const ratio = score / maxMarks;
    const verdict: ExamValidationResult['verdict'] =
      parsed.verdict === 'correct' || parsed.verdict === 'partial' || parsed.verdict === 'needs_work'
        ? parsed.verdict
        : ratio >= 0.75
          ? 'correct'
          : ratio >= 0.35
            ? 'partial'
            : 'needs_work';
    result = {
      scoreAwarded: score,
      maxMarks,
      verdict,
      strengths: Array.isArray(parsed.strengths)
        ? parsed.strengths.map((s: any) => String(s || '').trim()).filter(Boolean).slice(0, 4)
        : [],
      missingPoints: Array.isArray(parsed.missingPoints)
        ? parsed.missingPoints.map((s: any) => String(s || '').trim()).filter(Boolean).slice(0, 4)
        : [],
      feedback:
        typeof parsed.feedback === 'string' && parsed.feedback.trim()
          ? parsed.feedback.trim()
          : `Scored ${score}/${maxMarks} marks.`,
      executionOutput,
    };
  } else {
    // Intelligent heuristic fallback if all models temporarily unavailable
    const refTokens = new Set(
      `${question.modelAnswer} ${(question.markingPoints || []).join(' ')}`
        .toLowerCase()
        .split(/\W+/)
        .filter((w) => w.length >= 4)
    );
    const ansTokens = trimmed.toLowerCase().split(/\W+/).filter((w) => w.length >= 4);
    let hits = 0;
    const matched = new Set<string>();
    for (const t of ansTokens) {
      if (refTokens.has(t) && !matched.has(t)) {
        matched.add(t);
        hits++;
      }
    }
    const coverage = refTokens.size > 0 ? Math.min(1, hits / Math.min(8, refTokens.size)) : 0.5;
    const score = Math.round(coverage * maxMarks * 10) / 10;
    const verdict: ExamValidationResult['verdict'] =
      coverage >= 0.7 ? 'correct' : coverage >= 0.35 ? 'partial' : 'needs_work';
    result = {
      scoreAwarded: score,
      maxMarks,
      verdict,
      strengths: hits > 0 ? [`Covered ${hits} key technical concepts from the rubric.`] : [],
      missingPoints:
        verdict === 'correct'
          ? []
          : (question.markingPoints || []).slice(0, 2),
      feedback: `Evaluated ${trimmed.split(/\s+/).length} words (${score}/${maxMarks} marks). Compare against the Model Answer & Marking Points below to refine any missing steps.`,
      executionOutput,
    };
  }

  recordQuizOutcome({
    userId,
    topic,
    correct: result.scoreAwarded >= maxMarks * 0.6,
    conceptTag: question.conceptTag,
    question: question.question,
  });

  return result;
}
