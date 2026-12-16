export type AssistantState =
  | 'IDLE'
  | 'GREETING'
  | 'CONNECTING'
  | 'LISTENING'
  | 'PROCESSING'
  | 'SPEAKING'
  | 'INTERRUPTED'
  | 'ERROR';

export interface User {
  id: string;
  name: string;
  email: string;
  education?: string;
  interests?: string[];
  careerArea?: string;
  createdAt: string;
}

export type MemoryCategory =
  | 'FACT'
  | 'GOAL'
  | 'PREFERENCE'
  | 'OBSERVED_PATTERN'
  | 'SKILL'
  | 'MISTAKE'
  | 'INTEREST';

export interface MemoryItem {
  id: string;
  userId: string;
  category: MemoryCategory;
  title: string;
  content: string;
  confidence: number;
  source: string;
  date: string;
}

export interface TopicProgress {
  topic: string;
  category: string;
  level: 'strong' | 'developing' | 'needs_practice';
  questionsAttempted: number;
  correct: number;
  commonMistakes: string[];
  lastStudied: string;
  needsRevision: boolean;
}

export interface MistakeRecord {
  id: string;
  userId: string;
  subject: string;
  topic: string;
  mistakeDescription: string;
  date: string;
  revised: boolean;
}

export interface MathStep {
  stepNumber: number;
  title: string;
  explanation?: string;
  formula?: string;
}

export interface McqOptionItem {
  label: string;
  text: string;
  numericValue?: number;
  isMatch?: boolean;
}

export interface MathVerificationData {
  status: 'verified' | 'unverified' | 'inconsistent' | 'failed';
  calculationStatus: 'Verified' | 'Symbolic Check' | 'Unverified' | 'Discrepancy';
  verifiedValue?: string;
  expectedValue?: string;
  mcqOptions?: McqOptionItem[];
  matchedOption?: string;
  optionMatchStatus: 'Matched' | 'No matching option' | 'Not an MCQ' | 'Multiple Matches';
  discrepancyNote?: string;
  shortExplanation?: string;
  verificationMethod?: string;
  verificationSteps?: string[];
  auditLogs?: string[];
}

export type VisualizerMode =
  | 'array'
  | 'graph'
  | 'stack_queue'
  | 'matrix'
  | 'timeline'
  | 'canvas';

export interface VisualizerArrayPointer {
  index: number;
  label: string;
}

export interface VisualizerGraphNode {
  id: string;
  label: string;
  x?: number;
  y?: number;
  state?: 'default' | 'active' | 'visited' | 'frontier' | 'found' | 'path';
  badge?: string;
}

export interface VisualizerGraphEdge {
  from: string;
  to: string;
  weight?: string | number;
  directed?: boolean;
  state?: 'default' | 'active' | 'visited' | 'path';
}

export interface VisualizerContainer {
  name: string;
  kind: 'stack' | 'queue' | 'list';
  items: Array<{
    value: string | number;
    highlight?: 'active' | 'pushed' | 'popped' | 'sorted';
  }>;
}

export interface VisualizerTimelineLane {
  name: string;
  segments: Array<{
    label: string;
    start: number;
    end: number;
    state?: 'running' | 'waiting' | 'done';
  }>;
}

export interface VisualizerPlotData {
  xRange?: [number, number];
  yRange?: [number, number];
  xLabel?: string;
  yLabel?: string;
  curvePoints?: Array<{ x: number; y: number }>;
  markers?: Array<{ x: number; y: number; label?: string; color?: string }>;
  vectors?: Array<{ x1: number; y1: number; x2: number; y2: number; label?: string; color?: string }>;
  bodies?: Array<{ x: number; y: number; r?: number; label?: string; color?: string }>;
}

export interface VisualizerFrame {
  stepIndex?: number;
  title?: string;
  explanation: string;
  codeLine?: number;
  variables?: Record<string, string | number | boolean>;
  // Array / Sorting / Searching
  array?: Array<number | string>;
  activeIndices?: number[];
  swapIndices?: number[];
  sortedIndices?: number[];
  pointers?: VisualizerArrayPointer[];
  // Graph / Tree / Recursion
  nodes?: VisualizerGraphNode[];
  edges?: VisualizerGraphEdge[];
  frontierLabel?: string;
  frontier?: string[];
  // Stack / Queue / Linked List
  containers?: VisualizerContainer[];
  // Matrix / DP Table / Grid
  headers?: string[];
  rowLabels?: string[];
  grid?: Array<Array<string | number>>;
  activeCell?: [number, number];
  dependencyCells?: Array<[number, number]>;
  completedCells?: Array<[number, number]>;
  // Timeline / Gantt / OS Scheduling
  lanes?: VisualizerTimelineLane[];
  currentTime?: number;
  // Physics / Math 2D Plot
  plot?: VisualizerPlotData;
}

