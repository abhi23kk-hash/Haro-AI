import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  ChatMessage,
  ExamAttemptRecord,
  ExamQuestionItem,
  MemoryItem,
  MistakeRecord,
  SavedExamTest,
  StudyPlan,
  TopicProgress,
  User,
  VoiceNote,
} from '../src/types.ts';

const DATA_DIR = path.join(process.cwd(), 'server', 'data');
const IMAGES_DIR = path.join(DATA_DIR, 'images');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(IMAGES_DIR)) {
    fs.mkdirSync(IMAGES_DIR, { recursive: true });
  }
}

function readJsonFile<T>(filename: string, defaultValue: T): T {
  ensureDataDir();
  const filePath = path.join(DATA_DIR, filename);
  try {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(content);
    }
  } catch (err) {
    console.warn(`[Storage] Notice reading ${filename}:`, err);
  }
  return defaultValue;
}

function writeJsonFile<T>(filename: string, data: T): void {
  ensureDataDir();
  const filePath = path.join(DATA_DIR, filename);
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.warn(`[Storage] Notice writing ${filename}:`, err);
  }
}

// Initial Seed Data for Abhishek
const defaultUsers: User[] = [
  {
    id: 'user_abhishek',
    name: 'Abhishek',
    email: 'abhishek@aura.ai',
    education: 'Computer Science Engineering',
    interests: ['AI', 'Software Development', 'Algorithms'],
    careerArea: 'Software Development & AI Engineering',
    createdAt: new Date(Date.now() - 7 * 86400000).toISOString(),
  }
];

const defaultMemories: MemoryItem[] = [
  {
    id: 'mem_1',
    userId: 'user_abhishek',
    category: 'GOAL',
    title: 'Career Placement',
    content: 'Preparing for software engineering placements and campus interviews',
    confidence: 0.95,
    source: 'User stated during study planning',
    date: new Date(Date.now() - 5 * 86400000).toISOString(),
  },
  {
    id: 'mem_2',
    userId: 'user_abhishek',
    category: 'INTEREST',
    title: 'Core Interests',
    content: 'Deeply interested in Artificial Intelligence and Software Development',
    confidence: 0.9,
    source: 'User profile discussion',
    date: new Date(Date.now() - 4 * 86400000).toISOString(),
  },
  {
    id: 'mem_3',
    userId: 'user_abhishek',
    category: 'OBSERVED_PATTERN',
    title: 'Strong Foundation in Python & Arrays',
    content: 'Consistently demonstrates strong problem solving with Python syntax and Array manipulations',
    confidence: 0.92,
    source: 'Practice quizzes and code exercises',
    date: new Date(Date.now() - 2 * 86400000).toISOString(),
  },
  {
    id: 'mem_4',
    userId: 'user_abhishek',
    category: 'MISTAKE',
    title: 'Dynamic Programming Practice Need',
    content: 'Struggles with identifying state transitions and memoization table structure in DP',
    confidence: 0.88,
    source: 'Self-reported and recent quiz results',
    date: new Date(Date.now() - 1 * 86400000).toISOString(),
  },
  {
    id: 'mem_5',
    userId: 'user_abhishek',
    category: 'PREFERENCE',
    title: 'Learning Style',
    content: 'Prefers real-world analogies first before dense formal definitions',
    confidence: 0.85,
    source: 'Observed during binary search explanation',
    date: new Date(Date.now() - 2 * 86400000).toISOString(),
  }
];

