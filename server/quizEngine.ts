import { ThinkingLevel, Type } from '@google/genai';
import type { GoogleGenAI } from '@google/genai';
import { storage } from './storage.ts';
import type { QuizDeckData, QuizFlashcardItem, TopicProgress } from '../src/types.ts';

export function detectQuizIntent(userMessage: string): boolean {
  const lower = (userMessage || '').trim().toLowerCase();
  if (!lower) return false;

  if (
    /\b(quiz me|test me|give me a quiz|start a quiz|practice quiz|practice questions|mcq quiz|flashcards?|flash cards?|make flashcards|create flashcards|review weak areas|test my understanding|pop quiz)\b/i.test(
      lower
    )
  ) {
    return true;
  }

  return false;
}

function inferQuizTopic(
  topicOrPrompt: string,
  conversationHistory: Array<{ role: string; text: string }>,
  topics: TopicProgress[]
): string {
  const cleanPrompt = (topicOrPrompt || '')
    .replace(/^(?:hey\s+)?(?:modi|aura)[,\s]*/i, '')
    .replace(
      /\b(please|can you|could you|give me|start|make|create|a|an|the|interactive|quick|short|quiz me|quiz|test me|flashcards?|flash cards?|on|about|for|from|of|review)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (
    cleanPrompt &&
    !/^(this|that|it|above|previous|what we discussed|same|last topic|recent topic|weak areas?)$/i.test(
      cleanPrompt
    ) &&
    cleanPrompt.length >= 2
  ) {
    return cleanPrompt.slice(0, 80);
  }

  for (let i = conversationHistory.length - 1; i >= 0; i--) {
    const msg = conversationHistory[i];
    if (msg?.role === 'user' && msg.text?.trim() && !detectQuizIntent(msg.text)) {
      return msg.text.trim().slice(0, 80);
    }
  }

  const weak = topics.find((t) => t.level === 'needs_practice' || t.needsRevision);
  if (weak) return weak.topic;

  return 'Computer Science & General Problem Solving';
}

function normalizeQuizDeck(raw: any, fallbackTopic: string, adaptiveNote?: string): QuizDeckData {
  const topic =
    typeof raw?.topic === 'string' && raw.topic.trim() ? raw.topic.trim() : fallbackTopic;
  const difficulty =
    raw?.difficulty === 'easy' || raw?.difficulty === 'medium' || raw?.difficulty === 'hard'
      ? raw.difficulty
      : 'medium';

  const rawCards = Array.isArray(raw?.cards) ? raw.cards : [];
  const cards: QuizFlashcardItem[] = rawCards
    .slice(0, 6)
    .map((c: any, idx: number): QuizFlashcardItem | null => {
      const question = typeof c?.question === 'string' ? c.question.trim() : '';
      const rawOptions = Array.isArray(c?.options)
        ? c.options.map((o: any) => String(o || '').trim()).filter(Boolean)
        : [];
      if (!question || rawOptions.length < 2) return null;

      const options = rawOptions.slice(0, 4);
      while (options.length < 4) {
        options.push(`Option ${options.length + 1}`);
      }

      const rawIdx = typeof c?.correctIndex === 'number' ? Math.floor(c.correctIndex) : 0;
      const correctIndex = rawIdx >= 0 && rawIdx < options.length ? rawIdx : 0;
      const explanation =
        typeof c?.explanation === 'string' && c.explanation.trim()
          ? c.explanation.trim()
          : `The correct answer is "${options[correctIndex]}".`;
      const flashcardFront =
        typeof c?.flashcardFront === 'string' && c.flashcardFront.trim()
          ? c.flashcardFront.trim()
          : question;
      const flashcardBack =
        typeof c?.flashcardBack === 'string' && c.flashcardBack.trim()
          ? c.flashcardBack.trim()
          : `${options[correctIndex]} — ${explanation}`;

      return {
        id: `q_${idx + 1}_${Date.now()}`,
        question,
        options,
        correctIndex,
        hint: typeof c?.hint === 'string' && c.hint.trim() ? c.hint.trim() : undefined,
        explanation,
        flashcardFront,
        flashcardBack,
        conceptTag:
          typeof c?.conceptTag === 'string' && c.conceptTag.trim() ? c.conceptTag.trim() : topic,
      };
    })
    .filter((item: QuizFlashcardItem | null): item is QuizFlashcardItem => item !== null);

  if (cards.length === 0) {
    return buildFallbackQuizDeck(topic, adaptiveNote);
  }

  return {
    topic,
    difficulty,
    adaptiveNote:
      typeof raw?.adaptiveNote === 'string' && raw.adaptiveNote.trim()
        ? raw.adaptiveNote.trim()
        : adaptiveNote,
    cards,
  };
}

function buildFallbackQuizDeck(topic: string, adaptiveNote?: string): QuizDeckData {
  const lower = topic.toLowerCase();
  if (/(turing|automata|dfa|nfa|toc|regular|pda|chomsky|halting)/i.test(lower)) {
    return {
      topic: topic || 'Theory of Computation',
      difficulty: 'medium',
      adaptiveNote: adaptiveNote || 'Focused on core state transitions and decidability concepts.',
      cards: [
        {
          id: 'toc_1',
          question: 'Which machine model is the weakest one capable of recognizing L = {0^n 1^n | n >= 0}?',
          options: [
            'Deterministic Finite Automaton (DFA)',
            'Pushdown Automaton (PDA)',
            'Mealy Machine',
            'Moore Machine',
          ],
          correctIndex: 1,
          hint: 'Finite automata cannot count unbounded matching symbols without auxiliary memory.',
          explanation: '0^n 1^n is context-free and requires a stack (PDA) to match counts of 0s and 1s.',
          flashcardFront: 'Minimum automaton class for L = {0^n 1^n}',
          flashcardBack: 'Pushdown Automaton (PDA) — uses a LIFO stack to match 0s and 1s.',
          conceptTag: 'Chomsky Hierarchy',
        },
        {
          id: 'toc_2',
          question: 'What differentiates a Turing Machine from a Pushdown Automaton?',
          options: [
            'A finite set of states',
            'An unbounded read/write tape with bidirectional head movement',
            'Epsilon transitions only',
            'Acceptance by final state',
          ],
          correctIndex: 1,
          hint: 'Think about how the tape head moves compared to a LIFO stack.',
          explanation: 'A Turing Machine can move both left and right and overwrite cells anywhere on its infinite tape.',
          flashcardFront: 'Key power of a Turing Machine over a PDA',
          flashcardBack: 'Read/write infinite tape with arbitrary left/right head movement.',
          conceptTag: 'Turing Machines',
        },
        {
          id: 'toc_3',
          question: 'Is the Halting Problem for arbitrary Turing Machines decidable?',
          options: [
            'Yes, in polynomial time',
            'Yes, using a two-tape TM',
            'No, it is undecidable (though recursively enumerable)',
            'Only for single-letter alphabets',
          ],
          correctIndex: 2,
          hint: 'Recall Turing’s diagonalization proof.',
          explanation: 'No general algorithm can decide whether an arbitrary TM halts on every input.',
          flashcardFront: 'Decidability of the Halting Problem',
          flashcardBack: 'Undecidable (recognizable / recursively enumerable, not decidable).',
          conceptTag: 'Decidability',
        },
        {
          id: 'toc_4',
          question: 'Every Nondeterministic Finite Automaton (NFA) has an equivalent DFA.',
          options: [
            'True, via subset construction',
            'False, NFAs accept context-free languages',
            'Only when there are no epsilon transitions',
            'Only for binary alphabets',
          ],
          correctIndex: 0,
          hint: 'Subsets of NFA states form single states in the equivalent DFA.',
          explanation: 'Subset (powerset) construction converts any NFA into an equivalent DFA recognizing the exact same regular language.',
          flashcardFront: 'NFA vs DFA Equivalence',
          flashcardBack: 'Equal in expressive power — subset construction converts any NFA to a DFA.',
          conceptTag: 'Finite Automata',
        },
      ],
    };
  }

  return {
    topic: topic || 'Concept Check',
    difficulty: 'medium',
    adaptiveNote: adaptiveNote || 'Interactive recall deck generated from your session.',
    cards: [
      {
        id: 'gen_1',
        question: `What is the best strategy to master "${topic}" quickly?`,
        options: [
          'Active recall with concrete examples and edge cases',
          'Passive re-reading without testing yourself',
          'Skipping foundational definitions',
          'Memorizing answers without checking steps',
        ],
        correctIndex: 0,
        hint: 'Testing yourself exposes gaps early.',
        explanation: 'Active recall paired with step-by-step trace verification builds lasting intuition.',
        flashcardFront: `Core practice habit for ${topic}`,
        flashcardBack: 'Test understanding with small concrete examples and verify edge cases.',
        conceptTag: topic,
      },
      {
        id: 'gen_2',
        question: 'When analyzing an unfamiliar problem, what should you check first?',
        options: [
          'Constraints, input domain, and boundary cases',
          'Skip constraints and guess the final formula',
          'Optimize before correctness is clear',
          'Ignore units or types',
        ],
        correctIndex: 0,
        hint: 'Boundary cases catch hidden bugs early.',
        explanation: 'Checking domain constraints and smallest inputs keeps derivations and algorithms bug-free.',
        flashcardFront: 'First check when solving a problem',
        flashcardBack: 'Verify constraints, input types/units, and simplest base/edge cases.',
        conceptTag: 'Problem Solving',
      },
      {
        id: 'gen_3',
        question: 'Which sign shows you truly understand a concept?',
        options: [
          'You can explain why each step works in plain words and apply it to a new case',
          'You only recognize the term when someone says it',
          'You rely on guesswork for edge cases',
          'You avoid testing alternative inputs',
        ],
        correctIndex: 0,
        hint: 'Feynman-style explanation.',
        explanation: 'Explaining why a mechanism works — and spotting where it fails — confirms deep mastery.',
        flashcardFront: 'Feynman check for mastery',
        flashcardBack: 'Explain why every step holds in plain words and test on fresh examples.',
        conceptTag: 'Active Learning',
      },
    ],
  };
}

export async function generateAdaptiveQuiz({
  client,
  userId,
  topicOrPrompt,
  conversationHistory = [],
}: {
  client: GoogleGenAI | null;
  userId: string;
  topicOrPrompt: string;
  conversationHistory?: Array<{ role: string; text: string }>;
}): Promise<{ introText: string; quiz: QuizDeckData }> {
  const topics = storage.getUserTopics(userId);
  const mistakes = storage.getUserMistakes(userId).filter((m) => !m.revised);
  const weakTopics = topics
    .filter((t) => t.level === 'needs_practice' || t.needsRevision)
    .map((t) => `${t.topic} (${t.correct}/${t.questionsAttempted} correct)`);

  const targetTopic = inferQuizTopic(topicOrPrompt, conversationHistory, topics);
  const adaptiveNote =
    weakTopics.length > 0
      ? `Adapted to strengthen: ${weakTopics.slice(0, 2).join(', ')}`
      : mistakes.length > 0
        ? `Includes reinforcement from ${mistakes[0].topic}`
        : `Tailored concept check for ${targetTopic}`;

  if (!client) {
    const deck = buildFallbackQuizDeck(targetTopic, adaptiveNote);
    return {
      introText: `Alright, let's test your intuition on ${deck.topic}! Try each card or flip into flashcard mode anytime.`,
      quiz: deck,
    };
  }

  const recentExcerpt = conversationHistory
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'Learner' : 'Modi'}: ${(m.text || '').slice(0, 450)}`)
    .join('\n');

  const prompt = `Create an adaptive interactive quiz and flashcard deck for a learner studying: "${targetTopic}".
${weakTopics.length > 0 ? `Known areas needing practice: ${weakTopics.join('; ')}` : ''}
${mistakes.length > 0 ? `Recent mistakes to reinforce cleanly: ${mistakes.slice(0, 3).map((m) => `${m.topic}: ${m.mistakeDescription}`).join(' | ')}` : ''}
${recentExcerpt ? `Recent conversation context:\n${recentExcerpt}` : ''}

Requirements:
- Generate 4 crisp, high-value multiple-choice questions that also double as flashcard front/back cards.
- Every question must have 4 plausible, distinct options (no "All of the above" laziness unless justified) and an accurate 0-based correctIndex (0..3).
- Keep hints concise and helpful without giving away the answer letter.
- Keep explanations warm, direct, and crystal clear in 1-2 sentences.
- Do not include markdown fences or extra text outside the JSON.`;

  try {
    const response = await client.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            topic: { type: Type.STRING },
            difficulty: { type: Type.STRING, enum: ['easy', 'medium', 'hard'] },
            adaptiveNote: { type: Type.STRING },
            cards: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  question: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING } },
                  correctIndex: { type: Type.INTEGER },
                  hint: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                  flashcardFront: { type: Type.STRING },
                  flashcardBack: { type: Type.STRING },
                  conceptTag: { type: Type.STRING },
                },
                required: [
                  'question',
                  'options',
                  'correctIndex',
                  'explanation',
                  'flashcardFront',
                  'flashcardBack',
                ],
              },
            },
          },
          required: ['topic', 'cards'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    const deck = normalizeQuizDeck(parsed, targetTopic, adaptiveNote);
    return {
      introText: `Let's do a quick check on ${deck.topic}! Pick an answer on each card or flip to Flashcards to review at your own pace.`,
      quiz: deck,
    };
  } catch {
    console.log('[AURA Quiz] Serving local adaptive quiz deck.');
    const deck = buildFallbackQuizDeck(targetTopic, adaptiveNote);
    return {
      introText: `Let's practice ${deck.topic} together! Try each question or flip through the flashcards.`,
      quiz: deck,
    };
  }
}