export interface VisualizerSpec {
  mode: VisualizerMode;
  algorithmId?: string;
  title: string;
  subtitle?: string;
  inputLabel?: string;
  defaultInput?: string;
  pseudocode?: string[];
  frames: VisualizerFrame[];
}

export interface QuizFlashcardItem {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  hint?: string;
  explanation: string;
  flashcardFront: string;
  flashcardBack: string;
  conceptTag?: string;
}

export interface QuizDeckData {
  topic: string;
  difficulty?: 'easy' | 'medium' | 'hard';
  adaptiveNote?: string;
  cards: QuizFlashcardItem[];
}

export interface SourceSummaryItem {
  title: string;
  url: string;
  domain: string;
  kind: 'youtube' | 'article' | 'web';
  authorOrChannel?: string;
  takeaways: string[];
  snippet?: string;
}

export interface ClarificationOption {
  label: string;
  query: string;
}

export interface ClarificationData {
  question: string;
  understoodAs?: string;
  originalQuery: string;
  confirmQuery?: string;
  options?: ClarificationOption[];
  missingInfoHint?: string;
  allowCustomInput?: boolean;
}

export interface WeatherForecastDay {
  date: string;
  dayLabel: string;
  weatherCode: number;
  condition: string;
  tempMaxC: number;
  tempMinC: number;
}

export interface WeatherWidgetData {
  locationName: string;
  region?: string;
  country?: string;
  timezone?: string;
  observedAt: string;
  tempC: number;
  feelsLikeC: number;
  humidity: number;
  windKmh: number;
  weatherCode: number;
  condition: string;
  daily: WeatherForecastDay[];
  sourceName: string;
  sourceUrl: string;
}

export interface CricketMatchItem {
  id: string;
  title: string;
  status: 'live' | 'result' | 'upcoming';
  statusText: string;
  teams: Array<{ name: string; score?: string }>;
  series?: string;
  link?: string;
}

export interface CricketWidgetData {
  title: string;
  updatedAt: string;
  focusQuery?: string;
  matches: CricketMatchItem[];
  sourceName: string;
  sourceUrl: string;
}

export interface MarketQuoteItem {
  symbol: string;
  displayName: string;
  exchange?: string;
  currency: string;
  price: number;
  change: number;
  changePercent: number;
  previousClose?: number;
  dayHigh?: number;
  dayLow?: number;
  marketState?: string;
  series: number[];
  labels?: string[];
  sourceUrl?: string;
}

export interface MarketWidgetData {
  title: string;
  updatedAt: string;
  quotes: MarketQuoteItem[];
  usdToInr?: number;
  sourceName: string;
  sourceUrl: string;
}

export type ExamQuestionFormat = 'mcq' | 'written' | 'algorithm' | 'pseudocode' | 'code';

export interface ExamCountsConfig {
  mcq: number;
  written: number;
  algorithm: number;
  pseudocode: number;
  code: number;
}

export interface ExamQuestionMetadata {
  examOrSource: string;
  year: string;
  scheme: string;
  marks: number;
  timesAppeared: string;
  provenanceType: 'verified_web' | 'estimated_high_yield';
  sourceTitle?: string;
  sourceUrl?: string;
}

export interface ExamQuestionItem {
  id: string;
  format: ExamQuestionFormat;
  question: string;
  conceptTag?: string;
  difficulty?: 'medium' | 'hard';
  metadata: ExamQuestionMetadata;
  options?: string[];
  correctIndex?: number;
  language?: string;
  constraints?: string;
  sampleInput?: string;
  sampleOutput?: string;
  starterCode?: string;
  markingPoints?: string[];
  modelAnswer: string;
  explanation?: string;
}

export interface ExamAttemptRecord {
  attemptId: string;
  attemptedAt: string;
  scoreAwarded: number;
  totalMarks: number;
  answeredCount: number;
  totalQuestions: number;
}

export interface SavedExamTest {
  id: string;
  userId: string;
  title: string;
  topic: string;
  examFocus: string;
  createdAt: string;
  updatedAt: string;
  counts: ExamCountsConfig;
  questions: ExamQuestionItem[];
  searchSources?: SourceSummaryItem[];
  attempts: ExamAttemptRecord[];
}

