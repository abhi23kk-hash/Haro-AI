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
import { SettingsModal } from './components/settings/SettingsModal';
import { DocumentVisionModal } from './components/assistant/DocumentVisionModal';
import { useVoiceEngine, type SpeechInterruptedInfo } from './hooks/useVoiceEngine';
import { getSpokenVoiceOverview } from './utils/speechSanitizer';
import { extractVisualContentFromText } from './utils/visualContentParser';
import { detectImageGenerationIntent } from './utils/imageIntent';
import { AVATAR_PRESETS, DELIVERY_STYLES } from './data/avatarPresets';
import type {
  AssistantState as AvatarStageState,
  AvatarConfig,
  AvatarReaction,
  VoiceName,
} from './types/avatar';
import {
  ChatMessage,
  UserSettings,
  DEFAULT_USER_SETTINGS,
  AssistantState,
  VisualContentData,
  InterruptedSpeechContext,
} from './types';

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
  const [avatarConfig, setAvatarConfig] = useState<AvatarConfig>(AVATAR_PRESETS[0]);
  const [settings, setSettings] = useState<UserSettings>({
    ...DEFAULT_USER_SETTINGS,
    voiceName: AVATAR_PRESETS[0].voiceName,
  });
  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);

  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [visionModalOpen, setVisionModalOpen] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pausedTopic, setPausedTopic] = useState<InterruptedSpeechContext | null>(null);
  const pausedTopicRef = useRef<InterruptedSpeechContext | null>(null);
  const lastUserQuestionRef = useRef<string>('');
  const hasGreetedRef = useRef(false);
  const hasUserActedRef = useRef(false);
  const inFlightAbortRef = useRef<AbortController | null>(null);
  const handleProcessUserMessageRef = useRef<
    (text: string, attachment?: { name: string; mimeType: string; data: string }) => Promise<void>
  >(async () => {});
  const liveAssistantMsgIdRef = useRef<string | null>(null);
  const liveTurnAccumulatedTextRef = useRef<string>('');

  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        if (data.demoMode) setIsDemoMode(true);
      })
      .catch(() => setIsDemoMode(true));
  }, []);

  const handleUserSpeechFinal = useCallback((transcript: string) => {
    const clean = (transcript || '').trim();
    if (!clean) return;
    void handleProcessUserMessageRef.current(clean);
  }, []);

  const handleUserInterrupted = useCallback(() => {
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
  }, []);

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
      const visualData: VisualContentData = {
        type: args.type || 'code',
        title: args.title,
        code: args.code,
        diagramCode: args.diagramCode,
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
    } else if (name === 'generateImage' && args) {
      const visualData: VisualContentData = {
        type: 'image',
        title: args.title || 'Generated Image',
        prompt: args.prompt || '',
        imageUrl: args.imageUrl,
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
    } else if (name === 'clearConversation') {
      pausedTopicRef.current = null;
      setPausedTopic(null);
      lastUserQuestionRef.current = '';
      liveTurnAccumulatedTextRef.current = '';
      liveAssistantMsgIdRef.current = null;
      setMessages([]);
    }
  }, []);

  const handleUserLiveTranscript = useCallback((text: string) => {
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
  }, []);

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
          ? extractVisualContentFromText(fullText).visualContent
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
      const extracted = extractVisualContentFromText(text).visualContent;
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

  const handleAssistantTurnComplete = useCallback(() => {
    const targetId = liveAssistantMsgIdRef.current;
    if (targetId && !liveTurnAccumulatedTextRef.current.trim()) {
      return;
    }
    if (targetId) {
      setMessages((prev) =>
        prev.map((m) => (m.id === targetId ? { ...m, isStreaming: false } : m))
      );
    }
    liveTurnAccumulatedTextRef.current = '';
    liveAssistantMsgIdRef.current = null;
  }, []);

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
    micPermissionDenied,
    isMicAvailable,
    isNoiseFilterActive,
    toggleNoiseFilter,
  } = voiceEngine;

  const handleUpdateSettings = useCallback((patch: Partial<UserSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    if (patch.voiceName) {
      setAvatarConfig((prev) => ({ ...prev, voiceName: patch.voiceName as VoiceName }));
    }
  }, []);

  // Unrestricted general-purpose Q&A message processor
  const handleProcessUserMessage = async (
    text: string,
    attachment?: { name: string; mimeType: string; data: string }
  ) => {
    if (!text.trim() && !attachment) return;
    hasUserActedRef.current = true;

    if (!attachment) {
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
          text: text.trim(),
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
                        error: errReason,
                      },
                    }
                  : m
              )
            );
            void speak("I couldn't generate the image right now.", 'en');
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
      text: text.trim() || (attachment ? `Uploaded ${attachment.name}` : ''),
      timestamp: new Date().toISOString(),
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
                followUps,
                visualContent: resolvedVisual,
                isStreaming: false,
              }
            : m
        )
      );

      const spokenResponse = getSpokenVoiceOverview(cleanText, resolvedVisual);
      void speak(spokenResponse, detectedLang);
    };

    try {
      const historyPayload = messages
        .filter((m) => m.id !== 'greeting_msg' && m.text.trim())
        .map((m) => ({
          role: m.role,
          text: m.text,
        }));

      if (!attachment) {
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
        interruptedContext: activeInterruptedContext || undefined,
      };
      if (attachment) {
        if (attachment.mimeType.startsWith('image/')) {
          bodyPayload.imageAttachment = {
            mimeType: attachment.mimeType,
            data: attachment.data,
          };
        } else {
          bodyPayload.documentAttachment = {
            fileName: attachment.name,
            mimeType: attachment.mimeType,
            content: attachment.data,
          };
        }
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

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });

          const events = sseBuffer.split('\n\n');
          sseBuffer = events.pop() || '';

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
      const data = res.ok ? await res.json() : {};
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

  // Clean general greeting on first load
  useEffect(() => {
    if (hasGreetedRef.current) return;
    hasGreetedRef.current = true;
    const hour = new Date().getHours();
    fetch(`/api/greeting?hour=${hour}`)
      .then((res) => res.json())
      .then((data) => {
        if (hasUserActedRef.current) return;
        const greetingText = data.greeting || 'Hello! How are you? Ask me anything.';
        setMessages((prev) =>
          prev.length > 0
            ? prev
            : [
                {
                  id: 'greeting_msg',
                  role: 'assistant',
                  text: greetingText,
                  timestamp: new Date().toISOString(),
                },
              ]
        );
        setAssistantState('GREETING');
        void speak(greetingText, 'en', () => setAssistantState('IDLE'));
        setTimeout(() => {
          setAssistantState((s) => (s === 'GREETING' ? 'IDLE' : s));
        }, 2500);
      })
      .catch(() => {
        if (hasUserActedRef.current) return;
        setMessages((prev) =>
          prev.length > 0
            ? prev
            : [
                {
                  id: 'greeting_msg',
                  role: 'assistant',
                  text: 'Hello! How are you? Ask me anything.',
                  timestamp: new Date().toISOString(),
                },
              ]
        );
      });
  }, [speak, setAssistantState]);

  const handleSendMessage = (text: string) => {
    const clean = (text || '').trim();
    if (!clean) return;
    void handleProcessUserMessage(clean);
  };

  const handleUploadFile = (
    fileData: { name: string; mimeType: string; data: string; previewUrl: string },
    userPrompt: string
  ) => {
    void handleProcessUserMessage(userPrompt, fileData);
  };

  const toggleHandsFree = () => {
    hasUserActedRef.current = true;
    const next = !settings.handsFree;
    setSettings((prev) => ({ ...prev, handsFree: next }));
    if (next) {
      void startListening();
    } else {
      stopListening();
    }
  };

  const handleAvatarClick = () => {
    hasUserActedRef.current = true;
    if (assistantState === 'SPEAKING' || assistantState === 'GREETING') {
      interruptSpeaking();
      if (!isLiveSessionConnected || isMuted) {
        void startListening();
      }
    } else if (assistantState === 'LISTENING' || assistantState === 'CONNECTING') {
      stopListening();
    } else {
      void startListening();
    }
  };

  const handleMicToggle = () => {
    hasUserActedRef.current = true;
    if (assistantState === 'LISTENING' || assistantState === 'CONNECTING') {
      stopListening();
    } else {
      void startListening();
    }
  };

  const triggerSignatureGreeting = () => {
    hasUserActedRef.current = true;
    void speak('How are you?', 'en');
  };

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
    <div className="min-h-screen bg-[#070E1D] text-slate-100 flex flex-col selection:bg-cyan-500 selection:text-slate-950">
      <Header
        onOpenSettings={() => setSettingsModalOpen(true)}
        onTriggerGreeting={triggerSignatureGreeting}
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
                    onClick={stopListening}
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
                      className="min-h-[42px] px-3 py-2 rounded-xl bg-[#12213D] hover:border-cyan-400 border border-[#1E3356] text-slate-100 text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                      <span>Say &ldquo;How are you?&rdquo;</span>
                    </button>
                  )}
                </>
              )}
            </div>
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
              onClearConversation={() => {
                pausedTopicRef.current = null;
                setPausedTopic(null);
                lastUserQuestionRef.current = '';
                liveTurnAccumulatedTextRef.current = '';
                liveAssistantMsgIdRef.current = null;
                interruptSpeaking();
                setMessages([
                  {
                    id: 'greeting_msg_' + Date.now(),
                    role: 'assistant',
                    text: 'Fresh conversation started! What would you like to explore?',
                    timestamp: new Date().toISOString(),
                  },
                ]);
              }}
            />
          </div>
        </div>
      </main>

      <SettingsModal
        isOpen={settingsModalOpen}
        onClose={() => setSettingsModalOpen(false)}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        isDemoMode={isDemoMode}
      />

      <DocumentVisionModal
        isOpen={visionModalOpen}
        onClose={() => setVisionModalOpen(false)}
        onSubmitFile={handleUploadFile}
      />
    </div>
  );
}
