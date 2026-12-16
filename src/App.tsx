import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Volume2,
  Square,
  Loader2,
} from 'lucide-react';
import { Header } from './components/common/Header';
import { TalkingAvatar } from './components/TalkingAvatar';
import { ConversationHUD } from './components/assistant/ConversationHUD';
import { ExamStudioPage, type ExamStudioLaunchPayload } from './components/assistant/ExamStudioPage';
import { PrintStudyNotesView, type PrintExportPayload } from './components/assistant/PrintStudyNotesView';
import { SessionHistorySidebar } from './components/history/SessionHistorySidebar';
import { SettingsModal } from './components/settings/SettingsModal';
import { FeaturesReportModal } from './components/settings/FeaturesReportModal';
import { DocumentVisionModal } from './components/assistant/DocumentVisionModal';
import { useVoiceEngine, type SpeechInterruptedInfo } from './hooks/useVoiceEngine';
import { useWakeWordListener } from './hooks/useWakeWordListener';
import { getSpokenVoiceOverview } from './utils/speechSanitizer';
import { extractVisualContentFromText } from './utils/visualContentParser';
import { normalizeVisualizerSpec } from './utils/universalVisualizerEngine';
import { detectEndCallIntent, detectInterruptCue } from './utils/voiceCommands';
import {
  detectImageGenerationIntent,
  detectImageEditIntent,
  detectRealPhotoIntent,
  resolveRealPhotoFollowUpQuery,
} from './utils/imageIntent';
import {
  detectUnderspecifiedQuery,
  resolvePendingClarificationReply,
} from './utils/clarificationIntent';
import {
  startCameraVisionStream,
  startScreenVisionStream,
  stopVisionStream,
  captureVideoFrameBase64,
  type ActiveVisionSession,
  type VisionShareKind,
} from './utils/liveVisionCapture';
import type { PreparedAttachment } from './utils/fileAttachmentHelper';
import {
  deriveSessionTitle,
  downloadMarkdownFile,
  notesToMarkdown,
  sessionToMarkdown,
} from './utils/studyNotesExport';
import { AVATAR_PRESETS, DELIVERY_STYLES } from './data/avatarPresets';
import type {
  AssistantState as AvatarStageState,
  AvatarConfig,
  AvatarReaction,
  VoiceName,
} from './types/avatar';
import {
  ChatMessage,
  ConversationSession,
  UserSettings,
  DEFAULT_USER_SETTINGS,
  AssistantState,
  VisualContentData,
  InterruptedSpeechContext,
  VoiceNote,
  SavedExamTest,
  ExamSetupConfig,
} from './types';

const STORAGE_KEYS = {
  SESSIONS: 'aura_sessions_v1',
  ACTIVE_SESSION_ID: 'aura_active_session_id_v1',
  NOTES: 'aura_notes_v1',
  SETTINGS: 'aura_user_settings_v1',
} as const;

const OPENING_HINDI_TAGLINE = 'मेरे प्यारे भारतवासियों! आज मैं आपसे कुछ कहना चाहता हूँ…';
const OPENING_HINDI_FOLLOWUP =
  'तो बताइए, आज आप क्या जानना चाहते हैं? मैं आपकी मदद कैसे कर सकता हूँ?';

function getFullOpeningHindiGreeting(): string {
  return `नमस्कार! ${OPENING_HINDI_TAGLINE}`;
}

function getFullOpeningHindiChatGreeting(): string {
  return `${getFullOpeningHindiGreeting()}\n${OPENING_HINDI_FOLLOWUP}`;
}

function getFullOpeningHindiSpokenGreeting(): string {
  return `${getFullOpeningHindiGreeting()} ${OPENING_HINDI_FOLLOWUP}`;
}

function sanitizeMessagesForPersistence(
  msgs: ChatMessage[],
  stripDataImages = false
): ChatMessage[] {
  return msgs.map((m) => {
    const cleanMsg: ChatMessage = {
      ...m,
      isStreaming: false,
    };
    if (
      stripDataImages &&
      cleanMsg.visualContent?.type === 'image' &&
      cleanMsg.visualContent.imageUrl?.startsWith('data:')
    ) {
      cleanMsg.visualContent = {
        ...cleanMsg.visualContent,
        imageUrl: undefined,
      };
    }
    return cleanMsg;
  });
}

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safePersistSessions(sessions: ConversationSession[], activeSessionId: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION_ID, activeSessionId);
  } catch {
    // Ignore storage quota errors on small id key
  }
  const cleanSessions = sessions.slice(0, 50).map((s) => ({
    ...s,
    messages: sanitizeMessagesForPersistence(s.messages || [], false),
  }));
  try {
    window.localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(cleanSessions));
  } catch {
    // Fallback: strip base64 data:image URLs if localStorage quota (~5MB) is exceeded
    try {
      const compactSessions = cleanSessions.slice(0, 25).map((s) => ({
        ...s,
        messages: sanitizeMessagesForPersistence(s.messages || [], true),
      }));
      window.localStorage.setItem(STORAGE_KEYS.SESSIONS, JSON.stringify(compactSessions));
    } catch {
      // Ignore unrecoverable storage quota errors; backend /api/history still persists full data
    }
  }
}

function safePersistNotes(notes: VoiceNote[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(notes.slice(0, 100)));
  } catch {
    try {
      const compact = notes.slice(0, 50).map((n) => ({
        ...n,
        visualContent:
          n.visualContent?.type === 'image' && n.visualContent.imageUrl?.startsWith('data:')
            ? { ...n.visualContent, imageUrl: undefined }
            : n.visualContent,
      }));
      window.localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(compact));
    } catch {
      // Ignore quota fallback error
    }
  }
}

function normalizeRestoredMessages(msgs: ChatMessage[]): ChatMessage[] {
  return sanitizeMessagesForPersistence(msgs).map((m) => {
    if (
      m.visualContent?.type === 'image' &&
      m.visualContent.status === 'generating' &&
      !m.visualContent.imageUrl
    ) {
      return {
        ...m,
        visualContent: {
          ...m.visualContent,
          status: 'failed',
          error: 'Image generation was interrupted before completing.',
        },
      };
    }
    return m;
  });
}

function mergeMessageLists(a: ChatMessage[], b: ChatMessage[]): ChatMessage[] {
  const countImages = (list: ChatMessage[]) =>
    list.filter((m) => m.visualContent?.type === 'image' && Boolean(m.visualContent.imageUrl)).length;

  const primary =
    a.length > b.length
      ? a
      : b.length > a.length
        ? b
        : countImages(a) >= countImages(b)
          ? a
          : b;
  const secondary = primary === a ? b : a;

  const secondaryById = new Map<string, ChatMessage>();
  for (const m of secondary) {
    if (m?.id) secondaryById.set(m.id, m);
  }

  return primary.map((m) => {
    if (
      m?.id &&
      m.visualContent?.type === 'image' &&
      !m.visualContent.imageUrl &&
      m.visualContent.status !== 'failed'
    ) {
      const other = secondaryById.get(m.id);
      if (other?.visualContent?.type === 'image' && other.visualContent.imageUrl) {
        return {
          ...m,
          visualContent: {
            ...m.visualContent,
            imageUrl: other.visualContent.imageUrl,
            status: 'completed',
          },
        };
      }
    }
    return m;
  });
}