const defaultTopics: Record<string, TopicProgress[]> = {
  user_abhishek: [
    {
      topic: 'Python Basics & OOP',
      category: 'Programming',
      level: 'strong',
      questionsAttempted: 25,
      correct: 23,
      commonMistakes: [],
      lastStudied: new Date(Date.now() - 3 * 86400000).toISOString(),
      needsRevision: false,
    },
    {
      topic: 'Arrays & Two Pointers',
      category: 'Data Structures',
      level: 'strong',
      questionsAttempted: 30,
      correct: 27,
      commonMistakes: ['Off-by-one boundary index'],
      lastStudied: new Date(Date.now() - 2 * 86400000).toISOString(),
      needsRevision: false,
    },
    {
      topic: 'Binary Trees & BST',
      category: 'Data Structures',
      level: 'developing',
      questionsAttempted: 15,
      correct: 10,
      commonMistakes: ['inorder vs preorder confusion', 'Null check on leaf nodes'],
      lastStudied: new Date(Date.now() - 1 * 86400000).toISOString(),
      needsRevision: true,
    },
    {
      topic: 'SQL & Database Queries',
      category: 'Databases',
      level: 'developing',
      questionsAttempted: 12,
      correct: 8,
      commonMistakes: ['LEFT JOIN vs INNER JOIN null handling'],
      lastStudied: new Date(Date.now() - 4 * 86400000).toISOString(),
      needsRevision: false,
    },
    {
      topic: 'Dynamic Programming',
      category: 'Algorithms',
      level: 'needs_practice',
      questionsAttempted: 14,
      correct: 4,
      commonMistakes: ['Difficulty identifying state transition', 'Overlapping subproblem memoization bounds'],
      lastStudied: new Date(Date.now() - 1 * 86400000).toISOString(),
      needsRevision: true,
    },
    {
      topic: 'Graph Algorithms & BFS',
      category: 'Algorithms',
      level: 'needs_practice',
      questionsAttempted: 9,
      correct: 3,
      commonMistakes: ['BFS complexity calculation mistake (O(V+E))', 'Forgetting visited set in cycle detection'],
      lastStudied: new Date(Date.now() - 2 * 86400000).toISOString(),
      needsRevision: true,
    }
  ]
};

const defaultMistakes: MistakeRecord[] = [
  {
    id: 'mst_1',
    userId: 'user_abhishek',
    subject: 'DSA',
    topic: 'Tree Traversal',
    mistakeDescription: 'Inorder vs Preorder confusion during recursive visits',
    date: new Date(Date.now() - 1 * 86400000).toISOString(),
    revised: false,
  },
  {
    id: 'mst_2',
    userId: 'user_abhishek',
    subject: 'DSA',
    topic: 'Graphs',
    mistakeDescription: 'BFS time complexity mistaken as O(V*E) instead of O(V + E)',
    date: new Date(Date.now() - 2 * 86400000).toISOString(),
    revised: false,
  },
  {
    id: 'mst_3',
    userId: 'user_abhishek',
    subject: 'DSA',
    topic: 'Dynamic Programming',
    mistakeDescription: 'Difficulty identifying DP state parameters for 0/1 Knapsack',
    date: new Date(Date.now() - 3 * 86400000).toISOString(),
    revised: false,
  }
];

const defaultNotes: VoiceNote[] = [
  {
    id: 'note_1',
    userId: 'user_abhishek',
    title: 'Revise Binary Trees',
    content: 'Review difference between pre-order, in-order, and post-order traversals before tomorrow.',
    tags: ['DSA', 'Trees', 'Urgent'],
    createdAt: new Date(Date.now() - 1 * 86400000).toISOString(),
  },
  {
    id: 'note_2',
    userId: 'user_abhishek',
    title: 'Placement Practice List',
    content: 'Finish 2 medium tree problems on LeetCode and dynamic programming memoization template.',
    tags: ['Placement', 'Plan'],
    createdAt: new Date(Date.now() - 2 * 86400000).toISOString(),
  }
];