export interface ExamSetupConfig {
  topic: string;
  examFocus: string;
  counts: ExamCountsConfig;
  originalPrompt?: string;
}

export interface ExamValidationResult {
  scoreAwarded: number;
  maxMarks: number;
  verdict: 'correct' | 'partial' | 'needs_work';
  strengths: string[];
  missingPoints: string[];
  feedback: string;
  executionOutput?: string;
}

export interface VisualContentData {
  type: 'code' | 'link' | 'command' | 'table' | 'steps' | 'list' | 'image' | 'preview' | 'math' | 'diagram' | 'visualizer' | 'quiz' | 'sources' | 'clarification' | 'weather' | 'cricket' | 'market' | 'exam_setup' | 'exam_test';
  title?: string;
  code?: string;
  diagramCode?: string;
  visualizer?: VisualizerSpec;
  quiz?: QuizDeckData;
  sourcesSummary?: SourceSummaryItem[];
  clarification?: ClarificationData;
  weatherData?: WeatherWidgetData;
  cricketData?: CricketWidgetData;
  marketData?: MarketWidgetData;
  examSetup?: ExamSetupConfig;
  examTest?: SavedExamTest;
  editedFromTitle?: string;
  language?: string;
  url?: string;
  urlLabel?: string;
  command?: string;
  tableHeaders?: string[];
  tableRows?: string[][];
  items?: string[];
  summary?: string;
  imageUrl?: string;
  imageSourceKind?: 'generated' | 'real_web';
  sourcePageUrl?: string;
  sourceDomain?: string;
  prompt?: string;
  aspectRatio?: string;
  status?: 'generating' | 'completed' | 'failed';
  error?: string;
  executionOutput?: string;
  executionError?: string;
  executionTimeMs?: number;
  executionVerified?: boolean;
  isExecuting?: boolean;
  mathProblem?: string;
  mathSteps?: MathStep[];
  finalAnswer?: string;
  formula?: string;
  rawSolution?: string;
  verification?: MathVerificationData;
  automatonVerification?: {
    status: 'verified' | 'warning';
    checkedInputs: Array<{ input: string; result: string; steps: number }>;
    summary: string;
  };
  mcqOptions?: McqOptionItem[];
  matchedOption?: string;
  optionMatchStatus?: string;
  discrepancyNote?: string;
  shortExplanation?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  audioUrl?: string;
  timestamp: string;
  language?: string;
  interrupted?: boolean;
  toolCalls?: string[];
  visualUrl?: string;
  visualContent?: VisualContentData;
  attachment?: {
    name: string;
    mimeType: string;
    sizeLabel?: string;
  };
  citations?: { title: string; url: string }[];
  sourcesSummary?: SourceSummaryItem[];
  followUps?: string[];
  isStreaming?: boolean;
  isQuiz?: boolean;
}

export interface InterruptedSpeechContext {
  originalQuestion: string;
  fullText: string;
  spokenSoFar: string;
  remainingText: string;
}

export interface VoiceNote {
  id: string;
  userId: string;
  title: string;
  content: string;
  tags: string[];
  createdAt: string;
  visualContent?: VisualContentData;
  sourceSessionTitle?: string;
}

export interface StudyPlanItem {
  day: number;
  topic: string;
  tasks: string[];
  completed: boolean;
}

export interface StudyPlan {
  id: string;
  userId: string;
  title: string;
  durationDays: number;
  items: StudyPlanItem[];
  createdAt: string;
}

export interface ConversationSession {
  id: string;
  userId: string;
  title: string;
  messages: ChatMessage[];
  createdAt?: string;
  updatedAt: string;
}

export interface UserSettings {
  voiceSpeed: number;
  voicePitch: number;
  voiceName: string;
  handsFree: boolean;
  interruptibility: boolean;
  wakeWordEnabled: boolean;
  memoryEnabled: boolean;
  webSearchEnabled: boolean;
  languageMode: 'auto' | 'en' | 'te' | 'hi' | 'ta' | 'hinglish' | 'kn' | 'ml' | 'mr' | 'bn' | 'ur';
  language?: string;
  ttsEngine: 'gemini' | 'browser';
  theme: 'dark' | 'light' | 'system';
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
  voiceSpeed: 1.0,
  voicePitch: 1.0,
  voiceName: 'Charon',
  handsFree: true,
  interruptibility: true,
  wakeWordEnabled: true,
  memoryEnabled: true,
  webSearchEnabled: true,
  languageMode: 'auto',
  ttsEngine: 'gemini',
  theme: 'dark',
};
