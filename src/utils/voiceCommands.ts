// Direct voice command processor & client-side intelligence

export interface ParsedVoiceCommand {
  type: 'NAVIGATION' | 'NOTE' | 'TIMER' | 'FILTER' | 'MUTE' | 'CLEAR' | 'KNOWLEDGE' | 'CHAT';
  targetTab?: 'assistant' | 'learning' | 'memory' | 'notes' | 'history';
  noteContent?: string;
  timerDurationSeconds?: number;
  timerLabel?: string;
  filterAction?: 'enable' | 'disable' | 'toggle';
  speechResponse: string;
  displayCard?: {
    title: string;
    body: string;
    category?: string;
    chips?: string[];
  };
}

export interface EndCallIntentResult {
  isEndCall: boolean;
  reason: 'command' | 'farewell' | null;
}

const END_CALL_WAKE_PREFIX_REGEX =
  /^(?:hey\s+modi|modi|nodi|hey\s+nodi|hi\s+modi|ok\s+modi|okay\s+modi|hey\s+aura|aura|hey\s+haro|haro|hey\s+assistant|assistant|hey\s+google|ok\s+google|okay\s+google)\b[\s,.:;-]*/i;

const END_CALL_POLITE_PREFIX_REGEX =
  /^(?:ok|okay|alright|well|so|please|pls|kindly|hey|hi|thanks|thank\s+you(?:\s+so\s+much)?|got\s+it|that'?s\s+all|thats\s+all|done|friend|buddy|sir|ji)\b[\s,.:;-]*/i;

const END_CALL_POLITE_SUFFIX_REGEX =
  /[\s,.:;-]*(?:modi|nodi|haro|aura|friend|buddy|sir|ji|please|pls|now|right\s+now|for\s+now|today|thanks|thank\s+you)$/i;

const END_CALL_META_QUESTION_REGEX =
  /^(?:what\s+(?:is|are|was|were|does|do|did|means?)|how\s+(?:do\s+i|to|does|can\s+i|do\s+you)|why\s+(?:is|are|does|do|did)|when\s+(?:to|should|do)|where\s+(?:to|do)|(?:tell\s+me|can\s+you\s+tell\s+me)\s+(?:what|why|how|when|about)|(?:can\s+you\s+)?(?:explain|define)|definition\s+of|meaning\s+of|translate|spell|pronounce|write\s+(?:a|an|some|the)?\s*(?:essay|poem|code|program|script|story|paragraph)|give\s+me\s+(?:an?\s+)?example)\b/i;

const END_CALL_INTERROGATIVE_REGEX =
  /^(?:what|why|how|when|where|who|which|explain|does|did|do|is|are|was|were)\b/i;

const END_CALL_NEGATION_REGEX =
  /\b(?:don'?t|do\s+not|never|not\s+yet|wait\s+don'?t)\s+(?:end|stop|hang|turn\s+off|switch\s+off|close|cut|disconnect|drop|quit|exit)\b/i;

const EXPLICIT_END_CALL_REGEX =
  /\b(?:(?:end|stop|cut|disconnect|close|terminate|finish|quit|exit|drop|cancel)\s+(?:this\s+|the\s+|our\s+|my\s+|active\s+)?(?:call|voice\s*call|live\s*voice|live\s*call|live\s*session|voice\s*session|voice\s*chat|voice\s*mode|listening(?!\s+to\b)|mic|microphone)|hang\s*up(?:\s+(?:now|please|the\s+call|this\s+call))?|turn\s+off\s+(?:the\s+|my\s+)?(?:live\s+voice|voice\s+mode|voice\s+chat|voice|mic|microphone|call|listening)|switch\s+off\s+(?:the\s+|my\s+)?(?:live\s+voice|voice|mic|microphone|call)|mute\s+(?:the\s+|my\s+)?(?:mic|microphone)\s+and\s+(?:end|stop)|stop\s+listening(?!\s+to\b)(?:\s+(?:now|please))?|off\s+live\s+voice|i\s*(?:'m|\s+am)\s+done(?:\s+talking|\s+for\s+now)?(?:\s*,?\s*bye+)?$)\b/i;

const STRICT_FAREWELL_CORE_REGEX =
  /^(?:bye+|bye[\s-]+bye+|good[\s-]*bye+|see\s+you(?:\s+later|\s+soon|\s+tomorrow|\s+again)?|see\s+ya|cya|talk\s+(?:to\s+you\s+)?later|catch\s+you\s+later|ttyl|alvida|khuda\s+hafiz|allah\s+hafiz|tata(?:\s+bye+)?|ta[\s-]+ta|chalo\s+bye+|chal\s+bye+|good\s+night[\s,]+bye+|take\s+care[\s,]+(?:good\s*bye+|bye+)|(?:good\s*bye+|bye+)[\s,]+take\s+care|have\s+a\s+(?:good|nice|great)\s+(?:day|night|evening)[\s,]+(?:good\s*bye+|bye+))$/i;

const TRAILING_FAREWELL_CLAUSE_REGEX =
  /(?:^|[,.!;]\s*|\b(?:ok|okay|alright|thanks|thank\s+you(?:\s+so\s+much)?|got\s+it|that'?s\s+all|thats\s+all|nothing\s+else|enough\s+for\s+now|done\s+for\s+now|all\s+good|all\s+set|chalo)\s+(?:and\s+)?)(?:bye+|bye[\s-]+bye+|good[\s-]*bye+|see\s+you(?:\s+later|\s+soon)?|talk\s+(?:to\s+you\s+)?later|catch\s+you\s+later)\s*(?:for\s+now|now|today|friend|buddy|sir|ji|modi|nodi|haro|aura|please)?$/i;

/**
 * Safely detects whether a spoken or typed user utterance intends to end the active
 * voice call / turn off live voice, while ignoring false positives like "by",
 * "buy", "stand by", negations ("don't end the call"), or meta-questions ("what does hang up mean").
 */
export function detectEndCallIntent(input: string): EndCallIntentResult {
  const rawTrimmed = (input || '')
    .replace(/<noise>|\[noise\]|\[inaudible\]/gi, '')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

  if (!rawTrimmed || !/[\p{L}\p{N}]/u.test(rawTrimmed)) {
    return { isEndCall: false, reason: null };
  }

  const hasQuestionMark = /\?\s*$/.test(rawTrimmed);
  const cleaned = rawTrimmed.replace(/[.!?,;:~…]+$/g, '').trim().toLowerCase();
  if (!cleaned) {
    return { isEndCall: false, reason: null };
  }

  let withoutWake = cleaned;
  for (let i = 0; i < 3; i++) {
    const next = withoutWake.replace(END_CALL_WAKE_PREFIX_REGEX, '').trim();
    if (next === withoutWake) break;
    withoutWake = next;
  }

  if (!withoutWake) {
    return { isEndCall: false, reason: null };
  }

  if (
    END_CALL_NEGATION_REGEX.test(withoutWake) ||
    END_CALL_META_QUESTION_REGEX.test(withoutWake) ||
    (hasQuestionMark && END_CALL_INTERROGATIVE_REGEX.test(withoutWake))
  ) {
    return { isEndCall: false, reason: null };
  }

  if (EXPLICIT_END_CALL_REGEX.test(withoutWake)) {
    return { isEndCall: true, reason: 'command' };
  }

  let core = withoutWake;
  for (let i = 0; i < 4; i++) {
    const prev = core;
    core = core
      .replace(END_CALL_WAKE_PREFIX_REGEX, '')
      .replace(END_CALL_POLITE_PREFIX_REGEX, '')
      .replace(END_CALL_POLITE_SUFFIX_REGEX, '')
      .replace(/^[,.!?\s]+|[,.!?\s]+$/g, '')
      .trim();
    if (core === prev) break;
  }

  if (core && STRICT_FAREWELL_CORE_REGEX.test(core)) {
    return { isEndCall: true, reason: 'farewell' };
  }

  const wordCount = withoutWake.split(/\s+/).filter(Boolean).length;
  if (
    wordCount <= 12 &&
    !hasQuestionMark &&
    TRAILING_FAREWELL_CLAUSE_REGEX.test(withoutWake)
  ) {
    return { isEndCall: true, reason: 'farewell' };
  }

  return { isEndCall: false, reason: null };
}

export interface WakeWordIntentResult {
  matched: boolean;
  trailingQuery: string;
}

const INTERRUPT_CUE_CORE_REGEX =
  /^(?:ok|okay|ok\s+ok|okay\s+okay|alright|sorry|i(?:'m|\s+am)\s+sorry|so\s+sorry|excuse\s+me|pardon|pardon\s+me|wait|wait\s+a\s+(?:sec|second|min|minute|moment)|hold\s+on|hang\s+on|just\s+a\s+(?:sec|second|min|minute|moment)|one\s+(?:sec|second|min|minute|moment)|give\s+me\s+a\s+(?:sec|second|minute|moment)|pause|stop|stop\s+(?:speaking|talking|reading|it|please)|please\s+stop|quiet|shut\s+up|ruk|ruko|ruk\s+jao|ek\s+(?:second|sec|minute|min)|suno|listen|listen\s+to\s+me|acha|accha|haan\s+ok|umm?|uhh?)$/i;

/**
 * Safely detects brief standalone interruption/pause cues ("ok", "sorry", "wait",
 * "hold on", "excuse me", "stop", "ruko") when the user wants the assistant to stop
 * speaking and wait silently for their actual voice input.
 * Returns false if the utterance contains a real question or end-call intent.
 */
export function detectInterruptCue(input: string): boolean {
  const rawTrimmed = (input || '')
    .replace(/<noise>|\[noise\]|\[inaudible\]/gi, '')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

  if (!rawTrimmed || !/[\p{L}\p{N}]/u.test(rawTrimmed)) {
    return false;
  }

  if (detectEndCallIntent(rawTrimmed).isEndCall) {
    return false;
  }

  let cleaned = rawTrimmed.replace(/[.!?,;:~…]+$/g, '').trim().toLowerCase();
  for (let i = 0; i < 3; i++) {
    const prev = cleaned;
    cleaned = cleaned
      .replace(END_CALL_WAKE_PREFIX_REGEX, '')
      .replace(/[\s,.:;-]*(?:modi|nodi|haro|aura|sir|ji|please|pls)$/i, '')
      .replace(/^[,.!?\s]+|[,.!?\s]+$/g, '')
      .trim();
    if (cleaned === prev) break;
  }

  if (!cleaned) return false;
  return INTERRUPT_CUE_CORE_REGEX.test(cleaned);
}

const WAKE_GREETING_NAME_REGEX =
  /^(?:(?:hey|hi|hii+|hello|namaste|namaskaram|namaskar|ok|okay|yo|suno|sunno|listen|excuse\s+me|start|call)\s+)+(?:modi(?:\s*ji)?|modiji|mody(?:\s*ji)?|nodi(?:\s*ji)?|moody(?:\s*ji)?|modi\s+sir)(?:[\s,.:;!?]+(.*))?$/i;

const WAKE_HONORIFIC_DIRECT_REGEX =
  /^(?:modi\s*ji|modiji|nodi\s*ji|modi\s+sir|modi\s+please|hey\s+narendra\s+modi|hi\s+narendra\s+modi|namaste\s+narendra\s+modi)(?:[\s,.:;!?]+(.*))?$/i;

const WAKE_BARE_MODI_REGEX = /^(?:modi|modiji|nodi)[!.,?\s]*$/i;

/**
 * Safely detects spoken wake phrases like "Hey Modi", "Hi Modi ji", "Namaste Modi",
 * "Modi ji", etc., while ignoring third-person questions ("who is Modi", "ok bye Modi").
 */
export function detectWakeWordIntent(input: string): WakeWordIntentResult {
  const rawTrimmed = (input || '')
    .replace(/<noise>|\[noise\]|\[inaudible\]/gi, '')
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

  if (!rawTrimmed || !/[\p{L}\p{N}]/u.test(rawTrimmed)) {
    return { matched: false, trailingQuery: '' };
  }

  if (detectEndCallIntent(rawTrimmed).isEndCall) {
    return { matched: false, trailingQuery: '' };
  }

  // Never trigger on third-person questions about Modi
  if (
    /^(?:who\s+is|what\s+did|when\s+did|where\s+is|tell\s+me\s+about|explain\s+about|speech\s+by)\b/i.test(
      rawTrimmed
    )
  ) {
    return { matched: false, trailingQuery: '' };
  }

  const m1 = rawTrimmed.match(WAKE_GREETING_NAME_REGEX);
  if (m1) {
    const trailing = (m1[1] || '').trim();
    if (trailing && detectEndCallIntent(trailing).isEndCall) {
      return { matched: false, trailingQuery: '' };
    }
    return { matched: true, trailingQuery: trailing };
  }

  const m2 = rawTrimmed.match(WAKE_HONORIFIC_DIRECT_REGEX);
  if (m2) {
    const trailing = (m2[1] || '').trim();
    if (trailing && detectEndCallIntent(trailing).isEndCall) {
      return { matched: false, trailingQuery: '' };
    }
    return { matched: true, trailingQuery: trailing };
  }

  if (WAKE_BARE_MODI_REGEX.test(rawTrimmed)) {
    return { matched: true, trailingQuery: '' };
  }

  return { matched: false, trailingQuery: '' };
}

// Local technical knowledge repository for instant, zero-latency answers
const KNOWLEDGE_BASE: Record<string, { answer: string; displayTitle: string; chips: string[] }> = {
  'dfs': {
    displayTitle: 'Depth-First Search (DFS)',
    answer: 'DFS is a graph traversal algorithm that explores as deep as possible along each branch before backtracking. It uses a Stack or recursion, has a time complexity of O(V + E), and is great for cycle detection, topological sorting, and maze solving.',
    chips: ['DFS vs BFS', 'Topological Sort', 'Time Complexity of DFS'],
  },
  'bfs': {
    displayTitle: 'Breadth-First Search (BFS)',
    answer: 'BFS is a graph traversal algorithm that explores all neighbor nodes at the present depth level before moving deeper. It uses a Queue (FIFO), runs in O(V + E) time, and is the standard way to find the shortest path in unweighted graphs.',
    chips: ['BFS vs DFS', 'Shortest Path Algorithm', 'Queue implementation'],
  },
  'tree': {
    displayTitle: 'Tree Data Structures',
    answer: 'A tree is a non-linear, hierarchical data structure of nodes connected by edges, starting from a single Root node. Each child has exactly one parent. Common types include Binary Trees, Binary Search Trees, AVL Trees, and Tries.',
    chips: ['Binary Search Tree', 'Tree Traversals', 'AVL Tree'],
  },
  'quicksort': {
    displayTitle: 'QuickSort Algorithm',
    answer: 'QuickSort is a divide-and-conquer sorting algorithm. It selects a pivot, partitions elements into smaller and greater subsets, and recursively sorts them. Its average time complexity is O(N log N), while worst-case is O(N²).',
    chips: ['MergeSort vs QuickSort', 'Pivot Selection', 'Time Complexity'],
  },
  'mergesort': {
    displayTitle: 'MergeSort Algorithm',
    answer: 'MergeSort is a stable, divide-and-conquer sorting algorithm. It divides the array in half, sorts each half recursively, and merges them. It guarantees O(N log N) time complexity in all cases with O(N) auxiliary space.',
    chips: ['QuickSort vs MergeSort', 'Inversion Count', 'Stable Sorting'],
  },
  'system design': {
    displayTitle: 'System Design Fundamentals',
    answer: 'Key building blocks of scalable system design include: Load Balancers (like Nginx), Reverse Proxies, Caching (Redis/Memcached), Database Sharding & Replication, Message Queues (Kafka/RabbitMQ), and CDN delivery.',
    chips: ['Load Balancers', 'Database Sharding', 'Microservices vs Monolith'],
  },
  'dynamic programming': {
    displayTitle: 'Dynamic Programming (DP)',
    answer: 'Dynamic Programming optimizes recursive problems with Overlapping Subproblems and Optimal Substructure. We either use Top-Down with Memoization, or Bottom-Up Tabulation to avoid redundant calculations.',
    chips: ['0/1 Knapsack', 'Longest Common Subsequence', 'Fibonacci DP'],
  },
};

export function parseVoiceCommand(input: string): ParsedVoiceCommand | null {
  const clean = input.trim();
  const lower = clean.toLowerCase();

  // Strip leading wake phrases
  const normalized = lower
    .replace(/^(hey aura|aura|hey assistant|assistant|hey google|ok google|okay google)\s*,?\s*/i, '')
    .trim();

  // 1. Navigation Commands
  if (
    normalized.includes('open learning') ||
    normalized.includes('go to learning') ||
    normalized.includes('show learning') ||
    normalized.includes('learning dashboard')
  ) {
    return {
      type: 'NAVIGATION',
      targetTab: 'learning',
      speechResponse: 'Opening your Learning Dashboard.',
      displayCard: {
        title: 'Navigating to Learning Dashboard',
        body: 'Viewing your topic mastery, revision schedule, and mistake logs.',
        chips: ['Review Trees', 'Check System Design', 'DSA Practice'],
      },
    };
  }

  if (
    normalized.includes('open memory') ||
    normalized.includes('go to memory') ||
    normalized.includes('show memory') ||
    normalized.includes('what do you know about me') ||
    normalized.includes('my memory')
  ) {
    return {
      type: 'NAVIGATION',
      targetTab: 'memory',
      speechResponse: 'Opening your Memory and Profile insights.',
      displayCard: {
        title: 'User Memory & Profile',
        body: 'Showing stored career goals (CSE 3rd Year), learned patterns, and study preferences.',
        chips: ['Update Goals', 'Add Preference', 'View Skills'],
      },
    };
  }

  if (
    normalized.includes('open notes') ||
    normalized.includes('go to notes') ||
    normalized.includes('show notes') ||
    normalized.includes('my notes') ||
    normalized.includes('study plan')
  ) {
    return {
      type: 'NAVIGATION',
      targetTab: 'notes',
      speechResponse: 'Opening your Study Notes and preparation plans.',
      displayCard: {
        title: 'Study Notes & Plans',
        body: 'Accessing your quick audio memos, technical summaries, and study schedule.',
        chips: ['New Note', 'View 7-Day Plan', 'DSA Checkpoints'],
      },
    };
  }

  if (
    normalized.includes('open history') ||
    normalized.includes('go to history') ||
    normalized.includes('show history') ||
    normalized.includes('past conversations')
  ) {
    return {
      type: 'NAVIGATION',
      targetTab: 'history',
      speechResponse: 'Opening your conversation history.',
      displayCard: {
        title: 'Conversation History',
        body: 'Browsing past study sessions and recorded voice discussions.',
        chips: ['Latest Session', 'Filter by DSA', 'Export Session'],
      },
    };
  }

  if (
    normalized.includes('go to assistant') ||
    normalized.includes('go home') ||
    normalized.includes('open assistant') ||
    normalized.includes('back to assistant')
  ) {
    return {
      type: 'NAVIGATION',
      targetTab: 'assistant',
      speechResponse: 'Returning to assistant view.',
    };
  }

  // 2. Note Taking Command
  const noteMatch = normalized.match(/(?:take a note|add a note|create note|write down|remember that)\s+(.*)/i);
  if (noteMatch && noteMatch[1]) {
    const noteText = noteMatch[1].trim();
    return {
      type: 'NOTE',
      noteContent: noteText,
      speechResponse: `Got it. I saved that note to your study notebook.`,
      displayCard: {
        title: 'Note Saved to Notebook',
        body: `"${noteText}"`,
        category: 'Quick Note',
        chips: ['View All Notes', 'Add Tag', 'Practice Note'],
      },
    };
  }

  // 3. Timer Command
  const timerMatch = normalized.match(/(?:start|set|create)\s+(?:a\s+)?(\d+)\s*(minute|min|second|sec)s?\s*(?:timer|countdown)?/i);
  if (timerMatch) {
    const amount = parseInt(timerMatch[1], 10);
    const unit = timerMatch[2].toLowerCase();
    const seconds = unit.startsWith('min') ? amount * 60 : amount;
    return {
      type: 'TIMER',
      timerDurationSeconds: seconds,
      timerLabel: `${amount} ${unit} Timer`,
      speechResponse: `Starting a ${amount} ${unit} countdown timer for your study session.`,
      displayCard: {
        title: `${amount} ${unit.toUpperCase()} TIMER RUNNING`,
        body: 'Timer active. Stay focused on your technical problem.',
        chips: ['Pause', 'Reset', 'Cancel Timer'],
      },
    };
  }

  // 4. Noise Filter Toggle Command
  if (
    normalized.includes('turn on noise') ||
    normalized.includes('enable noise') ||
    normalized.includes('activate noise filter')
  ) {
    return {
      type: 'FILTER',
      filterAction: 'enable',
      speechResponse: 'Acoustic noise filter is now active.',
      displayCard: {
        title: 'Acoustic Noise Filter Enabled',
        body: 'Mains hum, room reflections, and ambient hiss are actively suppressed.',
      },
    };
  }

  if (
    normalized.includes('turn off noise') ||
    normalized.includes('disable noise filter')
  ) {
    return {
      type: 'FILTER',
      filterAction: 'disable',
      speechResponse: 'Acoustic noise filter disabled.',
    };
  }

  // 5. Clear conversation
  if (
    normalized.includes('clear chat') ||
    normalized.includes('clear conversation') ||
    normalized.includes('clear messages') ||
    normalized.includes('reset conversation')
  ) {
    return {
      type: 'CLEAR',
      speechResponse: 'Conversation cleared. What would you like to study next?',
    };
  }

  // 6. Direct Technical Knowledge Matching (instant client-side response)
  for (const [key, data] of Object.entries(KNOWLEDGE_BASE)) {
    if (normalized.includes(key)) {
      return {
        type: 'KNOWLEDGE',
        speechResponse: data.answer,
        displayCard: {
          title: data.displayTitle,
          body: data.answer,
          chips: data.chips,
        },
      };
    }
  }

  return null;
}