const defaultConversations: Record<string, { id: string; title: string; updatedAt: string; messages: ChatMessage[] }[]> = {
  user_abhishek: [
    {
      id: 'conv_yesterday',
      title: 'DSA Revision — Binary Trees & Traversal',
      updatedAt: new Date(Date.now() - 1 * 86400000).toISOString(),
      messages: [
        {
          id: 'msg_1',
          role: 'assistant',
          text: 'Good afternoon, Abhishek. Ready for our DSA revision?',
          timestamp: new Date(Date.now() - 1 * 86400000).toISOString(),
        },
        {
          id: 'msg_2',
          role: 'user',
          text: 'Yes, let us focus on Binary Trees today.',
          timestamp: new Date(Date.now() - 1 * 86400000 + 30000).toISOString(),
        },
        {
          id: 'msg_3',
          role: 'assistant',
          text: 'Great. We reviewed root, children, and started traversal order. Let us continue soon.',
          timestamp: new Date(Date.now() - 1 * 86400000 + 60000).toISOString(),
        }
      ]
    }
  ]
};

export class StorageEngine {
  private users: User[];
  private memories: MemoryItem[];
  private topics: Record<string, TopicProgress[]>;
  private mistakes: MistakeRecord[];
  private notes: VoiceNote[];
  private conversations: Record<string, { id: string; title: string; updatedAt: string; messages: ChatMessage[] }[]>;
  private tests: Record<string, SavedExamTest[]>;

  constructor() {
    this.users = readJsonFile<User[]>('users.json', defaultUsers);
    this.memories = readJsonFile<MemoryItem[]>('memories.json', defaultMemories);
    this.topics = readJsonFile<Record<string, TopicProgress[]>>('topics.json', defaultTopics);
    this.mistakes = readJsonFile<MistakeRecord[]>('mistakes.json', defaultMistakes);
    this.notes = readJsonFile<VoiceNote[]>('notes.json', defaultNotes);
    this.conversations = readJsonFile<Record<string, { id: string; title: string; updatedAt: string; messages: ChatMessage[] }[]>>('conversations.json', defaultConversations);
    this.tests = readJsonFile<Record<string, SavedExamTest[]>>('tests.json', {});
    this.migrateInlineImagesToFiles();
  }

  private migrateInlineImagesToFiles() {
    let notesChanged = false;
    this.notes = this.notes.map((n) => {
      if (n.visualContent?.type === 'image' && n.visualContent.imageUrl?.startsWith('data:image/')) {
        const fileUrl = this.saveImageDataUrl(n.visualContent.imageUrl, 'note');
        if (fileUrl !== n.visualContent.imageUrl) {
          notesChanged = true;
          return {
            ...n,
            visualContent: { ...n.visualContent, imageUrl: fileUrl },
          };
        }
      }
      return n;
    });
    if (notesChanged) {
      writeJsonFile('notes.json', this.notes);
    }

    let convsChanged = false;
    for (const userId of Object.keys(this.conversations)) {
      this.conversations[userId] = (this.conversations[userId] || []).map((c) => {
        const nextMsgs = this.offloadMessageImages(c.messages || []);
        const changed = nextMsgs.some((m, i) => m !== c.messages[i]);
        if (changed) {
          convsChanged = true;
          return { ...c, messages: nextMsgs };
        }
        return c;
      });
    }
    if (convsChanged) {
      writeJsonFile('conversations.json', this.conversations);
    }
  }

  saveImageDataUrl(imageUrl: string, prefix = 'img'): string {
    if (typeof imageUrl !== 'string' || !imageUrl.startsWith('data:image/')) {
      return imageUrl;
    }
    const match = imageUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([\s\S]+)$/);
    if (!match) return imageUrl;

    const mime = match[1].toLowerCase();
    const base64Body = match[2].replace(/\s+/g, '');
    if (base64Body.length < 32) return imageUrl;

    let ext = 'png';
    if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg';
    else if (mime.includes('webp')) ext = 'webp';
    else if (mime.includes('gif')) ext = 'gif';

