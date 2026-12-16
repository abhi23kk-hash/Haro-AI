import type { ClarificationData, ClarificationOption } from '../types.ts';

export interface ClarificationDetectionResult {
  needsClarification: boolean;
  replyText: string;
  clarification?: ClarificationData;
}

export type PendingClarificationResolution =
  | { action: 'none' }
  | { action: 'confirm'; resolvedQuery: string }
  | { action: 'reject'; replyText: string; clarification: ClarificationData }
  | { action: 'refine'; resolvedQuery: string };

const AFFIRMATIVE_REPLY_REGEX =
  /^(?:yes|yeah|yep|yup|ya|ok|okay|sure|haan|han|ha|ji|haanji|bilkul|correct|right|exactly|proceed|do\s+it|yes\s+(?:please|do\s+it|that\s+one|correct|proceed)|that\s+one|same|go\s+ahead)[.!,\s]*$/i;

const NEGATIVE_REPLY_REGEX =
  /^(?:no|nope|nah|nahi|na|not\s+that|not\s+this|something\s+else|wrong|different\s+one|no\s+thanks)[.!,\s]*$/i;

function getLatestClarificationContext(
  recentMessages: Array<{ role?: string; text?: string; visualContent?: any }> = []
): ClarificationData | null {
  for (let i = recentMessages.length - 1; i >= 0; i--) {
    const m = recentMessages[i];
    if (!m) continue;
    if (m.role === 'assistant') {
      if (m.visualContent?.type === 'clarification' && m.visualContent.clarification) {
        return m.visualContent.clarification as ClarificationData;
      }
      return null;
    }
  }
  return null;
}

/**
 * Checks if the user's latest message is replying ("yes", "no", or refining info)
 * to an immediately preceding ClarificationCard prompt.
 */
export function resolvePendingClarificationReply(
  input: string,
  recentMessages: Array<{ role?: string; text?: string; visualContent?: any }> = []
): PendingClarificationResolution {
  const text = (input || '').trim();
  if (!text) return { action: 'none' };

  const pending = getLatestClarificationContext(recentMessages);
  if (!pending) return { action: 'none' };

  if (AFFIRMATIVE_REPLY_REGEX.test(text)) {
    const resolved = (pending.confirmQuery || pending.understoodAs || '').trim();
    if (resolved) {
      return { action: 'confirm', resolvedQuery: resolved };
    }
  }

  if (NEGATIVE_REPLY_REGEX.test(text)) {
    return {
      action: 'reject',
      replyText:
        pending.missingInfoHint ||
        'Got it! Please tell me exactly what you wanted to ask or see, and I will handle it right away.',
      clarification: {
        question: 'Tell me what exactly you wanted:',
        originalQuery: pending.originalQuery,
        options: pending.options,
        missingInfoHint:
          pending.missingInfoHint ||
          'Type the exact topic, place, name, equation, or link you need below.',
        allowCustomInput: true,
      },
    };
  }

  // If the user gave a short fragment like "aadhaar", "with C++", or "murudeshwar"
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= 5 && pending.originalQuery) {
    const origLower = pending.originalQuery.toLowerCase();
    const textLower = text.toLowerCase();

    if (
      /\b(card|update|portal|link|apply)\b/i.test(origLower) &&
      !/\b(update|portal|link|apply|where)\b/i.test(textLower)
    ) {
      return {
        action: 'refine',
        resolvedQuery: `Where can I update or access ${text} official portal link?`,
      };
    }

    if (/\b(difference|compare|vs)\b/i.test(origLower) && !/\b(vs|versus|and|compare|difference)\b/i.test(textLower)) {
      const existingTopic = origLower
        .replace(/^(?:please\s+)?(?:tell\s+me\s+)?(?:the\s+)?(?:difference|differences)\s+(?:between\s+)?/i, '')
        .replace(/^(?:please\s+)?compare\s+/i, '')
        .replace(/\b(?:and|vs|versus|with)\b/gi, '')
        .trim();
      if (existingTopic && existingTopic.length >= 2) {
        return {
          action: 'refine',
          resolvedQuery: `Difference between ${existingTopic} and ${text}`,
        };
      }
    }

    if (/\b(photo|photograph|picture|image|pic|statue|temple|college)\b/i.test(origLower)) {
      if (!/\b(photo|photograph|picture|image|pic)\b/i.test(textLower)) {
        return {
          action: 'refine',
          resolvedQuery: `${text} real photo`,
        };
      }
    }

    if (/\b(code|program|script)\b/i.test(origLower) && !/\b(code|program|script|write)\b/i.test(textLower)) {
      return {
        action: 'refine',
        resolvedQuery: `Write code for ${text}`,
      };
    }

    if (/\b(diagram|flowchart|turing|dfa|nfa)\b/i.test(origLower)) {
      return {
        action: 'refine',
        resolvedQuery: `${pending.originalQuery} for ${text}`,
      };
    }

    if (/\b(solve|calculate|equation|numerical|math)\b/i.test(origLower)) {
      return {
        action: 'refine',
        resolvedQuery: `Solve ${text}`,
      };
    }
  }

  return { action: 'none' };
}