function mergeSessionsById(
  localSessions: ConversationSession[],
  remoteSessions: ConversationSession[]
): ConversationSession[] {
  const byId = new Map<string, ConversationSession>();
  for (const s of [...remoteSessions, ...localSessions]) {
    if (!s || !s.id) continue;
    const sanitized: ConversationSession = {
      ...s,
      userId: s.userId || 'default',
      messages: sanitizeMessagesForPersistence(Array.isArray(s.messages) ? s.messages : []),
      updatedAt: s.updatedAt || s.createdAt || new Date().toISOString(),
    };
    const existing = byId.get(s.id);
    if (!existing) {
      byId.set(s.id, sanitized);
    } else {
      const existingTs = new Date(existing.updatedAt).getTime() || 0;
      const candidateTs = new Date(sanitized.updatedAt).getTime() || 0;
      const newer = candidateTs >= existingTs ? sanitized : existing;
      byId.set(s.id, {
        ...newer,
        messages: mergeMessageLists(existing.messages, sanitized.messages),
      });
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, 50);
}

function mapToAvatarStageState(state: AssistantState): AvatarStageState {
  switch (state) {
    case 'LISTENING':
      return 'listening';
    case 'CONNECTING':
    case 'PROCESSING':
      return 'thinking';
    case 'SPEAKING':
    case 'GREETING':
      return 'speaking';
    case 'ERROR':
      return 'error';
    default:
      return 'idle';
  }
}

export default function App() {
  // Always display ONLY Modi on the frontend
  const [avatarConfig, setAvatarConfig] = useState<AvatarConfig>(() => {
    const saved = safeReadJson<Partial<UserSettings> | null>(STORAGE_KEYS.SETTINGS, null);
    const base = AVATAR_PRESETS[0];
    return saved?.voiceName ? { ...base, voiceName: saved.voiceName as VoiceName } : base;
  });
  const [settings, setSettings] = useState<UserSettings>(() => {
    const saved = safeReadJson<Partial<UserSettings> | null>(STORAGE_KEYS.SETTINGS, null);
    let wakeWordEnabled = saved?.wakeWordEnabled ?? DEFAULT_USER_SETTINGS.wakeWordEnabled;
    if (typeof window !== 'undefined') {
      try {
        if (!window.localStorage.getItem('aura_wakeword_default_v1')) {
          wakeWordEnabled = true;
          window.localStorage.setItem('aura_wakeword_default_v1', '1');
        }
      } catch {
        // Ignore storage error
      }
    }
    return {
      ...DEFAULT_USER_SETTINGS,
      ...(saved || {}),
      wakeWordEnabled,
      voiceName: saved?.voiceName || AVATAR_PRESETS[0].voiceName,
    };
  });
  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);

  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [featuresReportOpen, setFeaturesReportOpen] = useState(false);
  const [visionModalOpen, setVisionModalOpen] = useState(false);
  const [historySidebarOpen, setHistorySidebarOpen] = useState(false);
  const [historySidebarTab, setHistorySidebarTab] = useState<'sessions' | 'notes' | 'tests'>('sessions');
  const [savedTests, setSavedTests] = useState<SavedExamTest[]>([]);
  const [examStudioLaunch, setExamStudioLaunch] = useState<ExamStudioLaunchPayload>({
    open: false,
    view: 'library',
  });
  const [printPayload, setPrintPayload] = useState<PrintExportPayload | null>(null);

  // Always start in a fresh new chat on entry while keeping past sessions available in History
  const initialHydrationRef = useRef<{
    sessions: ConversationSession[];
    activeSessionId: string;
    initialMessages: ChatMessage[];
  } | null>(null);
  if (!initialHydrationRef.current) {
    const storedSessions = safeReadJson<ConversationSession[]>(STORAGE_KEYS.SESSIONS, [])
      .filter((s) => s && s.id && Array.isArray(s.messages))
      .map((s) => ({
        ...s,
        messages: normalizeRestoredMessages(s.messages),
      }));
    const freshSessionId = `conv_${Date.now()}`;
    try {
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION_ID, freshSessionId);
    } catch {
      // Ignore storage error
    }
    initialHydrationRef.current = {
      sessions: storedSessions,
      activeSessionId: freshSessionId,
      initialMessages: [],
    };
  }

  const [sessions, setSessions] = useState<ConversationSession[]>(
    initialHydrationRef.current.sessions
  );
  const [activeSessionId, setActiveSessionId] = useState<string>(
    initialHydrationRef.current.activeSessionId
  );
  const [notes, setNotes] = useState<VoiceNote[]>(() =>
    safeReadJson<VoiceNote[]>(STORAGE_KEYS.NOTES, [])
  );
  const [autoSavedMessageIds, setAutoSavedMessageIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>(
    initialHydrationRef.current.initialMessages
  );
  const [pausedTopic, setPausedTopic] = useState<InterruptedSpeechContext | null>(null);
  const pausedTopicRef = useRef<InterruptedSpeechContext | null>(null);
  const lastUserQuestionRef = useRef<string>('');
  const hasGreetedRef = useRef(false);
  const hasUserActedRef = useRef(false);
  const openingTaglineSpokenRef = useRef(false);
  const openingSpeechRef = useRef<string>(getFullOpeningHindiSpokenGreeting());
  const gestureListenerCleanupRef = useRef<(() => void) | null>(null);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFirstPersistEffectRef = useRef(true);
  const latestActiveSessionRef = useRef<ConversationSession | null>(null);
  const activeSessionIdRef = useRef<string>(initialHydrationRef.current.activeSessionId);
  activeSessionIdRef.current = activeSessionId;

  const inFlightAbortRef = useRef<AbortController | null>(null);
  const handleProcessUserMessageRef = useRef<
    (
      text: string,
      attachment?: PreparedAttachment,
      overridePrevVisual?: {
        type?: string;
        title?: string;
        prompt?: string;
        imageUrl?: string;
        diagramCode?: string;
      },
      options?: { skipClarification?: boolean; displayText?: string; fromVoice?: boolean }
    ) => Promise<void>
  >(async () => {});
  const liveAssistantMsgIdRef = useRef<string | null>(null);
  const liveTurnAccumulatedTextRef = useRef<string>('');
  const stopListeningRef = useRef<(options?: { force?: boolean; silent?: boolean }) => void>(() => {});
  const liveAudioPlayingRef = useRef<boolean>(false);
  const lastVoiceInterruptedAtRef = useRef<number>(0);
  const [wakeCooldownUntilMs, setWakeCooldownUntilMs] = useState<number>(0);
  const pendingEndCallRef = useRef<{
    reason: 'command' | 'farewell' | 'tool';
    sawAudioPlaying: boolean;
    sawTurnComplete: boolean;
    settleTimer: ReturnType<typeof setTimeout> | null;
    maxTimer: ReturnType<typeof setTimeout> | null;
  } | null>(null);
  const [activeVisionSession, setActiveVisionSession] = useState<ActiveVisionSession | null>(null);
  const [visionError, setVisionError] = useState<string | null>(null);
  const visionVideoRef = useRef<HTMLVideoElement | null>(null);
  const activeVisionRef = useRef<ActiveVisionSession | null>(null);
  activeVisionRef.current = activeVisionSession;

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    } catch {
      // Ignore settings persistence failure
    }
  }, [settings]);

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        if (data.demoMode) setIsDemoMode(true);
      })
      .catch(() => setIsDemoMode(true));
  }, []);

  const clearPendingEndCall = useCallback(() => {
    const pending = pendingEndCallRef.current;
    if (!pending) return;
    if (pending.settleTimer) clearTimeout(pending.settleTimer);
    if (pending.maxTimer) clearTimeout(pending.maxTimer);
    pendingEndCallRef.current = null;
  }, []);

  const finalizeAutoEndCall = useCallback(() => {
    clearPendingEndCall();
    setWakeCooldownUntilMs(Date.now() + 2800);
    if (inFlightAbortRef.current) {
      inFlightAbortRef.current.abort();
      inFlightAbortRef.current = null;
    }
    stopListeningRef.current({ force: true });
  }, [clearPendingEndCall]);

  const armAutoEndCall = useCallback(
    (reason: 'command' | 'farewell' | 'tool') => {
      const existing = pendingEndCallRef.current;
      if (existing) {
        if (reason === 'tool') existing.reason = 'tool';
        return;
      }
      const entry = {
        reason,
        sawAudioPlaying: liveAudioPlayingRef.current,
        sawTurnComplete: false,
        settleTimer: null as ReturnType<typeof setTimeout> | null,
        maxTimer: null as ReturnType<typeof setTimeout> | null,
      };
      if (!liveAudioPlayingRef.current) {
        entry.settleTimer = setTimeout(
          () => {
            if (!liveAudioPlayingRef.current) {
              finalizeAutoEndCall();
            }
          },
          reason === 'command' ? 1600 : 2400
        );
      }
      entry.maxTimer = setTimeout(() => {
        finalizeAutoEndCall();
      }, 5500);
      pendingEndCallRef.current = entry;
    },
    [finalizeAutoEndCall]
  );

  const handleUserSpeechFinal = useCallback((transcript: string) => {
    const clean = (transcript || '').trim();
    if (!clean) return;
    void handleProcessUserMessageRef.current(clean, undefined, undefined, { fromVoice: true });
  }, []);

  const handleUserInterrupted = useCallback(() => {
    clearPendingEndCall();
    lastVoiceInterruptedAtRef.current = Date.now();
    if (inFlightAbortRef.current) {
      inFlightAbortRef.current.abort();
      inFlightAbortRef.current = null;
    }
    const partialLive = liveTurnAccumulatedTextRef.current.trim();
    const targetId = liveAssistantMsgIdRef.current;
    if (partialLive.length >= 15 && lastUserQuestionRef.current.trim()) {
      const ctx: InterruptedSpeechContext = {
        originalQuestion: lastUserQuestionRef.current.trim(),
        fullText: partialLive,
        spokenSoFar: partialLive,
        remainingText: '',
      };
      pausedTopicRef.current = ctx;
      setPausedTopic(ctx);
    }
    if (targetId) {
      setMessages((prev) =>
        prev.map((m) => (m.id === targetId ? { ...m, isStreaming: false } : m))
      );
    }
    liveTurnAccumulatedTextRef.current = '';
    liveAssistantMsgIdRef.current = null;
  }, [clearPendingEndCall]);

  const handleSpeechInterrupted = useCallback((info: SpeechInterruptedInfo) => {
    if (!lastUserQuestionRef.current.trim()) return;
    if (!info.remainingText || info.remainingText.trim().length < 20) return;
    const ctx: InterruptedSpeechContext = {
      originalQuestion: lastUserQuestionRef.current.trim(),
      fullText: info.fullText,
      spokenSoFar: info.spokenSoFar,
      remainingText: info.remainingText,
    };
    pausedTopicRef.current = ctx;
    setPausedTopic(ctx);
  }, []);

  const handleToolCall = useCallback((name: string, args: any) => {
    if (name === 'displayVisualContent' && args) {
      let parsedVisualizer = args.visualizer;
      if (!parsedVisualizer && typeof args.visualizerJson === 'string' && args.visualizerJson.trim()) {
        try {
          parsedVisualizer = JSON.parse(args.visualizerJson);
        } catch {
          parsedVisualizer = undefined;
        }
      }
      if (parsedVisualizer && typeof parsedVisualizer === 'object') {
        parsedVisualizer = normalizeVisualizerSpec(parsedVisualizer);
      }

      const visualData: VisualContentData = {
        type: args.type || 'code',
        title: parsedVisualizer?.title || args.title,
        code: args.code,
        diagramCode: args.diagramCode,
        visualizer: parsedVisualizer,
        language: args.language,
        url: args.url,
        urlLabel: args.urlLabel,
        command: args.command,
        tableHeaders: args.tableHeaders,
        tableRows: args.tableRows,
        items: args.items,
        summary: args.summary,
        mathProblem: args.mathProblem,
        mathSteps: args.mathSteps,
        finalAnswer: args.finalAnswer,
        formula: args.formula,
        rawSolution: args.rawSolution,
        sourcesSummary: Array.isArray(args.sourcesSummary) ? args.sourcesSummary : undefined,
        weatherData: args.weatherData,
        cricketData: args.cricketData,
        marketData: args.marketData,
        examSetup: args.examSetup,
        examTest: args.examTest,
      };
      const targetId = liveAssistantMsgIdRef.current;
      const newMsgId = targetId || 'msg_visual_' + Date.now();
      if (!targetId) {
        liveAssistantMsgIdRef.current = newMsgId;
      }
      setMessages((prev) => {
        const idx = targetId ? prev.findIndex((m) => m.id === targetId) : -1;
        if (idx !== -1) {
          const updated = [...prev];
          updated[idx] = { ...updated[idx], visualContent: visualData };
          return updated;
        }
        return [
          ...prev,
          {
            id: newMsgId,
            role: 'assistant',
            text: args.title
              ? `Here is ${args.title}!`
              : "Here's what we were looking at!",
            timestamp: new Date().toISOString(),
            visualContent: visualData,
          },
        ];
      });

      if (visualData.type === 'exam_setup' && visualData.examSetup) {
        setExamStudioLaunch({
          open: true,
          view: 'setup',
          setup: visualData.examSetup,
          title: visualData.title,
          sourceMessageId: newMsgId,
        });
      } else if (visualData.type === 'exam_test' && visualData.examTest) {
        setExamStudioLaunch({
          open: true,
          view: 'test',
          test: visualData.examTest,
          title: visualData.title,
          sourceMessageId: newMsgId,
        });
      }
    } else if (name === 'generateImage' && args) {
      const visualData: VisualContentData = {
        type: 'image',
        title: args.title || 'Generated Image',
        prompt: args.prompt || '',
        imageUrl: args.imageUrl,
        imageSourceKind: args.imageSourceKind,
        sourcePageUrl: args.sourcePageUrl,
        sourceDomain: args.sourceDomain,
        status: args.status || (args.imageUrl ? 'completed' : 'generating'),
        error: args.error,
      };
      setMessages((prev) => {
        let idx = liveAssistantMsgIdRef.current
          ? prev.findIndex((m) => m.id === liveAssistantMsgIdRef.current)
          : -1;
        if (idx === -1) {
          for (let i = prev.length - 1; i >= 0; i--) {
            if (
              prev[i].role === 'assistant' &&
              prev[i].visualContent?.type === 'image' &&
              prev[i].visualContent?.status === 'generating'
            ) {
              idx = i;
              break;
            }
          }
        }
        if (idx !== -1) {
          liveAssistantMsgIdRef.current = prev[idx].id;
          const updated = [...prev];
          const prevText = updated[idx].text;
          const isPlaceholder =
            prevText === 'Generating image...' || prevText === "Sure, I'll generate that.";
          updated[idx] = {
            ...updated[idx],
            text:
              args.status === 'failed'
                ? "I couldn't generate the image right now."
                : args.status === 'completed' && (!prevText || isPlaceholder)
                  ? 'Here is the image I created for you! How does it look?'
                  : prevText,
            visualContent: visualData,
          };
          return updated;
        }
        const newMsgId = 'msg_live_img_' + Date.now();
        liveAssistantMsgIdRef.current = newMsgId;
        return [
          ...prev,
          {
            id: newMsgId,
            role: 'assistant',
            text:
              args.status === 'completed'
                ? 'Here is the image I created for you! How does it look?'
                : args.status === 'failed'
                  ? "I couldn't generate the image right now."
                  : 'Generating image...',
            timestamp: new Date().toISOString(),
            visualContent: visualData,
          },
        ];
      });
    } else if (name === 'askClarification' && args) {
      const clarVisual: VisualContentData = {
        type: 'clarification',
        title: 'Confirm What You Wanted',
        clarification: {
          question: String(args.question || 'Could you clarify what you meant?').trim(),
          understoodAs:
            typeof args.understoodAs === 'string' && args.understoodAs.trim()
              ? args.understoodAs.trim()
              : undefined,
          originalQuery: lastUserQuestionRef.current || '',
          confirmQuery:
            typeof args.confirmQuery === 'string' && args.confirmQuery.trim()
              ? args.confirmQuery.trim()
              : undefined,
          missingInfoHint:
            typeof args.missingInfoHint === 'string' && args.missingInfoHint.trim()
              ? args.missingInfoHint.trim()
              : undefined,
          options: Array.isArray(args.options)
            ? args.options
                .filter((o: any) => o && typeof o.label === 'string' && typeof o.query === 'string')
                .slice(0, 4)
            : undefined,
          allowCustomInput: true,
        },
      };
      const targetId = liveAssistantMsgIdRef.current;
      const newMsgId = targetId || 'msg_clarify_' + Date.now();
      if (!targetId) {
        liveAssistantMsgIdRef.current = newMsgId;
      }
      setMessages((prev) => {
        const idx = targetId ? prev.findIndex((m) => m.id === targetId) : -1;
        if (idx !== -1) {
          const updated = [...prev];
          updated[idx] = { ...updated[idx], visualContent: clarVisual };
          return updated;
        }
        return [
          ...prev,
          {
            id: newMsgId,
            role: 'assistant',
            text: clarVisual.clarification?.question || 'Is this what you wanted?',
            timestamp: new Date().toISOString(),
            visualContent: clarVisual,
          },
        ];
      });
    } else if (name === 'clearConversation') {
      pausedTopicRef.current = null;
      setPausedTopic(null);
      lastUserQuestionRef.current = '';
      liveTurnAccumulatedTextRef.current = '';
      liveAssistantMsgIdRef.current = null;
      const freshId = `conv_${Date.now()}`;
      setActiveSessionId(freshId);
      setMessages([]);
      try {
        window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION_ID, freshId);
      } catch {
        // Ignore storage error
      }
    } else if (name === 'endVoiceCall') {
      armAutoEndCall('tool');
    }
  }, [armAutoEndCall]);

  const handleUserLiveTranscript = useCallback(
    (text: string) => {
      const clean = (text || '').replace(/<noise>|\[noise\]|\[inaudible\]/gi, '').trim();
      if (!clean || clean.length < 2 || !/[\p{L}\p{N}]/u.test(clean)) return;
      hasUserActedRef.current = true;
      lastUserQuestionRef.current = clean;
      pausedTopicRef.current = null;
      setPausedTopic(null);
      liveTurnAccumulatedTextRef.current = '';
      liveAssistantMsgIdRef.current = null;
      setMessages((prev) => [
        ...prev,
        {
          id: 'msg_live_user_' + Date.now(),
          role: 'user',
          text: clean,
          timestamp: new Date().toISOString(),
        },
      ]);

      const endIntent = detectEndCallIntent(clean);
      if (endIntent.isEndCall && endIntent.reason) {
        armAutoEndCall(endIntent.reason);
      } else {
        clearPendingEndCall();
      }
    },
    [armAutoEndCall, clearPendingEndCall]
  );

  const handleAssistantTranscript = useCallback((text: string) => {
    if (!text) return;
    const prevAccum = liveTurnAccumulatedTextRef.current;
    const accSpace =
      prevAccum.length > 0 && !/\s$/.test(prevAccum) && !/^[\s.,!?;:'")\]}]/.test(text);
    liveTurnAccumulatedTextRef.current = prevAccum
      ? `${prevAccum}${accSpace ? ' ' : ''}${text}`
      : text.trimStart();

    setMessages((prev) => {
      const targetId = liveAssistantMsgIdRef.current;
      const idx = targetId ? prev.findIndex((m) => m.id === targetId) : -1;
      if (idx !== -1) {
        const existing = prev[idx];
        const isImagePlaceholder =
          existing.visualContent?.type === 'image' &&
          (existing.text === 'Generating image...' ||
            existing.text === "Sure, I'll generate that." ||
            existing.text === 'Here is the image I created for you! How does it look?');
        const baseText = isImagePlaceholder ? '' : existing.text;
        const needsSpace =
          baseText.length > 0 && !/\s$/.test(baseText) && !/^[\s.,!?;:'")\]}]/.test(text);
        const fullText = baseText ? `${baseText}${needsSpace ? ' ' : ''}${text}` : text.trimStart();
        const extracted = !existing.visualContent
          ? extractVisualContentFromText(fullText, lastUserQuestionRef.current).visualContent
          : existing.visualContent;
        const updated = [...prev];
        updated[idx] = {
          ...existing,
          text: fullText,
          visualContent: extracted || existing.visualContent,
          isStreaming: true,
        };
        return updated;
      }
      const newId = 'msg_live_' + Date.now();
      liveAssistantMsgIdRef.current = newId;
      const extracted = extractVisualContentFromText(text, lastUserQuestionRef.current).visualContent;
      return [
        ...prev,
        {
          id: newId,
          role: 'assistant',
          text: text.trimStart(),
          timestamp: new Date().toISOString(),
          visualContent: extracted,
          isStreaming: true,
        },
      ];
    });
  }, []);

  const handleLivePlaybackStateChange = useCallback(
    (isPlaying: boolean) => {
      liveAudioPlayingRef.current = isPlaying;
      const pending = pendingEndCallRef.current;
      if (!pending) return;
      if (isPlaying) {
        pending.sawAudioPlaying = true;
        if (pending.settleTimer) {
          clearTimeout(pending.settleTimer);
          pending.settleTimer = null;
        }
      } else if (pending.sawTurnComplete || pending.sawAudioPlaying) {
        if (pending.settleTimer) clearTimeout(pending.settleTimer);
        pending.settleTimer = setTimeout(() => {
          if (!liveAudioPlayingRef.current) {
            finalizeAutoEndCall();
          }
        }, 260);
      }
    },
    [finalizeAutoEndCall]
  );

  const handleAssistantTurnComplete = useCallback(() => {
    const targetId = liveAssistantMsgIdRef.current;
    if (targetId && liveTurnAccumulatedTextRef.current.trim()) {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== targetId) return m;
          const parsed = m.text
            ? extractVisualContentFromText(m.text, lastUserQuestionRef.current)
            : { cleanText: m.text, visualContent: undefined };
          return {
            ...m,
            text: parsed.cleanText || m.text,
            visualContent: m.visualContent || parsed.visualContent,
            isStreaming: false,
          };
        })
      );
      liveTurnAccumulatedTextRef.current = '';
      liveAssistantMsgIdRef.current = null;
    }

    const pending = pendingEndCallRef.current;
    if (pending) {
      pending.sawTurnComplete = true;
      if (!liveAudioPlayingRef.current) {
        if (pending.settleTimer) clearTimeout(pending.settleTimer);
        pending.settleTimer = setTimeout(
          () => {
            if (!liveAudioPlayingRef.current) {
              finalizeAutoEndCall();
            }
          },
          pending.sawAudioPlaying ? 220 : 650
        );
      }
    }
  }, [finalizeAutoEndCall]);

  const voiceEngine = useVoiceEngine({
    settings,
    userId: 'default',
    avatarName: avatarConfig.name,
    deliveryStyle: avatarConfig.deliveryStyle,
    onUserSpeechFinal: handleUserSpeechFinal,
    onUserLiveTranscript: handleUserLiveTranscript,
    onUserInterrupted: handleUserInterrupted,
    onSpeechInterrupted: handleSpeechInterrupted,
    onToolCall: handleToolCall,
    onAssistantTranscript: handleAssistantTranscript,
    onAssistantTurnComplete: handleAssistantTurnComplete,
    onLivePlaybackStateChange: handleLivePlaybackStateChange,
    isHandsFreeActive: settings.handsFree,
  });

  const {
    state: assistantState,
    setState: setAssistantState,
    audioLevel,
    mouthOpenness,
    viseme,
    activeWordIndex,
    interimTranscript,
    isMuted,
    isLiveSessionConnected,
    startListening,
    stopListening,
    interruptSpeaking,
    speak,
    sendLiveTextMessage,
    sendLiveVideoFrame,
    micPermissionDenied,
    isMicAvailable,
    isNoiseFilterActive,
    toggleNoiseFilter,
  } = voiceEngine;
  stopListeningRef.current = stopListening;

  const prevAssistantStateForWakeRef = useRef<AssistantState>(assistantState);
  useEffect(() => {
    const prev = prevAssistantStateForWakeRef.current;
    prevAssistantStateForWakeRef.current = assistantState;
    if (prev !== 'IDLE' && assistantState === 'IDLE') {
      const nextCooldown = Date.now() + 1100;
      setWakeCooldownUntilMs((existing) => (existing > nextCooldown ? existing : nextCooldown));
    }
  }, [assistantState]);

  const handleWakeWordDetected = useCallback(
    async (trailingQuery: string) => {
      hasUserActedRef.current = true;
      clearPendingEndCall();
      setWakeCooldownUntilMs(Date.now() + 2000);
      await startListening();
      const cleanTrailing = (trailingQuery || '').trim();
      if (cleanTrailing) {
        void handleProcessUserMessageRef.current(cleanTrailing, undefined, undefined, {
          fromVoice: true,
        });
      }
    },
    [clearPendingEndCall, startListening]
  );

  const {
    isWakeWordSupported,
    isWakeListening,
    needsMicActivation: wakeNeedsMicActivation,
    activateWakeWord,
  } = useWakeWordListener({
    enabled: settings.wakeWordEnabled,
    assistantState,
    isLiveSessionConnected,
    micPermissionDenied,
    cooldownUntilMs: wakeCooldownUntilMs,
    languageMode: settings.languageMode,
    onWakeWordDetected: handleWakeWordDetected,
  });

  const stopActiveVision = useCallback(() => {
    setActiveVisionSession((prev) => {
      if (prev?.stream) {
        stopVisionStream(prev.stream);
      }
      return null;
    });
  }, []);

  const toggleVisionShare = useCallback(
    async (kind: VisionShareKind) => {
      setVisionError(null);
      const current = activeVisionRef.current;
      if (current?.kind === kind) {
        stopActiveVision();
        return;
      }
      if (current?.stream) {
        stopVisionStream(current.stream);
        setActiveVisionSession(null);
      }
      try {
        const stream =
          kind === 'camera'
            ? await startCameraVisionStream()
            : await startScreenVisionStream();
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.onended = () => {
            setActiveVisionSession((curr) => (curr?.stream === stream ? null : curr));
          };
        }
        setActiveVisionSession({ kind, stream });
      } catch (err: any) {
        setVisionError(err?.message || `Could not start ${kind} sharing.`);
      }
    },
    [stopActiveVision]
  );

  // Stream 1 FPS video frames into active Gemini Live session
  useEffect(() => {
    if (!activeVisionSession || !isLiveSessionConnected) return;
    const sendFrame = () => {
      const frame = captureVideoFrameBase64(visionVideoRef.current, 960, 0.72);
      if (frame) {
        sendLiveVideoFrame(frame.base64, frame.mimeType);
      }
    };
    const initialTimer = setTimeout(sendFrame, 400);
    const interval = setInterval(sendFrame, 1100);
    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
    };
  }, [activeVisionSession, isLiveSessionConnected, sendLiveVideoFrame]);

  useEffect(() => {
    return () => {
      stopVisionStream(activeVisionRef.current?.stream);
    };
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<UserSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    if (patch.voiceName) {
      setAvatarConfig((prev) => ({ ...prev, voiceName: patch.voiceName as VoiceName }));
    }
  }, []);

  const getLatestImageArtifact = useCallback(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const vc = messages[i]?.visualContent;
      if (vc?.type === 'image' && vc.imageUrl && vc.status !== 'failed') {
        return {
          type: 'image' as const,
          title: vc.title || 'Generated Artwork',
          prompt: vc.prompt || '',
          imageUrl: vc.imageUrl,
        };
      }
    }
    return null;
  }, [messages]);

  const getLatestDiagramArtifact = useCallback(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const vc = messages[i]?.visualContent;
      if (vc?.type === 'diagram' && (vc.diagramCode || vc.code)) {
        return {
          type: 'diagram' as const,
          title: vc.title || 'State Diagram',
          diagramCode: vc.diagramCode || vc.code,
        };
      }
    }
    return null;
  }, [messages]);

  const handleEditImageArtifact = useCallback(
    async (
      instruction: string,
      source: { imageUrl: string; prompt?: string; title?: string },
      userDisplayText?: string
    ) => {
      const cleanInstruction = (instruction || '').trim();
      if (!cleanInstruction || !source?.imageUrl) return;
      hasUserActedRef.current = true;
      if (inFlightAbortRef.current) {
        inFlightAbortRef.current.abort();
      }
      interruptSpeaking();
      const abortController = new AbortController();
      inFlightAbortRef.current = abortController;

      const userMsg: ChatMessage = {
        id: 'msg_' + Date.now(),
        role: 'user',
        text: userDisplayText || cleanInstruction,
        timestamp: new Date().toISOString(),
      };
      const pendingId = 'msg_edit_img_' + Date.now();
      const pendingMsg: ChatMessage = {
        id: pendingId,
        role: 'assistant',
        text: 'Updating that image for you...',
        timestamp: new Date().toISOString(),
        visualContent: {
          type: 'image',
          title: `${(source.title || 'Artwork').replace(/\s*\(Edited\)$/i, '')} (Editing...)`,
          prompt: source.prompt ? `${source.prompt} — ${cleanInstruction}` : cleanInstruction,
          status: 'generating',
        },
      };
      setMessages((prev) => [...prev, userMsg, pendingMsg]);
      setAssistantState('PROCESSING');

      try {
        const res = await fetch('/api/edit-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            baseImageUrl: source.imageUrl,
            editInstruction: cleanInstruction,
            originalPrompt: source.prompt || '',
            originalTitle: source.title || 'Generated Artwork',
          }),
          signal: abortController.signal,
        });
        const data = await res.json();
        if (data.success && data.imageUrl) {
          const replyText = `I updated the image with "${cleanInstruction}"! How does this look?`;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === pendingId
                ? {
                    ...m,
                    text: replyText,
                    visualContent: {
                      type: 'image',
                      title: data.title || `${source.title || 'Artwork'} (Edited)`,
                      prompt: data.prompt || cleanInstruction,
                      editedFromTitle: source.title,
                      imageUrl: data.imageUrl,
                      status: 'completed',
                    },
                  }
                : m
            )
          );
          void speak(replyText, 'en');
        } else {
          const failMsg = data.safetyBlocked
            ? "I can't apply that edit because it triggered the safety filter. Try a family-friendly edit instead!"
            : "I couldn't update that image right now.";
          setMessages((prev) =>
            prev.map((m) =>
              m.id === pendingId
                ? {
                    ...m,
                    text: failMsg,
                    visualContent: {
                      type: 'image',
                      title: source.title || 'Image Edit',
                      prompt: cleanInstruction,
                      status: 'failed',
                      error: data.error || 'Image edit failed',
                    },
                  }
                : m
            )
          );
          void speak(failMsg, 'en');
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setMessages((prev) =>
          prev.map((m) =>
            m.id === pendingId
              ? {
                  ...m,
                  text: "I couldn't update that image right now.",
                  visualContent: {
                    type: 'image',
                    title: source.title || 'Image Edit',
                    prompt: cleanInstruction,
                    status: 'failed',
                    error: err?.message || 'Network error while editing image',
                  },
                }
              : m
          )
        );
        void speak("I couldn't update that image right now.", 'en');
      } finally {
        if (inFlightAbortRef.current === abortController) {
          inFlightAbortRef.current = null;
        }
      }
    },
    [interruptSpeaking, setAssistantState, speak]
  );

  // Unrestricted general-purpose Q&A message processor
  const handleProcessUserMessage = async (
    text: string,
    attachment?: PreparedAttachment,
    overridePrevVisual?: {
      type?: string;
      title?: string;
      prompt?: string;
      imageUrl?: string;
      diagramCode?: string;
    },
    options?: { skipClarification?: boolean; displayText?: string; fromVoice?: boolean }
  ) => {
    if (!text.trim() && !attachment) return;
    hasUserActedRef.current = true;
    const shownUserText = (options?.displayText || text).trim();

    if (!attachment) {
      const endCallCheck = detectEndCallIntent(text);
      if (endCallCheck.isEndCall && endCallCheck.reason) {
        clearPendingEndCall();
        if (inFlightAbortRef.current) {
          inFlightAbortRef.current.abort();
          inFlightAbortRef.current = null;
        }
        const wasVoiceActive =
          Boolean(options?.fromVoice) ||
          isLiveSessionConnected ||
          assistantState === 'LISTENING' ||
          assistantState === 'CONNECTING' ||
          assistantState === 'SPEAKING' ||
          !isMuted;

        const isFarewell = endCallCheck.reason === 'farewell';
        const replyText = isFarewell
          ? 'Goodbye! The call has ended and live voice is turned off.'
          : 'Call ended and live voice is turned off.';

        stopListening({ force: true, silent: isFarewell && wasVoiceActive });
        setWakeCooldownUntilMs(Date.now() + 3000);

        setMessages((prev) => [
          ...prev,
          {
            id: 'msg_user_end_' + Date.now(),
            role: 'user',
            text: shownUserText,
            timestamp: new Date().toISOString(),
          },
          {
            id: 'msg_assistant_end_' + (Date.now() + 1),
            role: 'assistant',
            text: replyText,
            timestamp: new Date().toISOString(),
            language: 'en',
          },
        ]);

        if (isFarewell && wasVoiceActive) {
          void speak('Goodbye! Take care.', 'en', () => setAssistantState('IDLE'), {
            suppressAutoResume: true,
          });
        } else {
          setAssistantState('IDLE');
        }
        return;
      }

      if (options?.fromVoice && detectInterruptCue(text)) {
        const pendingClarify = resolvePendingClarificationReply(text, messages);
        const recentlyInterrupted = Date.now() - lastVoiceInterruptedAtRef.current <= 15000;
        if (pendingClarify.action === 'none' || recentlyInterrupted || Boolean(pausedTopicRef.current)) {
          if (inFlightAbortRef.current) {
            inFlightAbortRef.current.abort();
            inFlightAbortRef.current = null;
          }
          interruptSpeaking();
          void startListening({ suppressWakeChime: true });
          return;
        }
      }
    }

    if (!attachment) {
      if (!options?.skipClarification) {
        const pendingReply = resolvePendingClarificationReply(text, messages);
        if (pendingReply.action === 'confirm' || pendingReply.action === 'refine') {
          await handleProcessUserMessage(pendingReply.resolvedQuery, undefined, overridePrevVisual, {
            skipClarification: true,
            displayText: shownUserText,
          });
          return;
        }
        if (pendingReply.action === 'reject') {
          if (inFlightAbortRef.current) {
            inFlightAbortRef.current.abort();
            inFlightAbortRef.current = null;
          }
          interruptSpeaking();
          const userMsg: ChatMessage = {
            id: 'msg_' + Date.now(),
            role: 'user',
            text: shownUserText,
            timestamp: new Date().toISOString(),
          };
          const clarMsg: ChatMessage = {
            id: 'msg_clarify_' + (Date.now() + 1),
            role: 'assistant',
            text: pendingReply.replyText,
            timestamp: new Date().toISOString(),
            language: 'en',
            visualContent: {
              type: 'clarification',
              title: 'What Did You Mean?',
              clarification: pendingReply.clarification,
            },
          };
          setMessages((prev) => [...prev, userMsg, clarMsg]);
          void speak(pendingReply.replyText, 'en');
          return;
        }

        const clarCheck = detectUnderspecifiedQuery(text, messages);
        if (clarCheck.needsClarification && clarCheck.clarification) {
          if (inFlightAbortRef.current) {
            inFlightAbortRef.current.abort();
            inFlightAbortRef.current = null;
          }
          interruptSpeaking();
          const userMsg: ChatMessage = {
            id: 'msg_' + Date.now(),
            role: 'user',
            text: shownUserText,
            timestamp: new Date().toISOString(),
          };
          const clarMsg: ChatMessage = {
            id: 'msg_clarify_' + (Date.now() + 1),
            role: 'assistant',
            text: clarCheck.replyText,
            timestamp: new Date().toISOString(),
            language: 'en',
            visualContent: {
              type: 'clarification',
              title: 'Confirm What You Wanted',
              clarification: clarCheck.clarification,
            },
          };
          setMessages((prev) => [...prev, userMsg, clarMsg]);
          void speak(clarCheck.replyText, 'en');
          return;
        }
      }

      const latestImg = getLatestImageArtifact();
      const editIntent = detectImageEditIntent(text, Boolean(latestImg));
      if (editIntent.isEditIntent && latestImg) {
        await handleEditImageArtifact(editIntent.editPrompt, latestImg, shownUserText);
        return;
      }

      const realPhotoIntent = detectRealPhotoIntent(text);
      if (realPhotoIntent.isRealPhotoIntent) {
        const resolvedPhotoQuery = realPhotoIntent.targetUrl
          ? realPhotoIntent.query
          : resolveRealPhotoFollowUpQuery(realPhotoIntent.query || text, messages);
        const resolvedTitle = resolvedPhotoQuery
          ? resolvedPhotoQuery.charAt(0).toUpperCase() + resolvedPhotoQuery.slice(1, 42)
          : realPhotoIntent.title;

        if (inFlightAbortRef.current) {
          inFlightAbortRef.current.abort();
        }
        interruptSpeaking();
        const abortController = new AbortController();
        inFlightAbortRef.current = abortController;

        const userMsg: ChatMessage = {
          id: 'msg_' + Date.now(),
          role: 'user',
          text: shownUserText,
          timestamp: new Date().toISOString(),
        };
        const pendingMsgId = 'msg_real_img_' + Date.now();
        const pendingAssistantMsg: ChatMessage = {
          id: pendingMsgId,
          role: 'assistant',
          text: 'Searching verified web pages for that real photo...',
          timestamp: new Date().toISOString(),
          visualContent: {
            type: 'image',
            title: resolvedTitle,
            prompt: resolvedPhotoQuery || realPhotoIntent.targetUrl || text.trim(),
            imageSourceKind: 'real_web',
            sourcePageUrl: realPhotoIntent.targetUrl,
            status: 'generating',
          },
        };
        setMessages((prev) => [...prev, userMsg, pendingAssistantMsg]);
        setAssistantState('PROCESSING');

        try {
          const res = await fetch('/api/fetch-real-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              query: resolvedPhotoQuery,
              targetUrl: realPhotoIntent.targetUrl,
            }),
            signal: abortController.signal,
          });
          const data = await res.json();
          const sourcesSummary = Array.isArray(data.sourcesSummary) ? data.sourcesSummary : undefined;

          if (data.success && data.imageUrl) {
            const foundReply = data.sourceDomain
              ? `Here is the real photo I found from ${data.sourceDomain}!`
              : 'Here is the real photo I found for you!';
            setMessages((prev) =>
              prev.map((m) =>
                m.id === pendingMsgId
                  ? {
                      ...m,
                      text: foundReply,
                      sourcesSummary,
                      visualContent: {
                        type: 'image',
                        title: data.title || realPhotoIntent.title,
                        prompt: realPhotoIntent.query || realPhotoIntent.targetUrl || text.trim(),
                        imageUrl: data.imageUrl,
                        imageSourceKind: 'real_web',
                        sourcePageUrl: data.sourcePageUrl,
                        sourceDomain: data.sourceDomain,
                        status: 'completed',
                      },
                    }
                  : m
              )
            );
            void speak(foundReply, 'en');
          } else {
            const failMsg =
              data.error ||
              "I couldn't fetch a publicly downloadable real photo for that right now.";
            setMessages((prev) =>
              prev.map((m) =>
                m.id === pendingMsgId
                  ? {
                      ...m,
                      text: failMsg,
                      sourcesSummary,
                      visualContent: {
                        type: 'image',
                        title: data.title || realPhotoIntent.title,
                        prompt: realPhotoIntent.query || realPhotoIntent.targetUrl || text.trim(),
                        imageSourceKind: 'real_web',
                        sourcePageUrl: data.sourcePageUrl || realPhotoIntent.targetUrl,
                        sourceDomain: data.sourceDomain,
                        status: 'failed',
                        error: failMsg,
                      },
                    }
                  : m
              )
            );
            void speak(failMsg, 'en');
          }
        } catch (fetchErr: any) {
          if (fetchErr?.name === 'AbortError') return;
          const netErr = fetchErr?.message || 'Network error while fetching photo';
          setMessages((prev) =>
            prev.map((m) =>
              m.id === pendingMsgId
                ? {
                    ...m,
                    text: "I couldn't fetch that real photo right now.",
                    visualContent: {
                      type: 'image',
                      title: realPhotoIntent.title,
                      prompt: realPhotoIntent.query || realPhotoIntent.targetUrl || text.trim(),
                      imageSourceKind: 'real_web',
                      status: 'failed',
                      error: netErr,
                    },
                  }
                : m
            )
          );
          void speak("I couldn't fetch that real photo right now.", 'en');
        } finally {
          if (inFlightAbortRef.current === abortController) {
            inFlightAbortRef.current = null;
          }
        }
        return;
      }

      const imgIntent = detectImageGenerationIntent(text);
      if (imgIntent.isImageIntent) {
        if (inFlightAbortRef.current) {
          inFlightAbortRef.current.abort();
        }
        interruptSpeaking();
        const abortController = new AbortController();
        inFlightAbortRef.current = abortController;

        const userMsg: ChatMessage = {
          id: 'msg_' + Date.now(),
          role: 'user',
          text: shownUserText,
          timestamp: new Date().toISOString(),
        };
        const pendingMsgId = 'msg_img_' + Date.now();
        const pendingAssistantMsg: ChatMessage = {
          id: pendingMsgId,
          role: 'assistant',
          text: "Sure, I'll generate that.",
          timestamp: new Date().toISOString(),
          visualContent: {
            type: 'image',
            title: imgIntent.title,
            prompt: imgIntent.prompt,
            status: 'generating',
          },
        };
        setMessages((prev) => [...prev, userMsg, pendingAssistantMsg]);
        setAssistantState('SPEAKING');
        void speak("Sure, I'll generate that.", 'en', () => {
          setAssistantState('PROCESSING');
        });

        try {
          const res = await fetch('/api/generate-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              prompt: imgIntent.prompt,
              title: imgIntent.title,
            }),
            signal: abortController.signal,
          });
          const data = await res.json();

          if (data.success && data.imageUrl) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === pendingMsgId
                  ? {
                      ...m,
                      text: 'Here is the image I created for you! How does it look?',
                      visualContent: {
                        type: 'image',
                        title: data.title || imgIntent.title,
                        prompt: data.prompt || imgIntent.prompt,
                        imageUrl: data.imageUrl,
                        status: 'completed',
                      },
                    }
                  : m
              )
            );
            void speak('Here is the image I created for you! How does it look?', 'en');
          } else {
            const errReason = data.error || 'Failed to generate image';
            const friendlyReply = data.safetyBlocked
              ? "I can't generate that image because it triggered the safety filter. Try a safe, creative description instead!"
              : "I couldn't generate the image right now.";
            setMessages((prev) =>
              prev.map((m) =>
                m.id === pendingMsgId
                  ? {
                      ...m,
                      text: friendlyReply,
                      visualContent: {
                        type: 'image',
                        title: imgIntent.title,
                        prompt: imgIntent.prompt,
                        status: 'failed',
                        error: errReason,
                      },
                    }
                  : m
              )
            );
            void speak(friendlyReply, 'en');
          }
        } catch (fetchErr: any) {
          if (fetchErr?.name === 'AbortError') return;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === pendingMsgId
                ? {
                    ...m,
                    text: "I couldn't generate the image right now.",
                    visualContent: {
                      type: 'image',
                      title: imgIntent.title,
                      prompt: imgIntent.prompt,
                      status: 'failed',
                      error: fetchErr?.message || 'Network error during image generation',
                    },
                  }
                : m
            )
          );
          void speak("I couldn't generate the image right now.", 'en');
        } finally {
          if (inFlightAbortRef.current === abortController) {
            inFlightAbortRef.current = null;
          }
        }
        return;
      }
    }

    if (inFlightAbortRef.current) {
      inFlightAbortRef.current.abort();
    }
    interruptSpeaking();
    const activeInterruptedContext = pausedTopicRef.current;
    pausedTopicRef.current = null;
    setPausedTopic(null);
    lastUserQuestionRef.current = text.trim() || (attachment ? `Uploaded ${attachment.name}` : '');
    const abortController = new AbortController();
    inFlightAbortRef.current = abortController;

    const userMsg: ChatMessage = {
      id: 'msg_' + Date.now(),
      role: 'user',
      text: shownUserText || (attachment ? `Uploaded ${attachment.name}` : ''),
      timestamp: new Date().toISOString(),
      ...(attachment && (attachment.isImage || attachment.mimeType.startsWith('image/'))
        ? {
            visualContent: {
              type: 'image',
              title: attachment.name || 'Uploaded Image',
              prompt: text.trim() || attachment.name || 'Uploaded Image',
              imageUrl: attachment.previewUrl || `data:${attachment.mimeType};base64,${attachment.data}`,
              status: 'completed',
            },
          }
        : attachment
          ? {
              attachment: {
                name: attachment.name,
                mimeType: attachment.mimeType,
                sizeLabel: attachment.sizeLabel,
              },
            }
          : {}),
    };
    const streamMsgId = 'msg_res_' + (Date.now() + 1);
    const streamingAssistantMsg: ChatMessage = {
      id: streamMsgId,
      role: 'assistant',
      text: '',
      timestamp: new Date().toISOString(),
      isStreaming: true,
    };
    setMessages((prev) => [...prev, userMsg, streamingAssistantMsg]);
    setAssistantState('PROCESSING');

    const finalizeAssistantResponse = (data: any) => {
      const responseText = data.text || "I'm here and listening. What would you like to ask?";
      const detectedLang = data.language || 'en';
      const citations = data.citations || [];
      const sourcesSummary = Array.isArray(data.sourcesSummary) ? data.sourcesSummary : undefined;
      const followUps = Array.isArray(data.followUps) ? data.followUps : undefined;
      const { cleanText, visualContent: extractedVisual } = extractVisualContentFromText(
        responseText,
        text.trim()
      );
      const resolvedVisual = data.visualContent || extractedVisual;

      setMessages((prev) =>
        prev.map((m) =>
          m.id === streamMsgId
            ? {
                ...m,
                text: cleanText,
                language: detectedLang,
                citations,
                sourcesSummary,
                followUps,
                visualContent: resolvedVisual,
                isStreaming: false,
              }
            : m
        )
      );

      if (data.savedNote && data.savedNote.id) {
        const autoNote = data.savedNote as VoiceNote;
        setNotes((prev) => {
          const next = [autoNote, ...prev.filter((n) => n.id !== autoNote.id)];
          safePersistNotes(next);
          return next;
        });
        setAutoSavedMessageIds((prev) =>
          prev.includes(streamMsgId) ? prev : [...prev, streamMsgId]
        );
      }

      const spokenResponse = getSpokenVoiceOverview(cleanText, resolvedVisual);
      void speak(spokenResponse, detectedLang);

      if (resolvedVisual?.type === 'exam_setup' && resolvedVisual.examSetup) {
        setExamStudioLaunch({
          open: true,
          view: 'setup',
          setup: resolvedVisual.examSetup,
          title: resolvedVisual.title,
          sourceMessageId: streamMsgId,
        });
      } else if (resolvedVisual?.type === 'exam_test' && resolvedVisual.examTest) {
        setExamStudioLaunch({
          open: true,
          view: 'test',
          test: resolvedVisual.examTest,
          title: resolvedVisual.title,
          sourceMessageId: streamMsgId,
        });
      }
    };

    try {
      const historyPayload = messages
        .filter((m) => m.id !== 'greeting_msg' && m.text.trim())
        .map((m) => ({
          role: m.role,
          text: m.text,
        }));

      const liveVisionFrame =
        !attachment && activeVisionRef.current
          ? captureVideoFrameBase64(visionVideoRef.current, 1024, 0.8)
          : null;

      const prevDiagramContext =
        overridePrevVisual || getLatestDiagramArtifact() || getLatestImageArtifact();

      const lowerPrompt = text.trim().toLowerCase();
      const requiresStructuredPipeline =
        Boolean(overridePrevVisual) ||
        /https?:\/\//i.test(text) ||
        /\b(quiz me|test me|give me a quiz|flashcards?|flash cards?|practice quiz|review weak areas|prepare\s+.*test|create\s+.*test|make\s+.*test|generate\s+.*test|mock\s+test|practice\s+test|question\s+paper|saved\s+tests?|retry\s+(?:my\s+|the\s+)?(?:last\s+)?test|vtu|gate|kcet)\b/i.test(
          lowerPrompt
        ) ||
        (prevDiagramContext?.type === 'diagram' &&
          /\b(add|remove|delete|rename|modify|update|change|connect|make|reject|accept|transition|state|empty|loop|arrow|edge)\b/i.test(
            lowerPrompt
          ));

      if (!attachment && !requiresStructuredPipeline) {
        if (liveVisionFrame) {
          sendLiveVideoFrame(liveVisionFrame.base64, liveVisionFrame.mimeType);
        }
        liveAssistantMsgIdRef.current = streamMsgId;
        liveTurnAccumulatedTextRef.current = '';
        const sentLive = await sendLiveTextMessage(text.trim(), {
          interruptedContext: activeInterruptedContext,
          conversationHistory: historyPayload,
        });
        if (sentLive) {
          if (inFlightAbortRef.current === abortController) {
            inFlightAbortRef.current = null;
          }
          return;
        }
        if (abortController.signal.aborted) {
          return;
        }
        if (liveAssistantMsgIdRef.current === streamMsgId) {
          liveAssistantMsgIdRef.current = null;
        }
      }

      const bodyPayload: Record<string, any> = {
        userId: 'default',
        userMessage: text.trim(),
        conversationHistory: historyPayload,
        enableWebSearch: settings.webSearchEnabled,
        languageMode: settings.languageMode || 'auto',
        previousVisualContext: prevDiagramContext || undefined,
        interruptedContext: activeInterruptedContext || undefined,
        skipClarification: Boolean(options?.skipClarification),
      };
      if (attachment) {
        if (attachment.isImage || attachment.mimeType.startsWith('image/')) {
          bodyPayload.imageAttachment = {
            name: attachment.name,
            mimeType: attachment.mimeType,
            data: attachment.data,
          };
        } else {
          bodyPayload.documentAttachment = {
            name: attachment.name,
            fileName: attachment.name,
            mimeType: attachment.mimeType,
            data: attachment.data,
            encoding: 'base64',
          };
        }
      } else if (liveVisionFrame) {
        bodyPayload.imageAttachment = {
          name:
            activeVisionRef.current?.kind === 'screen'
              ? 'shared-screen-frame.jpg'
              : 'camera-vision-frame.jpg',
          mimeType: liveVisionFrame.mimeType,
          data: liveVisionFrame.base64,
        };
      }

      const streamRes = await fetch('/api/chat-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
        signal: abortController.signal,
      });

      const contentType = (streamRes.headers.get('content-type') || '').toLowerCase();
      if (streamRes.ok && contentType.includes('text/event-stream') && streamRes.body) {
        const reader = streamRes.body.getReader();
        const decoder = new TextDecoder();
        let sseBuffer = '';
        let donePayload: any = null;

        const processEvents = (events: string[]) => {
          for (const rawEvent of events) {
            const line = rawEvent
              .split('\n')
              .find((l) => l.startsWith('data:'));
            if (!line) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;
            try {
              const evt = JSON.parse(jsonStr);
              if (evt.type === 'chunk' && typeof evt.text === 'string') {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === streamMsgId ? { ...m, text: evt.text, isStreaming: true } : m
                  )
                );
              } else if (evt.type === 'done') {
                donePayload = evt;
              }
            } catch {
              // Ignore partial chunk JSON parse error
            }
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const events = sseBuffer.split('\n\n');
          sseBuffer = events.pop() || '';
          processEvents(events);
        }
        if (sseBuffer.trim()) {
          processEvents([sseBuffer]);
        }

        if (donePayload) {
          finalizeAssistantResponse(donePayload);
          return;
        }
      }

      // Non-stream JSON fallback
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
        signal: abortController.signal,
      });
      const data = res.ok ? await res.json() : { text: "Couldn't process that request cleanly. Please try again." };
      finalizeAssistantResponse(data);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      const fallbackText = 'I heard your question. What else would you like to explore?';
      setMessages((prev) =>
        prev.map((m) =>
          m.id === streamMsgId ? { ...m, text: fallbackText, isStreaming: false } : m
        )
      );
      void speak(fallbackText, 'en');
    } finally {
      if (inFlightAbortRef.current === abortController) {
        inFlightAbortRef.current = null;
      }
    }
  };

  useEffect(() => {
    handleProcessUserMessageRef.current = handleProcessUserMessage;
  });

  // Sync saved sessions and notes from backend store on mount (merging safely with localStorage)
  useEffect(() => {
    let cancelled = false;
    fetch('/api/history?userId=default')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.conversations) return;
        const remoteList = Array.isArray(data.conversations)
          ? (data.conversations as ConversationSession[]).map((s) => ({
              ...s,
              messages: normalizeRestoredMessages(Array.isArray(s.messages) ? s.messages : []),
            }))
          : [];
        setSessions((prevLocal) => {
          const merged = mergeSessionsById(prevLocal, remoteList);
          safePersistSessions(merged, activeSessionIdRef.current);
          const matchingActive = merged.find((s) => s.id === activeSessionIdRef.current);
          if (matchingActive) {
            setMessages((prevMsgs) => {
              const reconciled = mergeMessageLists(prevMsgs, matchingActive.messages);
              const restoredAnyImage = reconciled.some(
                (m, idx) => m.visualContent?.imageUrl !== prevMsgs[idx]?.visualContent?.imageUrl
              );
              if (restoredAnyImage || reconciled.length > prevMsgs.length) {
                return reconciled;
              }
              return prevMsgs;
            });
          }
          return merged;
        });
      })
      .catch(() => {});

    fetch('/api/notes?userId=default')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.notes) return;
        const remoteNotes = Array.isArray(data.notes) ? (data.notes as VoiceNote[]) : [];
        setNotes((prevLocal) => {
          const byId = new Map<string, VoiceNote>();
          for (const n of [...remoteNotes, ...prevLocal]) {
            if (!n || !n.id) continue;
            const existing = byId.get(n.id);
            if (!existing) {
              byId.set(n.id, n);
            } else {
              const mergedImg = n.visualContent?.imageUrl || existing.visualContent?.imageUrl;
              byId.set(n.id, {
                ...n,
                visualContent: n.visualContent
                  ? { ...n.visualContent, ...(mergedImg ? { imageUrl: mergedImg } : {}) }
                  : existing.visualContent,
              });
            }
          }
          const merged = Array.from(byId.values()).sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
          safePersistNotes(merged);
          return merged;
        });
      })
      .catch(() => {});

    fetch('/api/tests?userId=default')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !Array.isArray(data?.tests)) return;
        setSavedTests(data.tests as SavedExamTest[]);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  // Automatically persist active session (conversations, diagrams, code, math solutions, images) to localStorage + backend
  useEffect(() => {
    if (isFirstPersistEffectRef.current) {
      isFirstPersistEffectRef.current = false;
      return;
    }

    const hasMeaningfulContent = messages.some(
      (m) =>
        m.role === 'user' ||
        Boolean(m.visualContent) ||
        (m.id && !m.id.startsWith('greeting_msg') && m.text.trim().length > 0)
    );
    if (!hasMeaningfulContent) return;
    if (messages.some((m) => m.isStreaming)) return;

    const cleanMessages = sanitizeMessagesForPersistence(messages);
    const nowIso = new Date().toISOString();
    const existingSession = sessions.find((s) => s.id === activeSessionId);
    const sessionRecord: ConversationSession = {
      id: activeSessionId,
      userId: 'default',
      title: deriveSessionTitle(cleanMessages, existingSession?.title || 'Study Session'),
      messages: cleanMessages,
      createdAt: existingSession?.createdAt || nowIso,
      updatedAt: nowIso,
    };
    latestActiveSessionRef.current = sessionRecord;

    setSessions((prev) => {
      const next = [sessionRecord, ...prev.filter((s) => s.id !== activeSessionId)].slice(0, 50);
      safePersistSessions(next, activeSessionId);
      return next;
    });

    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      void fetch('/api/history/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sessionRecord),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!data?.messages || !Array.isArray(data.messages)) return;
          const offloadedById = new Map<string, string>();
          for (const sm of data.messages as ChatMessage[]) {
            if (sm?.id && sm.visualContent?.type === 'image' && sm.visualContent.imageUrl) {
              offloadedById.set(sm.id, sm.visualContent.imageUrl);
            }
          }
          if (offloadedById.size === 0) return;

          // Replace any heavy data:image/ URLs in client state with compact /api/images/ URLs
          setMessages((prev) => {
            let changed = false;
            const next = prev.map((m) => {
              const serverUrl = offloadedById.get(m.id);
              if (
                serverUrl &&
                m.visualContent?.type === 'image' &&
                m.visualContent.imageUrl?.startsWith('data:image/') &&
                serverUrl !== m.visualContent.imageUrl
              ) {
                changed = true;
                return {
                  ...m,
                  visualContent: { ...m.visualContent, imageUrl: serverUrl },
                };
              }
              return m;
            });
            return changed ? next : prev;
          });
        })
        .catch(() => {});
    }, 450);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, activeSessionId]);

  // Flush any pending save right before page refresh/unload
  useEffect(() => {
    const flushSave = () => {
      const pending = latestActiveSessionRef.current;
      if (!pending) return;
      try {
        void fetch('/api/history/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(pending),
          keepalive: true,
        });
      } catch {
        // Ignore unload flush failure
      }
    };
    window.addEventListener('beforeunload', flushSave);
    return () => {
      window.removeEventListener('beforeunload', flushSave);
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, []);

  // Safe Hindi opening tagline on entry (mirrors good morning greeting + safe post-gesture fallback if autoplay is blocked)
  useEffect(() => {
    if (hasGreetedRef.current) return;
    hasGreetedRef.current = true;

    const cleanupGestureListener = () => {
      if (gestureListenerCleanupRef.current) {
        gestureListenerCleanupRef.current();
        gestureListenerCleanupRef.current = null;
      }
    };

    const scheduleFirstGestureFallback = (taglineText: string, lang: string) => {
      cleanupGestureListener();
      const onFirstGesture = (ev: Event) => {
        if (hasUserActedRef.current || openingTaglineSpokenRef.current) {
          cleanupGestureListener();
          return;
        }
        const target = ev.target as HTMLElement | null;
        if (
          target &&
          target.closest('button, input, textarea, select, a, [role="button"]')
        ) {
          // Do not collide with explicit user controls (Mic, Send, Voice toggle, Avatar button)
          return;
        }
        openingTaglineSpokenRef.current = true;
        cleanupGestureListener();
        setAssistantState('GREETING');
        void speak(taglineText, lang, () => setAssistantState('IDLE'));
      };
      window.addEventListener('pointerdown', onFirstGesture, { passive: true });
      window.addEventListener('keydown', onFirstGesture, { passive: true });
      gestureListenerCleanupRef.current = () => {
        window.removeEventListener('pointerdown', onFirstGesture);
        window.removeEventListener('keydown', onFirstGesture);
      };
    };

    const attemptEntranceSpeech = (spokenGreetingText: string, lang: string) => {
      const startMs = Date.now();
      setAssistantState('GREETING');
      void speak(spokenGreetingText, lang, () => {
        setAssistantState('IDLE');
        const elapsed = Date.now() - startMs;
        if (elapsed >= 450) {
          openingTaglineSpokenRef.current = true;
          cleanupGestureListener();
        } else if (!hasUserActedRef.current && !openingTaglineSpokenRef.current) {
          scheduleFirstGestureFallback(spokenGreetingText, lang);
        }
      });
      setTimeout(() => {
        setAssistantState((s) => (s === 'GREETING' ? 'IDLE' : s));
      }, 5500);
    };

    const hour = new Date().getHours();
    fetch(`/api/greeting?hour=${hour}`)
      .then((res) => res.json())
      .then((data) => {
        if (hasUserActedRef.current) return;
        const fullSpokenGreeting =
          data.spokenGreeting || getFullOpeningHindiSpokenGreeting();
        openingSpeechRef.current = fullSpokenGreeting;
        const greetingText =
          data.greeting || getFullOpeningHindiChatGreeting();
        const greetingLang = data.language || 'hi-IN';
        setMessages((prev) =>
          prev.length > 0
            ? prev
            : [
                {
                  id: 'greeting_msg',
                  role: 'assistant',
                  text: greetingText,
                  language: greetingLang,
                  timestamp: new Date().toISOString(),
                },
              ]
        );
        attemptEntranceSpeech(fullSpokenGreeting, greetingLang);
      })
      .catch(() => {
        if (hasUserActedRef.current) return;
        const fallbackSpoken = getFullOpeningHindiSpokenGreeting();
        openingSpeechRef.current = fallbackSpoken;
        setMessages((prev) =>
          prev.length > 0
            ? prev
            : [
                {
                  id: 'greeting_msg',
                  role: 'assistant',
                  text: getFullOpeningHindiChatGreeting(),
                  language: 'hi-IN',
                  timestamp: new Date().toISOString(),
                },
              ]
        );
        attemptEntranceSpeech(fallbackSpoken, 'hi-IN');
      });

    return () => {
      cleanupGestureListener();
    };
  }, [speak, setAssistantState]);

  const handleSendMessage = (text: string) => {
    const clean = (text || '').trim();
    if (!clean) return;
    if (/\b(open|show|view|download|get)\b.*\b(features?\s*(report|pdf|guide)|app\s*(report|features?\s*pdf))\b/i.test(clean)) {
      setFeaturesReportOpen(true);
      setMessages((prev) => [
        ...prev,
        {
          id: 'msg_user_' + Date.now(),
          role: 'user',
          text: clean,
          timestamp: new Date().toISOString(),
        },
        {
          id: 'msg_report_' + (Date.now() + 1),
          role: 'assistant',
          text: 'I opened the full **Application & Feature Report** on your screen. You can read every section right inside the app, or tap **Share / Open PDF**, **Download PDF**, or **Save via Print** at the top.',
          timestamp: new Date().toISOString(),
        },
      ]);
      return;
    }
    void handleProcessUserMessage(clean);
  };

  const handleUploadFile = (
    fileData: PreparedAttachment,
    userPrompt: string
  ) => {
    void handleProcessUserMessage(userPrompt, fileData);
  };

  const toggleHandsFree = () => {
    hasUserActedRef.current = true;
    const next = !settings.handsFree;
    setSettings((prev) => ({ ...prev, handsFree: next }));
    if (next) {
      clearPendingEndCall();
      void startListening();
    } else {
      clearPendingEndCall();
      stopListening({ force: true });
    }
  };

  const handleAvatarClick = () => {
    hasUserActedRef.current = true;
    if (assistantState === 'SPEAKING' || assistantState === 'GREETING') {
      interruptSpeaking();
      if (!isLiveSessionConnected || isMuted) {
        clearPendingEndCall();
        void startListening();
      }
    } else if (assistantState === 'LISTENING' || assistantState === 'CONNECTING') {
      clearPendingEndCall();
      stopListening({ force: true });
    } else {
      clearPendingEndCall();
      void startListening();
    }
  };

  const handleMicToggle = () => {
    hasUserActedRef.current = true;
    if (assistantState === 'LISTENING' || assistantState === 'CONNECTING') {
      clearPendingEndCall();
      stopListening();
    } else {
      clearPendingEndCall();
      void startListening();
    }
  };

  const triggerSignatureGreeting = () => {
    hasUserActedRef.current = true;
    openingTaglineSpokenRef.current = true;
    setAssistantState('GREETING');
    const spoken = openingSpeechRef.current || getFullOpeningHindiGreeting();
    void speak(spoken, 'hi-IN', () => setAssistantState('IDLE'));
  };

  // Persistent Session & Saved Study Notes Handlers
  const handleSelectSession = useCallback(
    (session: ConversationSession) => {
      hasUserActedRef.current = true;
      if (inFlightAbortRef.current) {
        inFlightAbortRef.current.abort();
        inFlightAbortRef.current = null;
      }
      interruptSpeaking();
      pausedTopicRef.current = null;
      setPausedTopic(null);
      liveTurnAccumulatedTextRef.current = '';
      liveAssistantMsgIdRef.current = null;
      const sanitized = sanitizeMessagesForPersistence(session.messages || []);
      setActiveSessionId(session.id);
      setMessages(sanitized);
      try {
        window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION_ID, session.id);
      } catch {
        // Ignore storage error
      }
    },
    [interruptSpeaking]
  );

  const handleNewSession = useCallback(() => {
    hasUserActedRef.current = true;
    if (inFlightAbortRef.current) {
      inFlightAbortRef.current.abort();
      inFlightAbortRef.current = null;
    }
    interruptSpeaking();
    pausedTopicRef.current = null;
    setPausedTopic(null);
    lastUserQuestionRef.current = '';
    liveTurnAccumulatedTextRef.current = '';
    liveAssistantMsgIdRef.current = null;
    latestActiveSessionRef.current = null;
    const newId = `conv_${Date.now()}`;
    setActiveSessionId(newId);
    try {
      window.localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION_ID, newId);
    } catch {
      // Ignore storage error
    }
    setMessages([
      {
        id: 'greeting_msg_' + Date.now(),
        role: 'assistant',
        text: getFullOpeningHindiChatGreeting(),
        language: 'hi-IN',
        timestamp: new Date().toISOString(),
      },
    ]);
  }, [interruptSpeaking]);

  const handleDeleteSession = useCallback(
    (sessionId: string) => {
      setSessions((prev) => {
        const next = prev.filter((s) => s.id !== sessionId);
        safePersistSessions(next, activeSessionId === sessionId ? '' : activeSessionId);
        return next;
      });
      if (sessionId === activeSessionId) {
        handleNewSession();
      }
      void fetch(`/api/history/${encodeURIComponent(sessionId)}?userId=default`, {
        method: 'DELETE',
      }).catch(() => {});
    },
    [activeSessionId, handleNewSession]
  );

  const handleCreateNote = useCallback(
    async (
      title: string,
      content: string,
      tags: string[],
      visualContent?: VisualContentData,
      sourceSessionTitle?: string
    ) => {
      const localFallbackNote: VoiceNote = {
        id: 'note_' + Date.now(),
        userId: 'default',
        title: title.trim() || 'Study Note',
        content: content.trim(),
        tags,
        createdAt: new Date().toISOString(),
        visualContent,
        sourceSessionTitle,
      };
      try {
        const res = await fetch('/api/notes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userId: 'default',
            title: localFallbackNote.title,
            content: localFallbackNote.content,
            tags,
            visualContent,
            sourceSessionTitle,
          }),
        });
        const data = res.ok ? await res.json() : null;
        const savedNote: VoiceNote = data?.note || localFallbackNote;
        setNotes((prev) => {
          const next = [savedNote, ...prev.filter((n) => n.id !== savedNote.id)];
          safePersistNotes(next);
          return next;
        });
      } catch {
        setNotes((prev) => {
          const next = [localFallbackNote, ...prev];
          safePersistNotes(next);
          return next;
        });
      }
    },
    []
  );

  const handleSaveMessageAsNote = useCallback(
    (message: ChatMessage) => {
      const msgIdx = messages.findIndex((m) => m.id === message.id);
      let precedingQuestion = '';
      if (msgIdx > 0) {
        for (let i = msgIdx - 1; i >= 0; i--) {
          if (messages[i].role === 'user' && messages[i].text.trim()) {
            precedingQuestion = messages[i].text.trim();
            break;
          }
        }
      }
      const noteTitle =
        message.visualContent?.title ||
        (precedingQuestion
          ? precedingQuestion.slice(0, 60)
          : message.text.slice(0, 60)) ||
        'Saved Study Note';
      const tags: string[] = ['Study'];
      if (message.visualContent?.type) {
        tags.push(message.visualContent.type.toUpperCase());
      }
      const sessionTitle = deriveSessionTitle(messages, 'Study Session');
      void handleCreateNote(
        noteTitle,
        message.text || message.visualContent?.summary || 'Saved visual study artifact',
        tags,
        message.visualContent,
        sessionTitle
      );
    },
    [messages, handleCreateNote]
  );

  const handleDeleteNote = useCallback((noteId: string) => {
    setNotes((prev) => {
      const next = prev.filter((n) => n.id !== noteId);
      safePersistNotes(next);
      return next;
    });
    void fetch(`/api/notes/${encodeURIComponent(noteId)}?userId=default`, {
      method: 'DELETE',
    }).catch(() => {});
  }, []);

  const refreshSavedTests = useCallback(() => {
    void fetch('/api/tests?userId=default')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data?.tests)) {
          setSavedTests(data.tests as SavedExamTest[]);
        }
      })
      .catch(() => {});
  }, []);

  const handleOpenSavedTest = useCallback((test: SavedExamTest) => {
    setExamStudioLaunch({
      open: true,
      view: 'test',
      test,
      title: test.title,
    });
  }, []);

  const handleDeleteSavedTest = useCallback((testId: string) => {
    setSavedTests((prev) => prev.filter((t) => t.id !== testId));
    void fetch(`/api/tests/${encodeURIComponent(testId)}?userId=default`, {
      method: 'DELETE',
    }).catch(() => {});
  }, []);

  const handleExamTestGenerated = useCallback(
    (test: SavedExamTest, introText: string, messageId?: string) => {
      refreshSavedTests();
      if (!messageId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                text: introText || m.text,
                visualContent: {
                  type: 'exam_test',
                  title: test.title,
                  examTest: test,
                },
                sourcesSummary:
                  test.searchSources && test.searchSources.length > 0
                    ? test.searchSources
                    : m.sourcesSummary,
              }
            : m
        )
      );
    },
    [refreshSavedTests]
  );

  const savedMessageIds = React.useMemo(() => {
    const ids = new Set<string>(autoSavedMessageIds);
    for (const m of messages) {
      const snippet = (m.text || '').trim();
      const visualTitle = m.visualContent?.title;
      const matched = notes.some(
        (n) =>
          (snippet && n.content.trim() === snippet) ||
          (visualTitle && n.visualContent?.title === visualTitle && n.visualContent?.type === m.visualContent?.type)
      );
      if (matched) ids.add(m.id);
    }
    return ids;
  }, [messages, notes, autoSavedMessageIds]);

  const handleExportSessionMarkdown = useCallback((session: ConversationSession) => {
    const md = sessionToMarkdown(session.title, session.messages, session.updatedAt);
    downloadMarkdownFile(session.title || 'modi-study-session', md);
  }, []);

  const handleExportSessionPdf = useCallback((session: ConversationSession) => {
    setPrintPayload({
      kind: 'session',
      title: session.title || 'Modi Study Session',
      updatedAt: session.updatedAt,
      messages: sanitizeMessagesForPersistence(session.messages || []),
    });
  }, []);

  const handleExportCurrentMarkdown = useCallback(() => {
    const title = deriveSessionTitle(messages, 'Modi Study Session');
    const md = sessionToMarkdown(title, messages, new Date().toISOString());
    downloadMarkdownFile(title, md);
  }, [messages]);

  const handleExportCurrentPdf = useCallback(() => {
    const title = deriveSessionTitle(messages, 'Modi Study Session');
    setPrintPayload({
      kind: 'session',
      title,
      updatedAt: new Date().toISOString(),
      messages: sanitizeMessagesForPersistence(messages),
    });
  }, [messages]);

  const handleExportNotesMarkdown = useCallback((list: VoiceNote[], title?: string) => {
    const md = notesToMarkdown(list, title || 'Modi Saved Study Notes');
    downloadMarkdownFile(title || 'modi-saved-study-notes', md);
  }, []);

  const handleExportNotesPdf = useCallback((list: VoiceNote[], title?: string) => {
    setPrintPayload({
      kind: 'notes',
      title: title || 'Modi Saved Study Notes',
      notes: list,
    });
  }, []);

  const avatarStageState = mapToAvatarStageState(assistantState);
  const isSpeakingNow = assistantState === 'SPEAKING' || assistantState === 'GREETING';
  const isLoadingNow = assistantState === 'PROCESSING' || assistantState === 'CONNECTING';
  const activeStyleLabel =
    DELIVERY_STYLES.find((s) => s.id === avatarConfig.deliveryStyle)?.label ?? 'Warm & Friendly';

  const latestAssistantMessage = [...messages].reverse().find((m) => m.role === 'assistant');
  const avatarReaction: AvatarReaction = (() => {
    if (assistantState === 'GREETING') return 'happy';
    if (assistantState === 'PROCESSING' || assistantState === 'CONNECTING') return 'thoughtful';
    if (!latestAssistantMessage) return 'neutral';
    if (
      latestAssistantMessage.visualContent?.type === 'diagram' ||
      latestAssistantMessage.visualContent?.type === 'math'
    ) {
      return 'thoughtful';
    }
    if (latestAssistantMessage.visualContent?.type === 'image' && latestAssistantMessage.visualContent?.status === 'completed') {
      return 'happy';
    }
    const lowerReply = (latestAssistantMessage.text || '').toLowerCase();
    if (/\b(great question|interesting|wonder|curious|guess what)\b|\?$/.test(lowerReply)) {
      return 'curious';
    }
    if (/\b(yes|exactly|definitely|sure|absolutely|happy to|glad)\b/.test(lowerReply)) {
      return 'affirm';
    }
    if (/\b(awesome|welcome|hello|namaste|namaskaram|glad|nice)\b/.test(lowerReply)) {
      return 'happy';
    }
    return 'neutral';
  })();

  const quickLanguagePresets: Array<{
    id: UserSettings['languageMode'];
    label: string;
  }> = [
    { id: 'auto', label: 'Auto' },
    { id: 'en', label: 'English' },
    { id: 'te', label: 'తెలుగు' },
    { id: 'hi', label: 'हिंदी' },
    { id: 'ta', label: 'தமிழ்' },
    { id: 'hinglish', label: 'Hinglish' },
  ];

  const statusHeadline =
    assistantState === 'LISTENING'
      ? isLiveSessionConnected
        ? 'Live Gemini Voice'
        : 'Listening'
      : assistantState === 'SPEAKING' || assistantState === 'GREETING'
        ? 'Speaking'
        : assistantState === 'PROCESSING'
          ? 'Thinking'
          : assistantState === 'CONNECTING'
            ? 'Connecting'
            : assistantState === 'ERROR'
              ? 'Mic Check Needed'
              : 'Idle · Ready';

  return (
    <>
      <div className="min-h-screen bg-[#070E1D] text-slate-100 flex flex-col selection:bg-cyan-500 selection:text-slate-950 print:hidden">
        <Header
          onOpenSettings={() => setSettingsModalOpen(true)}
          onTriggerGreeting={triggerSignatureGreeting}
          onOpenHistory={() => {
            setHistorySidebarTab('sessions');
            setHistorySidebarOpen(true);
          }}
          savedCount={sessions.length + notes.length}
          assistantState={assistantState}
        />

      <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 py-6 lg:py-8">
        <div className="grid grid-cols-1 lg:grid-cols-[440px_1fr] gap-6 items-start">
          {/* Focal Realistic Modi Talking Avatar Stage */}
          <section
            aria-labelledby="avatar-stage-title"
            className="bg-[#0D182E] border border-[#1E3356] rounded-2xl p-5 flex flex-col gap-4 lg:sticky lg:top-22"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h1
                  id="avatar-stage-title"
                  className="text-lg sm:text-xl font-semibold tracking-tight text-slate-100"
                >
                  Interactive AI Avatar
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  Modi &middot; {settings.voiceName} Voice &middot; {activeStyleLabel}
                </p>
              </div>
              <span
                aria-live="polite"
                className={`text-xs font-mono font-medium whitespace-nowrap shrink-0 ${
                  assistantState === 'LISTENING'
                    ? 'text-emerald-400'
                    : isSpeakingNow
                      ? 'text-cyan-400'
                      : isLoadingNow
                        ? 'text-amber-400'
                        : assistantState === 'ERROR'
                          ? 'text-rose-400'
                          : 'text-slate-400'
                }`}
              >
                {statusHeadline}
              </span>
            </div>

            <TalkingAvatar
              config={avatarConfig}
              assistantState={avatarStageState}
              isSpeaking={isSpeakingNow}
              isLoading={isLoadingNow}
              mouthOpenness={mouthOpenness}
              viseme={viseme}
              micLevel={audioLevel}
              activeWordIndex={activeWordIndex}
              reaction={avatarReaction}
              onTriggerSpeak={handleAvatarClick}
            />

            <button
              type="button"
              onClick={triggerSignatureGreeting}
              title="Hear Modi's Hindi greeting and opening tagline"
              className="w-full text-left rounded-xl bg-cyan-950/30 hover:bg-cyan-950/50 border border-cyan-500/25 hover:border-cyan-400/50 px-3.5 py-2 flex items-center justify-between gap-2.5 transition cursor-pointer group"
            >
              <span className="text-xs font-medium text-cyan-100 leading-snug">
                &ldquo;{getFullOpeningHindiGreeting()}&rdquo;
              </span>
              <Volume2
                className="w-3.5 h-3.5 text-cyan-400 shrink-0 group-hover:scale-110 transition-transform"
                aria-hidden="true"
              />
            </button>

            {interimTranscript && (
              <div className="rounded-xl bg-cyan-950/35 border border-cyan-500/30 px-3 py-2 text-xs text-cyan-200 italic">
                &ldquo;{interimTranscript}&rdquo;
              </div>
            )}

            {/* Quick-Switch Language Presets */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-[11px] text-slate-400">
                <span>Response Language</span>
                <span className="text-cyan-300 font-medium">
                  {quickLanguagePresets.find((p) => p.id === settings.languageMode)?.label ||
                    settings.languageMode.toUpperCase()}
                </span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5" role="group" aria-label="Quick language presets">
                {quickLanguagePresets.map((preset) => {
                  const active = (settings.languageMode || 'auto') === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleUpdateSettings({ languageMode: preset.id })}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-medium border transition cursor-pointer truncate ${
                        active
                          ? 'bg-cyan-500/20 border-cyan-400/70 text-cyan-200 shadow-sm'
                          : 'bg-[#111E37] border-[#1E3356] text-slate-400 hover:text-slate-200 hover:border-slate-600'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              {assistantState === 'LISTENING' || assistantState === 'CONNECTING' ? (
                <>
                  <button
                    type="button"
                    onClick={handleMicToggle}
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-emerald-950/60 border border-emerald-500/50 text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                  >
                    {assistantState === 'CONNECTING' ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        <span>Connecting</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{isLiveSessionConnected ? 'Mic Live' : 'Listening'}</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearPendingEndCall();
                      setWakeCooldownUntilMs(Date.now() + 2800);
                      stopListening({ force: true });
                    }}
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                  >
                    <PhoneOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>End Call</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleMicToggle}
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                  >
                    {isMuted ? (
                      <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>Live Voice</span>
                  </button>

                  {isSpeakingNow ? (
                    <button
                      type="button"
                      onClick={interruptSpeaking}
                      className="min-h-[42px] px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                    >
                      <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                      <span>Stop Voice</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={triggerSignatureGreeting}
                      title={getFullOpeningHindiChatGreeting()}
                      className="min-h-[42px] px-3 py-2 rounded-xl bg-[#12213D] hover:border-cyan-400 border border-[#1E3356] text-slate-100 text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                      <span>मेरे भारतवासियों…</span>
                    </button>
                  )}
                </>
              )}
            </div>

            {settings.wakeWordEnabled && assistantState === 'IDLE' && isWakeWordSupported && (
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#091224] border border-[#1E3356] px-3 py-2 text-[11px]">
                {isWakeListening ? (
                  <span className="text-emerald-300 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                    <span>Say &ldquo;Hey Modi&rdquo; or &ldquo;Hi Modi ji&rdquo; to start live call</span>
                  </span>
                ) : wakeNeedsMicActivation ? (
                  <button
                    type="button"
                    onClick={() => {
                      hasUserActedRef.current = true;
                      void activateWakeWord();
                    }}
                    className="w-full text-left text-cyan-300 hover:text-cyan-200 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span>Enable &ldquo;Hey Modi&rdquo; / &ldquo;Hi Modi ji&rdquo; hands-free call start</span>
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/40 shrink-0">
                      Enable
                    </span>
                  </button>
                ) : (
                  <span className="text-slate-400">
                    Hands-free wake ready (&ldquo;Hey Modi&rdquo;)
                  </span>
                )}
              </div>
            )}
          </section>

          {/* Right Column: Live Voice & Unrestricted Q&A Panel */}
          <div className="w-full flex flex-col">
            <ConversationHUD
              messages={messages}
              state={assistantState}
              interimTranscript={interimTranscript}
              audioLevel={audioLevel}
              isNoiseFilterActive={isNoiseFilterActive}
              onToggleNoiseFilter={toggleNoiseFilter}
              onSendMessage={handleSendMessage}
              onSendAttachment={handleUploadFile}
              onInterrupt={interruptSpeaking}
              onOpenUpload={() => setVisionModalOpen(true)}
              isHandsFree={settings.handsFree}
              onToggleHandsFree={toggleHandsFree}
              isMuted={isMuted}
              onToggleMute={handleMicToggle}
              onStartListening={() => {
                void startListening();
              }}
              micPermissionDenied={micPermissionDenied}
              isMicAvailable={isMicAvailable}
              userName=""
              onSpeakMessage={(txt, visual, lang) => {
                const spoken = getSpokenVoiceOverview(txt, visual);
                void speak(spoken, lang || 'en');
              }}
              pausedTopic={pausedTopic}
              onResumeTopic={() => handleSendMessage('Please continue right from where you left off.')}
              onDismissPausedTopic={() => {
                pausedTopicRef.current = null;
                setPausedTopic(null);
              }}
              onClearConversation={handleNewSession}
              onOpenHistory={() => {
                setHistorySidebarTab('sessions');
                setHistorySidebarOpen(true);
              }}
              savedSessionsCount={sessions.length}
              onSaveMessageAsNote={handleSaveMessageAsNote}
              savedMessageIds={savedMessageIds}
              onExportMarkdown={handleExportCurrentMarkdown}
              onExportPdf={handleExportCurrentPdf}
              activeVisionSession={activeVisionSession}
              visionError={visionError}
              visionVideoRef={visionVideoRef}
              isLiveVoiceConnected={isLiveSessionConnected}
              onToggleCamera={() => {
                void toggleVisionShare('camera');
              }}
              onToggleScreenShare={() => {
                void toggleVisionShare('screen');
              }}
              onStopVision={stopActiveVision}
              onDismissVisionError={() => setVisionError(null)}
              onEditImage={(instruction, source) => {
                void handleEditImageArtifact(instruction, source);
              }}
              onRefineDiagram={(instruction, diagram) => {
                void handleProcessUserMessage(instruction, undefined, {
                  type: 'diagram',
                  title: diagram.title,
                  diagramCode: diagram.diagramCode,
                });
              }}
              onSubmitClarification={(resolvedQuery, isCustomInput) => {
                if (isCustomInput) {
                  const pending = resolvePendingClarificationReply(resolvedQuery, messages);
                  if (pending.action === 'confirm' || pending.action === 'refine') {
                    void handleProcessUserMessage(pending.resolvedQuery, undefined, undefined, {
                      skipClarification: true,
                      displayText: resolvedQuery,
                    });
                    return;
                  }
                }
                void handleProcessUserMessage(resolvedQuery, undefined, undefined, {
                  skipClarification: true,
                });
              }}
              onExamTestGenerated={handleExamTestGenerated}
              onSavedTestsChanged={refreshSavedTests}
              onOpenSavedTest={handleOpenSavedTest}
              savedTestsCount={savedTests.length}
              onOpenTestStudioLibrary={() =>
                setExamStudioLaunch({
                  open: true,
                  view: savedTests.length > 0 ? 'library' : 'setup',
                })
              }
              onOpenExamStudio={(view, payload) =>
                setExamStudioLaunch({
                  open: true,
                  view,
                  setup: payload.setup,
                  test: payload.test,
                  title: payload.title,
                  sourceMessageId: payload.messageId,
                })
              }
            />
          </div>
        </div>
      </main>

      <ExamStudioPage
        launch={examStudioLaunch}
        savedTests={savedTests}
        onClose={() => setExamStudioLaunch((prev) => ({ ...prev, open: false }))}
        onTestGenerated={handleExamTestGenerated}
        onSavedTestsChanged={refreshSavedTests}
        onDeleteSavedTest={handleDeleteSavedTest}
      />

      <SessionHistorySidebar
        isOpen={historySidebarOpen}
        initialTab={historySidebarTab}
        onClose={() => setHistorySidebarOpen(false)}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        onNewSession={handleNewSession}
        onDeleteSession={handleDeleteSession}
        onExportSessionMarkdown={handleExportSessionMarkdown}
        onExportSessionPdf={handleExportSessionPdf}
        notes={notes}
        onCreateNote={(title, content, tags) => handleCreateNote(title, content, tags)}
        onDeleteNote={handleDeleteNote}
        onExportNotesMarkdown={handleExportNotesMarkdown}
        onExportNotesPdf={handleExportNotesPdf}
        savedTests={savedTests}
        onOpenSavedTest={handleOpenSavedTest}
        onDeleteSavedTest={handleDeleteSavedTest}
        onOpenFeaturesReport={() => {
          setHistorySidebarOpen(false);
          setFeaturesReportOpen(true);
        }}
      />

      <SettingsModal
        isOpen={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        isDemoMode={isDemoMode}
        onOpenFeaturesReport={() => {
          setSettingsModalOpen(false);
          setFeaturesReportOpen(true);
        }}
      />

      <DocumentVisionModal
        isOpen={visionModalOpen}
        onClose={() => setVisionModalOpen(false)}
        onSubmitFile={handleUploadFile}
      />
      </div>

      <PrintStudyNotesView payload={printPayload} onDone={() => setPrintPayload(null)} />
      <FeaturesReportModal
        isOpen={featuresReportOpen}
        onClose={() => setFeaturesReportOpen(false)}
      />
    </>
  );
}