    try {
      ensureDataDir();
      const buffer = Buffer.from(base64Body, 'base64');
      if (buffer.length < 32) return imageUrl;
      const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
      const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'img';
      const fileName = `${safePrefix}_${hash}.${ext}`;
      const filePath = path.join(IMAGES_DIR, fileName);
      if (!fs.existsSync(filePath)) {
        fs.writeFileSync(filePath, buffer);
      }
      return `/api/images/${fileName}`;
    } catch (err) {
      console.warn('[Storage] Failed to write image file:', err);
      return imageUrl;
    }
  }

  getImageFilePath(fileName: string): string | null {
    if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp|gif)$/i.test(fileName)) {
      return null;
    }
    ensureDataDir();
    const resolved = path.join(IMAGES_DIR, fileName);
    if (!resolved.startsWith(IMAGES_DIR) || !fs.existsSync(resolved)) {
      return null;
    }
    return resolved;
  }

  offloadMessageImages(messages: ChatMessage[]): ChatMessage[] {
    if (!Array.isArray(messages)) return [];
    return messages.map((m) => {
      if (
        m?.visualContent?.type === 'image' &&
        typeof m.visualContent.imageUrl === 'string' &&
        m.visualContent.imageUrl.startsWith('data:image/')
      ) {
        const persistedUrl = this.saveImageDataUrl(m.visualContent.imageUrl, 'hist');
        if (persistedUrl !== m.visualContent.imageUrl) {
          return {
            ...m,
            visualContent: {
              ...m.visualContent,
              imageUrl: persistedUrl,
            },
          };
        }
      }
      return m;
    });
  }

  // Users
  getUserById(userId: string): User | undefined {
    return this.users.find(u => u.id === userId);
  }

  getUserByEmail(email: string): User | undefined {
    return this.users.find(u => u.email.toLowerCase() === email.toLowerCase());
  }

  createUser(user: User): User {
    this.users.push(user);
    writeJsonFile('users.json', this.users);

    // Initialize default profile for new user
    this.topics[user.id] = [
      {
        topic: 'Core Fundamentals',
        category: 'Basics',
        level: 'developing',
        questionsAttempted: 0,
        correct: 0,
        commonMistakes: [],
        lastStudied: new Date().toISOString(),
        needsRevision: false,
      }
    ];
    writeJsonFile('topics.json', this.topics);
    return user;
  }

  // Memories (RAG)
  getUserMemories(userId: string): MemoryItem[] {
    return this.memories.filter(m => m.userId === userId);
  }

  addMemory(memory: Omit<MemoryItem, 'id' | 'date'>): MemoryItem {
    const newMem: MemoryItem = {
      ...memory,
      id: 'mem_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
      date: new Date().toISOString(),
    };
    this.memories.push(newMem);
    writeJsonFile('memories.json', this.memories);
    return newMem;
  }

  updateMemory(id: string, userId: string, updates: Partial<MemoryItem>): MemoryItem | null {
    const idx = this.memories.findIndex(m => m.id === id && m.userId === userId);
    if (idx !== -1) {
      this.memories[idx] = { ...this.memories[idx], ...updates };
      writeJsonFile('memories.json', this.memories);
      return this.memories[idx];
    }
    return null;
  }

  deleteMemory(id: string, userId: string): boolean {
    const initialLen = this.memories.length;
    this.memories = this.memories.filter(m => !(m.id === id && m.userId === userId));
    if (this.memories.length !== initialLen) {
      writeJsonFile('memories.json', this.memories);
      return true;
    }
    return false;
  }

  clearUserMemories(userId: string): void {
    this.memories = this.memories.filter(m => m.userId !== userId);
    writeJsonFile('memories.json', this.memories);
  }

  // Learning & Topics
  getUserTopics(userId: string): TopicProgress[] {
    return this.topics[userId] || [];
  }

  updateUserTopic(userId: string, topicName: string, updates: Partial<TopicProgress>): TopicProgress {
    if (!this.topics[userId]) {
      this.topics[userId] = [];
    }
    let topic = this.topics[userId].find(t => t.topic.toLowerCase() === topicName.toLowerCase());
    if (topic) {
      Object.assign(topic, updates);
    } else {
      topic = {
        topic: topicName,
        category: updates.category || 'General',
        level: updates.level || 'developing',
        questionsAttempted: updates.questionsAttempted || 1,
        correct: updates.correct || 1,
        commonMistakes: updates.commonMistakes || [],
        lastStudied: new Date().toISOString(),
        needsRevision: updates.needsRevision ?? false,
      };
      this.topics[userId].push(topic);
    }
    writeJsonFile('topics.json', this.topics);
    return topic;
  }

  // Mistake Journal
  getUserMistakes(userId: string): MistakeRecord[] {
    return this.mistakes.filter(m => m.userId === userId);
  }

  addMistake(mistake: Omit<MistakeRecord, 'id' | 'date'>): MistakeRecord {
    const newRecord: MistakeRecord = {
      ...mistake,
      id: 'mst_' + Date.now(),
      date: new Date().toISOString(),
    };
    this.mistakes.push(newRecord);
    writeJsonFile('mistakes.json', this.mistakes);
    return newRecord;
  }

  markMistakeRevised(id: string, userId: string): void {
    const item = this.mistakes.find(m => m.id === id && m.userId === userId);
    if (item) {
      item.revised = true;
      writeJsonFile('mistakes.json', this.mistakes);
    }
  }

  // Voice Notes
  getUserNotes(userId: string): VoiceNote[] {
    return this.notes.filter(n => n.userId === userId);
  }

  addNote(note: Omit<VoiceNote, 'id' | 'createdAt'>): VoiceNote {
    let visualContent = note.visualContent;
    if (
      visualContent?.type === 'image' &&
      typeof visualContent.imageUrl === 'string' &&
      visualContent.imageUrl.startsWith('data:image/')
    ) {
      visualContent = {
        ...visualContent,
        imageUrl: this.saveImageDataUrl(visualContent.imageUrl, 'note'),
      };
    }
    const newNote: VoiceNote = {
      ...note,
      visualContent,
      id: 'note_' + Date.now(),
      createdAt: new Date().toISOString(),
    };
    this.notes.push(newNote);
    writeJsonFile('notes.json', this.notes);
    return newNote;
  }

  deleteNote(id: string, userId: string): boolean {
    const len = this.notes.length;
    this.notes = this.notes.filter(n => !(n.id === id && n.userId === userId));
    if (this.notes.length !== len) {
      writeJsonFile('notes.json', this.notes);
      return true;
    }
    return false;
  }

  // Conversations
  getUserConversations(userId: string) {
    return this.conversations[userId] || [];
  }

  saveConversation(userId: string, convId: string, title: string, messages: ChatMessage[]): ChatMessage[] {
    if (!this.conversations[userId]) {
      this.conversations[userId] = [];
    }
    const existingIdx = this.conversations[userId].findIndex(c => c.id === convId);
    const updatedAt = new Date().toISOString();
    let processedMessages = this.offloadMessageImages(messages);

    if (existingIdx !== -1) {
      const existing = this.conversations[userId][existingIdx];
      // Preserve previously saved imageUrl if a client cache stripped base64 data: URLs
      const existingImgById = new Map<string, string>();
      for (const em of existing.messages || []) {
        if (em?.id && em.visualContent?.type === 'image' && em.visualContent.imageUrl) {
          existingImgById.set(em.id, em.visualContent.imageUrl);
        }
      }
      if (existingImgById.size > 0) {
        processedMessages = processedMessages.map((pm) => {
          if (
            pm?.id &&
            pm.visualContent?.type === 'image' &&
            !pm.visualContent.imageUrl &&
            pm.visualContent.status !== 'failed' &&
            existingImgById.has(pm.id)
          ) {
            return {
              ...pm,
              visualContent: {
                ...pm.visualContent,
                imageUrl: existingImgById.get(pm.id),
                status: 'completed',
              },
            };
          }
          return pm;
        });
      }

      existing.title = title || existing.title;
      existing.messages = processedMessages;
      existing.updatedAt = updatedAt;
      // Move most recently updated conversation to top
      if (existingIdx > 0) {
        this.conversations[userId].splice(existingIdx, 1);
        this.conversations[userId].unshift(existing);
      }
    } else {
      this.conversations[userId].unshift({
        id: convId,
        title: title || 'Conversation',
        updatedAt,
        messages: processedMessages,
      });
    }
    if (this.conversations[userId].length > 50) {
      this.conversations[userId] = this.conversations[userId].slice(0, 50);
    }
    writeJsonFile('conversations.json', this.conversations);
    return processedMessages;
  }

  deleteConversation(userId: string, convId: string): boolean {
    if (!this.conversations[userId]) return false;
    const before = this.conversations[userId].length;
    this.conversations[userId] = this.conversations[userId].filter(c => c.id !== convId);
    if (this.conversations[userId].length !== before) {
      writeJsonFile('conversations.json', this.conversations);
      return true;
    }
    return false;
  }

  // Saved Exam & Interview Tests
  getUserTests(userId: string): SavedExamTest[] {
    return (this.tests[userId] || []).slice().sort(
      (a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0)
    );
  }

  getTestById(userId: string, testId: string): SavedExamTest | undefined {
    return (this.tests[userId] || []).find((t) => t.id === testId);
  }

  saveExamTest(test: SavedExamTest): SavedExamTest {
    const userId = test.userId || 'user_abhishek';
    if (!this.tests[userId]) {
      this.tests[userId] = [];
    }
    const existingIdx = this.tests[userId].findIndex((t) => t.id === test.id);
    if (existingIdx !== -1) {
      this.tests[userId][existingIdx] = { ...test, updatedAt: new Date().toISOString() };
    } else {
      this.tests[userId].unshift(test);
    }
    if (this.tests[userId].length > 40) {
      this.tests[userId] = this.tests[userId].slice(0, 40);
    }
    writeJsonFile('tests.json', this.tests);
    return test;
  }

  recordExamAttempt(userId: string, testId: string, attempt: ExamAttemptRecord): SavedExamTest | null {
    const list = this.tests[userId] || [];
    const target = list.find((t) => t.id === testId);
    if (!target) return null;
    target.attempts = [attempt, ...(target.attempts || [])].slice(0, 25);
    target.updatedAt = new Date().toISOString();
    writeJsonFile('tests.json', this.tests);
    return target;
  }

  appendQuestionsToTest(
    userId: string,
    testId: string,
    newQuestions: ExamQuestionItem[]
  ): SavedExamTest | null {
    const list = this.tests[userId] || [];
    const target = list.find((t) => t.id === testId);
    if (!target) return null;
    target.questions = [...target.questions, ...newQuestions];
    for (const q of newQuestions) {
      if (q.format === 'mcq') target.counts.mcq += 1;
      else if (q.format === 'written') target.counts.written += 1;
      else if (q.format === 'algorithm') target.counts.algorithm += 1;
      else if (q.format === 'pseudocode') target.counts.pseudocode += 1;
      else if (q.format === 'code') target.counts.code += 1;
    }
    target.updatedAt = new Date().toISOString();
    writeJsonFile('tests.json', this.tests);
    return target;
  }

  deleteExamTest(userId: string, testId: string): boolean {
    if (!this.tests[userId]) return false;
    const before = this.tests[userId].length;
    this.tests[userId] = this.tests[userId].filter((t) => t.id !== testId);
    if (this.tests[userId].length !== before) {
      writeJsonFile('tests.json', this.tests);
      return true;
    }
    return false;
  }
}

export const storage = new StorageEngine();