export function recordQuizOutcome({
  userId,
  topic,
  correct,
  conceptTag,
  question,
}: {
  userId: string;
  topic: string;
  correct: boolean;
  conceptTag?: string;
  question?: string;
}) {
  const safeUserId = String(userId || 'default').trim() || 'default';
  const safeTopic = String(topic || 'General').trim() || 'General';
  const topics = storage.getUserTopics(safeUserId);
  const existing = topics.find((t) => t.topic.toLowerCase() === safeTopic.toLowerCase());

  const attempted = (existing?.questionsAttempted || 0) + 1;
  const totalCorrect = (existing?.correct || 0) + (correct ? 1 : 0);
  const ratio = totalCorrect / attempted;

  let level: 'strong' | 'developing' | 'needs_practice' = 'developing';
  if (attempted >= 3) {
    if (ratio >= 0.8) level = 'strong';
    else if (ratio < 0.6) level = 'needs_practice';
  } else if (!correct) {
    level = 'needs_practice';
  }

  const commonMistakes = Array.isArray(existing?.commonMistakes) ? [...existing.commonMistakes] : [];
  if (!correct && conceptTag && !commonMistakes.includes(conceptTag)) {
    commonMistakes.unshift(conceptTag);
  }

  const updatedTopic = storage.updateUserTopic(safeUserId, safeTopic, {
    questionsAttempted: attempted,
    correct: totalCorrect,
    level,
    commonMistakes: commonMistakes.slice(0, 6),
    lastStudied: new Date().toISOString(),
    needsRevision: !correct,
  });

  if (!correct) {
    storage.addMistake({
      userId: safeUserId,
      subject: safeTopic,
      topic: conceptTag || safeTopic,
      mistakeDescription: question ? `Missed quiz question: ${question.slice(0, 140)}` : `Needs review on ${conceptTag || safeTopic}`,
      revised: false,
    });
  }

  return updatedTopic;
}