function makeResult(
  replyText: string,
  clarification: ClarificationData
): ClarificationDetectionResult {
  return {
    needsClarification: true,
    replyText,
    clarification: {
      allowCustomInput: true,
      ...clarification,
    },
  };
}

/**
 * Detects queries with missing essential parameters, ambiguous landmarks lacking location,
 * or incomplete action verbs, and proposes a clear interpretation with Yes/No/Custom options.
 */
export function detectUnderspecifiedQuery(
  input: string,
  recentMessages: Array<{ role?: string; text?: string; visualContent?: any }> = []
): ClarificationDetectionResult {
  const raw = (input || '').trim();
  if (!raw) {
    return { needsClarification: false, replyText: '' };
  }

  const normalized = raw
    .replace(/^(?:hey\s+)?(?:modi|aura|assistant|jarvis)[,\s]*/i, '')
    .replace(/^(?:can\s+you|could\s+you|would\s+you|please)\s+/i, '')
    .trim();
  const lower = normalized.toLowerCase();

  // Never block greetings, thanks, conversational chat, or URLs
  if (
    /https?:\/\//i.test(raw) ||
    /^(?:hi|hello|hey|namaste|namaskaram|good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you|thanks|thank\s+you|bye|ok|okay|cool|great|nice|please\s+continue.*)$/i.test(
      lower
    )
  ) {
    return { needsClarification: false, replyText: '' };
  }

  // Never block universal exam/test requests — examEngine decides whether to ask for counts or generate immediately
  if (
    /\b(test|exam|mock\s+test|vtu|gate|kcet|jee|neet|upsc|mcqs?|answer\s+the\s+following|pseudocode)\b/i.test(lower) &&
    /\b(prepare|create|make|generate|build|give|take|start|practice|show|my\s+saved|saved|retry|topic|on|for|test)\b/i.test(lower)
  ) {
    return { needsClarification: false, replyText: '' };
  }

  const hasRecentArtifact = recentMessages.some(
    (m) => m.role === 'assistant' && Boolean(m.visualContent)
  );

  // 1. Underspecified document / official card portal update request (missing which card/service)
  const asksUpdateOrPortal =
    /\b(update|renew|apply|download|correct|change|link|portal|website)\b/i.test(lower);
  const mentionsGenericCard =
    /\b(my\s+card|the\s+card|a\s+card|govt\s+card|government\s+card|id\s+card|document|documents|my\s+details|my\s+address|phone\s+number)\b/i.test(
      lower
    ) || /^(?:where\s+(?:can|do|should)\s+i\s+(?:update|apply|renew|change)|how\s+to\s+(?:update|apply)|update\s+(?:link|portal)|official\s+(?:link|portal|website))[?!.\s]*$/i.test(lower);
  const hasSpecificService =
    /\b(aadhaar|aadhar|uidai|pan|ration|nfsa|passport|voter|epic|driving\s+licen[cs]e|dl|rc|parivahan|digilocker|income\s+tax|epfo|pf|uan|bank|atm|debit|credit|sim|scholarship|exam|neet|jee|upsc|rail|irctc)\b/i.test(
      lower
    );

  if (asksUpdateOrPortal && mentionsGenericCard && !hasSpecificService) {
    return makeResult(
      "I'd be happy to pull up the official portal link for you! It looks like you didn't mention which card or service you want to update — did you mean Aadhaar Card, or something else?",
      {
        question: 'Which card or service do you want to update?',
        understoodAs: 'Official Aadhaar Card update portal link (myAadhaar / UIDAI)',
        originalQuery: raw,
        confirmQuery: 'Aadhaar card update official portal link',
        missingInfoHint: 'Choose one below or type the exact document/service name.',
        options: [
          { label: 'Aadhaar Card', query: 'Where can I update my Aadhaar card online official link?' },
          { label: 'PAN Card', query: 'Where can I update my PAN card online official portal link?' },
          { label: 'Ration Card', query: 'Where can I update my Ration card online official portal link?' },
          { label: 'Voter ID', query: 'Where can I update my Voter ID card online official portal link?' },
        ],
      }
    );
  }

  // 2. Incomplete comparison / difference ("difference between", "compare python", "python vs")
  const bareCompareMatch = lower.match(
    /^(?:tell\s+me\s+(?:the\s+)?|what\s+is\s+(?:the\s+)?|give\s+me\s+(?:the\s+)?)?(?:difference|differences|comparison)\s*(?:between)?[?!.\s]*$/i
  );
  if (bareCompareMatch) {
    return makeResult(
      'I can build a clear side-by-side comparison table for you! Which two topics or technologies would you like me to compare?',
      {
        question: 'What two topics would you like to compare?',
        originalQuery: raw,
        missingInfoHint: 'For example: "Python vs Java" or "RAM vs ROM".',
        options: [
          { label: 'Python vs Java', query: 'Compare Python and Java' },
          { label: 'TCP vs UDP', query: 'Difference between TCP and UDP' },
          { label: 'Process vs Thread', query: 'Difference between Process and Thread' },
        ],
      }
    );
  }

  const oneSidedCompareMatch = normalized.match(
    /^(?:(?:tell\s+me\s+(?:the\s+)?|what\s+is\s+(?:the\s+)?)?(?:difference|differences)\s+between|compare)\s+([a-z0-9+#._-]{2,24})\s*(?:and|vs|versus|with)?[?!.\s]*$/i
  );
  if (
    oneSidedCompareMatch &&
    oneSidedCompareMatch[1] &&
    !/\b(them|these|those|both|it|that)\b/i.test(oneSidedCompareMatch[1])
  ) {
    const topic = oneSidedCompareMatch[1].trim();
    const isPython = /^python$/i.test(topic);
    const isJava = /^java$/i.test(topic);
    const defaultPair = isPython
      ? 'Python and Java'
      : isJava
        ? 'Java and Python'
        : `${topic} and its main alternative`;
    const altOptions: ClarificationOption[] = isPython
      ? [
          { label: 'Python vs C++', query: 'Difference between Python and C++' },
          { label: 'Python vs JavaScript', query: 'Difference between Python and JavaScript' },
        ]
      : isJava
        ? [
            { label: 'Java vs C++', query: 'Difference between Java and C++' },
            { label: 'Java vs Kotlin', query: 'Difference between Java and Kotlin' },
          ]
        : [];

    return makeResult(
      `You mentioned comparing ${topic}, without the second topic. Did you want me to compare ${defaultPair}, or compare ${topic} with something else?`,
      {
        question: `What should I compare ${topic} with?`,
        understoodAs: `Comparison table: ${defaultPair}`,
        originalQuery: raw,
        confirmQuery: `Difference between ${defaultPair}`,
        missingInfoHint: `Type the second item to compare with ${topic}.`,
        options: altOptions,
      }
    );
  }

  // 3. Bare action requests missing target/problem ("generate an image", "write code", "solve equation", "create diagram")
  if (/^(?:generate|create|make|draw|paint)\s+(?:me\s+)?(?:an?|a|the)?\s*(?:image|picture|photo|illustration|artwork|drawing|logo|poster)[?!.\s]*$/i.test(lower)) {
    return makeResult(
      "Sure, I can create an image or fetch a real photo! Tell me what subject or scene you'd like to see.",
      {
        question: 'What image would you like me to create or find?',
        originalQuery: raw,
        missingInfoHint: 'Describe an artwork scene or name a real landmark/place.',
        options: [
          { label: 'Dodda Ganapathi Photo', query: 'dodda ganapathi image from basavanagudi' },
          { label: 'Sunset Mountain Painting', query: 'generate an image of a golden sunset over misty mountains' },
          { label: 'Futuristic City', query: 'generate an image of a futuristic green eco city' },
        ],
      }
    );
  }

  if (/^(?:write|give\s+me|show\s+me|make|create)\s+(?:some\s+|a\s+|an\s+)?(?:code|program|script|function|algorithm|diagram|state\s+diagram|flowchart|turing\s+machine)[?!.\s]*$/i.test(lower)) {
    const isDiagram = /\b(diagram|flowchart|turing)\b/i.test(lower);
    return makeResult(
      isDiagram
        ? 'I can draw that interactive diagram right away! Which machine, system, or process should the diagram show?'
        : 'I can write and test runnable code for you! What should the program do, and which language do you prefer?',
      {
        question: isDiagram
          ? 'Which diagram or machine would you like?'
          : 'What program and language would you like?',
        originalQuery: raw,
        missingInfoHint: isDiagram
          ? 'For example: "DFA for strings ending in ab" or "Login flowchart".'
          : 'For example: "Python calculator" or "Binary search in C++".',
        options: isDiagram
          ? [
              { label: 'Turing Machine (0^n 1^n)', query: 'Draw Turing machine state diagram for 0^n 1^n' },
              { label: 'Merge Sort Visualizer', query: 'Visualize merge sort step by step' },
            ]
          : [
              { label: 'Python Calculator', query: 'Write Python calculator code' },
              { label: 'Binary Search (C++)', query: 'Write binary search program in C++' },
            ],
      }
    );
  }

  if (
    /^(?:solve|calculate|compute|evaluate|find\s+(?:the\s+)?(?:answer|value|roots?|solution))\s*(?:this|it|a|an|the)?\s*(?:equation|quadratic\s+equation|numerical|math|problem|integral|derivative|sum)?[?!.\s]*$/i.test(
      lower
    ) &&
    !/\d/.test(lower)
  ) {
    return makeResult(
      "I'm ready to solve it step by step! Please share the exact equation or numbers you want me to calculate.",
      {
        question: 'Which equation or numerical problem should I solve?',
        originalQuery: raw,
        missingInfoHint: 'Enter the exact equation or math expression (e.g., 2x + 5 = 15).',
        options: [
          { label: 'Solve 2x + 5 = 15', query: 'Solve 2x + 5 = 15' },
          { label: 'Solve x^2 - 5x + 6 = 0', query: 'Solve quadratic equation x^2 - 5x + 6 = 0' },
        ],
      }
    );
  }

  // 4. Ambiguous real-world landmark/deity photo without location
  const hasSpecificPlaceOrMonument =
    /\b(coimbatore|coiambatore|basavanagudi|basvangudi|dodda|doda|dodaganapathi|doddaganapathi|adiyogi|murudeshwar|nathdwara|haridwar|tirupati|tirupathi|siddhivinayak|dagadusheth|kanipakam|kedarnath|somnath|kashi|varanasi|madurai|meenakshi|brihadeeswarar|konark|puri|amritsar|golden\s+temple|taj\s+mahal|mysore|mysuru|bangalore|banglore|bengaluru|vidhana\s+soudha|lalbagh|cubbon|chamundi|cmrit|iit|nit|bits|isro|nasa|eiffel|liberty|charminar|india\s+gate|red\s+fort|qutub|lotus\s+temple|akshardham)\b/i.test(
      lower
    );
  const asksPhotoOrImageWord =
    /\b(photo|photos|photograph|photographs|picture|pictures|image|images|pic|pics)\b/i.test(lower);

  if (asksPhotoOrImageWord && !hasSpecificPlaceOrMonument && raw.split(/\s+/).length <= 6) {
    if (/\b(shiv|shiva|mahadev)\s*(?:statue|bust|idol|temple)?\b/i.test(lower) && /\b(statue|bust|idol)\b/i.test(lower)) {
      return makeResult(
        'There are several famous Shiva statues! Did you mean a real photo of the Adiyogi Shiva Statue in Coimbatore, or a different one?',
        {
          question: 'Which Shiva statue photo did you want?',
          understoodAs: 'Real photo of Adiyogi Shiva Statue, Coimbatore',
          originalQuery: raw,
          confirmQuery: 'coimbatore shiv statue photo',
          missingInfoHint: 'Pick one below or enter the city/place name.',
          options: [
            { label: 'Murudeshwar Shiva Statue', query: 'Murudeshwar Shiva Statue real photo' },
            { label: 'Statue of Belief, Nathdwara', query: 'Statue of Belief Nathdwara real photo' },
          ],
        }
      );
    }

    if (/\b(ganapathi|ganapati|ganesha|ganesh|vinayaka)\b/i.test(lower) && !/\b(cartoon|anime|drawing|painting|sketch)\b/i.test(lower)) {
      return makeResult(
        'Did you mean a real photo of Shree Dodda Ganapathi Temple in Basavanagudi, Bengaluru, or a different Ganapathi temple?',
        {
          question: 'Which Ganapathi temple or idol photo did you want?',
          understoodAs: 'Real photo of Dodda Ganapathi Temple, Basavanagudi (Bengaluru)',
          originalQuery: raw,
          confirmQuery: 'dodda ganapathi temple basavanagudi photo',
          missingInfoHint: 'Choose Yes, pick another temple, or type the exact place name.',
          options: [
            { label: 'Siddhivinayak, Mumbai', query: 'Siddhivinayak Temple Mumbai real photo' },
            { label: 'Dagadusheth, Pune', query: 'Dagadusheth Halwai Ganpati Temple Pune real photo' },
          ],
        }
      );
    }

    if (/^(?:show\s+me\s+|get\s+me\s+|find\s+)?(?:a\s+|the\s+)?(?:temple|statue|college|palace|fort|monument)\s+(?:photo|picture|image|pic)[?!.\s]*$/i.test(lower)) {
      return makeResult(
        'Please tell me the name and city/location of the place you want a photo of so I can fetch the exact real image!',
        {
          question: 'Which specific place or landmark photo should I fetch?',
          originalQuery: raw,
          missingInfoHint: 'Include the landmark name and city (e.g., "Dodda Ganapathi Basavanagudi").',
          options: [
            { label: 'Dodda Ganapathi, Basavanagudi', query: 'dodda ganapathi image from basavanagudi' },
            { label: 'Coimbatore Shiva Statue', query: 'coimbatore shiv statue' },
            { label: 'Mysore Palace', query: 'Mysore Palace real photo' },
          ],
        }
      );
    }
  }

  // 5. Bare ambiguous single-word nouns when there is no prior artifact to refer to
  if (
    !hasRecentArtifact &&
    /^(?:photo|image|picture|pic|link|url|portal|website|code|diagram|table|math|quiz|open\s+it|do\s+it|show\s+it|fix\s+it|that|this)[?!.\s]*$/i.test(
      lower
    )
  ) {
    return makeResult(
      "Could you share a bit more detail about what you need? Let me know what topic, photo, link, or problem you'd like help with.",
      {
        question: 'What exact thing would you like me to help with?',
        originalQuery: raw,
        missingInfoHint: 'Type what you want (e.g., a landmark photo, portal link, comparison, code, or math problem).',
      }
    );
  }

  return { needsClarification: false, replyText: '' };
}
