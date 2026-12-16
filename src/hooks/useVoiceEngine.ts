import { useState, useEffect, useRef, useCallback } from 'react';
import { AssistantState, UserSettings, InterruptedSpeechContext } from '../types.ts';
import type { Viseme } from '../types/avatar.ts';
import { playAssistantChime } from '../utils/assistantAudio.ts';
import { prepareTextForSpeech } from '../utils/speechSanitizer.ts';
import { analyzeAudioViseme, textToVisemeSequence } from '../utils/visemeAnalyzer.ts';
import { detectEndCallIntent, detectInterruptCue } from '../utils/voiceCommands.ts';
import {
  SharedAudioOutputEngine,
  LiveAudioPlayer,
  stopAllAudioGlobally,
  registerActiveBufferSource,
  registerActiveHtmlAudio,
} from '../lib/voice/audioPlayback.ts';
import { LiveAudioCapture } from '../lib/voice/audioCapture.ts';
import {
  acquireMicrophoneStream,
  queryMicrophonePermission,
  getCachedPermissionStatus,
  releaseMicrophoneStream,
} from '../lib/voice/permissions.ts';

const activeUtterances = new Set<SpeechSynthesisUtterance>();
let activeGlobalLiveWs: WebSocket | null = null;

function closeGlobalLiveWs(except?: WebSocket) {
  if (activeGlobalLiveWs && activeGlobalLiveWs !== except) {
    try {
      activeGlobalLiveWs.onopen = null;
      activeGlobalLiveWs.onmessage = null;
      activeGlobalLiveWs.onerror = null;
      activeGlobalLiveWs.onclose = null;
      if (
        activeGlobalLiveWs.readyState === WebSocket.OPEN ||
        activeGlobalLiveWs.readyState === WebSocket.CONNECTING
      ) {
        activeGlobalLiveWs.close();
      }
    } catch {}
    activeGlobalLiveWs = null;
  }
}

export interface SpeechInterruptedInfo {
  fullText: string;
  spokenSoFar: string;
  remainingText: string;
}

interface UseVoiceEngineProps {
  settings: UserSettings;
  userId?: string;
  avatarName?: string;
  deliveryStyle?: string;
  onUserSpeechFinal: (transcript: string) => void;
  onUserLiveTranscript?: (transcript: string) => void;
  onUserInterrupted?: () => void;
  onSpeechInterrupted?: (info: SpeechInterruptedInfo) => void;
  onToolCall?: (name: string, args: unknown) => void;
  onAssistantTranscript?: (text: string) => void;
  onAssistantTurnComplete?: () => void;
  onLivePlaybackStateChange?: (isPlaying: boolean) => void;
  isHandsFreeActive: boolean;
}

export function useVoiceEngine({
  settings,
  userId = 'default',
  avatarName = 'Modi',
  deliveryStyle = 'warm',
  onUserSpeechFinal,
  onUserLiveTranscript,
  onUserInterrupted,
  onSpeechInterrupted,
  onToolCall,
  onAssistantTranscript,
  onAssistantTurnComplete,
  onLivePlaybackStateChange,
  isHandsFreeActive,
}: UseVoiceEngineProps) {
  const [state, setState] = useState<AssistantState>('IDLE');
  const [interimTranscript, setInterimTranscript] = useState<string>('');
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [isMicAvailable, setIsMicAvailable] = useState<boolean>(true);
  const [micPermissionDenied, setMicPermissionDenied] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isNoiseFilterActive, setIsNoiseFilterActive] = useState<boolean>(true);
  const [isLiveSessionConnected, setIsLiveSessionConnected] = useState<boolean>(false);

  // Real-time 60fps Avatar Lip-Sync state (Modi + Classic)
  const [mouthOpenness, setMouthOpenness] = useState<number>(0);
  const [viseme, setViseme] = useState<Viseme>('rest');
  const [activeWordIndex, setActiveWordIndex] = useState<number>(0);

  const liveWsRef = useRef<WebSocket | null>(null);
  const livePlayerRef = useRef<LiveAudioPlayer | null>(null);
  const isLiveModeRef = useRef<boolean>(false);
  const liveInputTranscriptRef = useRef<string>('');
  const liveTurnHasCommittedInputRef = useRef<boolean>(false);
  const liveReconnectAttemptsRef = useRef<number>(0);
  const liveReconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveConnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveHasConnectedRef = useRef<boolean>(false);
  const liveUnavailableUntilRef = useRef<number>(0);
  const liveConnectResolversRef = useRef<Array<(ok: boolean) => void>>([]);
  const liveEndCallSilenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAssistantSpeakingActivityRef = useRef<number>(0);
  const interruptCueHoldUntilRef = useRef<number>(0);

  const recognitionRef = useRef<any>(null);
  const audioCaptureRef = useRef<LiveAudioCapture | null>(null);
  const bargeInCaptureRef = useRef<LiveAudioCapture | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const isListeningRef = useRef<boolean>(false);
  const voiceConversationActiveRef = useRef<boolean>(false);
  const listeningSessionIdRef = useRef<number>(0);
  const isSpeakingLocalRef = useRef<boolean>(false);
  const hasUserInteractedRef = useRef<boolean>(false);

  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const vadCheckTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const speechKeepaliveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recognitionRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const accumulatedTranscriptRef = useRef<string>('');
  const latestTranscriptRef = useRef<string>('');

  const hasVoiceSpokenRef = useRef<boolean>(false);
  const speechStartTimeRef = useRef<number>(0);
  const lastVoiceDetectedTimeRef = useRef<number>(0);
  const isTranscribingRef = useRef<boolean>(false);
  const transcribeCooldownUntilRef = useRef<number>(0);
  const ttsCooldownUntilRef = useRef<number>(0);

  const speakInvocationIdRef = useRef<number>(0);
  const isInterruptedTurnRef = useRef<boolean>(false);
  const interruptedUntilRef = useRef<number>(0);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeBufferSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const activeSpeechMetaRef = useRef<{
    fullText: string;
    chunks: string[];
    currentChunkIdx: number;
    hasStartedPlaying: boolean;
  } | null>(null);

  // Lip-sync animation refs
  const lipSyncRafRef = useRef<number | null>(null);
  const prevOpenRef = useRef<number>(0);
  const prevVisemeRef = useRef<Viseme>('rest');
  const timeDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const freqDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const browserSpeechTextRef = useRef<string>('');
  const browserSpeechPlayingRef = useRef<boolean>(false);

  const onUserInterruptedRef = useRef(onUserInterrupted);
  const onSpeechInterruptedRef = useRef(onSpeechInterrupted);
  const onToolCallRef = useRef(onToolCall);
  const onAssistantTranscriptRef = useRef(onAssistantTranscript);
  const onAssistantTurnCompleteRef = useRef(onAssistantTurnComplete);
  const onLivePlaybackStateChangeRef = useRef(onLivePlaybackStateChange);
  const onUserSpeechFinalRef = useRef(onUserSpeechFinal);
  const onUserLiveTranscriptRef = useRef(onUserLiveTranscript);
  const isHandsFreeRef = useRef(isHandsFreeActive);
  const settingsRef = useRef(settings);
  const avatarNameRef = useRef(avatarName);
  const deliveryStyleRef = useRef(deliveryStyle);

  useEffect(() => {
    onUserInterruptedRef.current = onUserInterrupted;
    onSpeechInterruptedRef.current = onSpeechInterrupted;
    onToolCallRef.current = onToolCall;
    onAssistantTranscriptRef.current = onAssistantTranscript;
    onAssistantTurnCompleteRef.current = onAssistantTurnComplete;
    onLivePlaybackStateChangeRef.current = onLivePlaybackStateChange;
    onUserSpeechFinalRef.current = onUserSpeechFinal;
    onUserLiveTranscriptRef.current = onUserLiveTranscript;
    isHandsFreeRef.current = isHandsFreeActive;
    settingsRef.current = settings;
    avatarNameRef.current = avatarName;
    deliveryStyleRef.current = deliveryStyle;
  });

  // Real-time 60fps lip-sync loop whenever assistant is in SPEAKING state
  useEffect(() => {
    if (state !== 'SPEAKING') {
      if (lipSyncRafRef.current !== null) {
        cancelAnimationFrame(lipSyncRafRef.current);
        lipSyncRafRef.current = null;
      }
      prevOpenRef.current = 0;
      prevVisemeRef.current = 'rest';
      setMouthOpenness(0);
      setViseme('rest');
      setActiveWordIndex(0);
      return;
    }

    const startTime = performance.now();
    const tick = (now: number) => {
      if (browserSpeechPlayingRef.current) {
        const seq = textToVisemeSequence(browserSpeechTextRef.current || 'Hello there');
        const elapsed = (now - startTime) / 1000;
        const idx = Math.floor(elapsed * 11 * (settingsRef.current.voiceSpeed || 1)) % seq.length;
        const v = seq[idx] ?? 'A';
        const pulse = Math.abs(Math.sin(elapsed * 14));
        const open = v === 'rest' || v === 'M' ? 0.05 : v === 'F' || v === 'V' ? 0.3 + pulse * 0.16 : 0.36 + pulse * 0.5;
        prevOpenRef.current = open;
        prevVisemeRef.current = v;
        setMouthOpenness(open);
        setViseme(v);
      } else {
        const engine = SharedAudioOutputEngine.getInstance();
        const analyser = engine.getAnalyserNode();
        if (analyser) {
          if (!timeDataRef.current || timeDataRef.current.length !== analyser.fftSize) {
            timeDataRef.current = new Uint8Array(new ArrayBuffer(analyser.fftSize));
          }
          if (!freqDataRef.current || freqDataRef.current.length !== analyser.frequencyBinCount) {
            freqDataRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
          }
          const reading = analyzeAudioViseme(
            analyser,
            engine.getSampleRate(),
            timeDataRef.current,
            freqDataRef.current,
            prevOpenRef.current,
            prevVisemeRef.current
          );
          prevOpenRef.current = reading.openness;
          prevVisemeRef.current = reading.viseme;
          setMouthOpenness(reading.openness);
          setViseme(reading.viseme);
        } else {
          const elapsed = (now - startTime) / 1000;
          const pulse = 0.25 + Math.abs(Math.sin(elapsed * 12)) * 0.45;
          setMouthOpenness(pulse);
          setViseme('A');
        }
      }
      lipSyncRafRef.current = requestAnimationFrame(tick);
    };

    lipSyncRafRef.current = requestAnimationFrame(tick);
    return () => {
      if (lipSyncRafRef.current !== null) {
        cancelAnimationFrame(lipSyncRafRef.current);
        lipSyncRafRef.current = null;
      }
    };
  }, [state]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const unlock = () => {
      hasUserInteractedRef.current = true;
      SharedAudioOutputEngine.getInstance().resume().catch(() => {});
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      const onVoicesChanged = () => {
        window.speechSynthesis.getVoices();
      };
      window.speechSynthesis.onvoiceschanged = onVoicesChanged;
      return () => {
        window.speechSynthesis.onvoiceschanged = null;
      };
    }
  }, []);

  useEffect(() => {
    queryMicrophonePermission()
      .then((status) => {
        if (status === 'granted') {
          setMicPermissionDenied(false);
        } else if (status === 'denied') {
          setMicPermissionDenied(true);
        }
      })
      .catch(() => {});
  }, []);

  const resolveLiveConnectWaiters = useCallback((ok: boolean) => {
    const waiters = liveConnectResolversRef.current.splice(0);
    for (const resolve of waiters) {
      try {
        resolve(ok);
      } catch {}
    }
  }, []);

  const stopLiveSession = useCallback(() => {
    isLiveModeRef.current = false;
    liveHasConnectedRef.current = false;
    liveReconnectAttemptsRef.current = 0;
    setIsLiveSessionConnected(false);
    liveInputTranscriptRef.current = '';
    liveTurnHasCommittedInputRef.current = false;
    resolveLiveConnectWaiters(false);

    if (liveEndCallSilenceTimerRef.current) {
      clearTimeout(liveEndCallSilenceTimerRef.current);
      liveEndCallSilenceTimerRef.current = null;
    }
    if (liveReconnectTimerRef.current) {
      clearTimeout(liveReconnectTimerRef.current);
      liveReconnectTimerRef.current = null;
    }
    if (liveConnectTimeoutRef.current) {
      clearTimeout(liveConnectTimeoutRef.current);
      liveConnectTimeoutRef.current = null;
    }
    if (livePlayerRef.current) {
      try {
        livePlayerRef.current.close();
      } catch {}
      livePlayerRef.current = null;
    }
    if (liveWsRef.current) {
      try {
        liveWsRef.current.onopen = null;
        liveWsRef.current.onmessage = null;
        liveWsRef.current.onerror = null;
        liveWsRef.current.onclose = null;
        if (
          liveWsRef.current.readyState === WebSocket.OPEN ||
          liveWsRef.current.readyState === WebSocket.CONNECTING
        ) {
          liveWsRef.current.close();
        }
      } catch {}
      liveWsRef.current = null;
    }
    closeGlobalLiveWs();
  }, [resolveLiveConnectWaiters]);

  const stopBargeInCapture = useCallback(() => {
    if (bargeInCaptureRef.current) {
      bargeInCaptureRef.current.stop();
      bargeInCaptureRef.current = null;
    }
  }, []);

  const emitInterruptedProgress = useCallback(() => {
    const meta = activeSpeechMetaRef.current;
    activeSpeechMetaRef.current = null;
    if (!meta || !meta.hasStartedPlaying || meta.chunks.length === 0) return;

    const spokenChunks = meta.chunks.slice(0, meta.currentChunkIdx + 1);
    const remainingChunks = meta.chunks.slice(meta.currentChunkIdx + 1);
    const remainingText = remainingChunks.join(' ').trim();
    if (!remainingText || remainingText.length < 20) return;

    const spokenSoFar = spokenChunks.join(' ').trim();
    onSpeechInterruptedRef.current?.({
      fullText: meta.fullText,
      spokenSoFar,
      remainingText,
    });
  }, []);

  const stopLocalSpeechAudio = useCallback(
    (invalidateInvocation = true) => {
      if (invalidateInvocation) {
        speakInvocationIdRef.current += 1;
      }
      isSpeakingLocalRef.current = false;
      browserSpeechPlayingRef.current = false;
      activeSpeechMetaRef.current = null;
      stopBargeInCapture();

      if (speechKeepaliveRef.current) {
        clearInterval(speechKeepaliveRef.current);
        speechKeepaliveRef.current = null;
      }
      registerActiveBufferSource(null);
      activeBufferSourceRef.current = null;
      registerActiveHtmlAudio(null);
      activeAudioRef.current = null;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {}
      }
      activeUtterances.clear();
    },
    [stopBargeInCapture]
  );

  const stopAudioCapture = useCallback(() => {
    if (vadCheckTimerRef.current) {
      clearInterval(vadCheckTimerRef.current);
      vadCheckTimerRef.current = null;
    }
    if (mediaRecorderRef.current) {
      try {
        if (mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {}
      mediaRecorderRef.current = null;
    }
    audioChunksRef.current = [];
    if (audioCaptureRef.current) {
      audioCaptureRef.current.stop();
      audioCaptureRef.current = null;
    }
    stopBargeInCapture();
    setAudioLevel(0);
  }, [stopBargeInCapture]);

  const stopRecognition = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (recognitionRestartTimerRef.current) {
      clearTimeout(recognitionRestartTimerRef.current);
      recognitionRestartTimerRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {}
      recognitionRef.current = null;
    }
  }, []);

  const finalizeUserSpeech = useCallback(
    (spokenText: string) => {
      if (!isListeningRef.current) return;
      if (silenceTimerRef.current) {
        clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = null;
      }
      if (vadCheckTimerRef.current) {
        clearInterval(vadCheckTimerRef.current);
        vadCheckTimerRef.current = null;
      }
      const clean = spokenText.trim();
      if (!clean) return;

      listeningSessionIdRef.current += 1;
      isListeningRef.current = false;
      hasVoiceSpokenRef.current = false;
      speechStartTimeRef.current = 0;
      lastVoiceDetectedTimeRef.current = 0;
      isTranscribingRef.current = false;
      accumulatedTranscriptRef.current = '';
      latestTranscriptRef.current = '';
      setInterimTranscript('');

      stopRecognition();
      stopAudioCapture();
      stopLiveSession();
      setState('PROCESSING');
      playAssistantChime('complete');
      onUserSpeechFinalRef.current?.(clean);
    },
    [stopAudioCapture, stopLiveSession, stopRecognition]
  );

  const processServerAudioTranscription = useCallback(
    async (_stream: MediaStream) => {
      const sessionId = listeningSessionIdRef.current;
      if (isTranscribingRef.current || !isListeningRef.current || isLiveModeRef.current) return;
      if (latestTranscriptRef.current.trim() || accumulatedTranscriptRef.current.trim()) return;
      if (Date.now() < transcribeCooldownUntilRef.current) {
        hasVoiceSpokenRef.current = false;
        speechStartTimeRef.current = 0;
        lastVoiceDetectedTimeRef.current = 0;
        audioCaptureRef.current?.clearRecordedAudio();
        audioChunksRef.current = [];
        return;
      }

      const hasAudioCapture = Boolean(audioCaptureRef.current);
      let wavBase64: string | null = null;
      try {
        wavBase64 = audioCaptureRef.current?.getRecordedWavBase64() || null;
      } catch {}

      const hasChunks = !hasAudioCapture && audioChunksRef.current.length > 0;
      if (!wavBase64 && !hasChunks) {
        hasVoiceSpokenRef.current = false;
        speechStartTimeRef.current = 0;
        lastVoiceDetectedTimeRef.current = 0;
        audioChunksRef.current = [];
        return;
      }

      isTranscribingRef.current = true;
      hasVoiceSpokenRef.current = false;
      speechStartTimeRef.current = 0;
      lastVoiceDetectedTimeRef.current = 0;
      setState('PROCESSING');
      setInterimTranscript('Processing your speech...');

      let audioPayload: { audio: string; mimeType: string } | null = null;
      if (wavBase64 && wavBase64.length > 2000) {
        audioPayload = { audio: wavBase64, mimeType: 'audio/wav' };
        audioCaptureRef.current?.clearRecordedAudio();
        audioChunksRef.current = [];
      } else if (hasChunks) {
        const chunks = [...audioChunksRef.current];
        audioChunksRef.current = [];
        const rawMimeType = mediaRecorderRef.current?.mimeType || 'audio/webm';
        const cleanMimeType = rawMimeType.split(';')[0].trim() || 'audio/webm';
        const blob = new Blob(chunks, { type: rawMimeType });
        if (blob.size >= 1500) {
          try {
            const rawResult = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(reader.result as string);
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            });
            const base64Audio = rawResult.includes(',') ? rawResult.split(',')[1] : rawResult;
            audioPayload = { audio: base64Audio, mimeType: cleanMimeType };
          } catch {}
        }
      }

      if (!audioPayload || !audioPayload.audio) {
        isTranscribingRef.current = false;
        if (isListeningRef.current) {
          setState('LISTENING');
          setInterimTranscript('');
        } else {
          setState('IDLE');
        }
        return;
      }

      try {
        const res = await fetch('/api/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(audioPayload),
        });
        const data = await res.json();
        const transcribed = (data.text || '').trim();

        if (res.status === 429 || data.quotaExceeded) {
          transcribeCooldownUntilRef.current = Date.now() + 2 * 60 * 1000;
        }

        if (
          listeningSessionIdRef.current !== sessionId ||
          !isListeningRef.current ||
          isLiveModeRef.current ||
          latestTranscriptRef.current.trim()
        ) {
          isTranscribingRef.current = false;
          return;
        }

        if (transcribed && transcribed.length > 1) {
          finalizeUserSpeech(transcribed);
        } else {
          isTranscribingRef.current = false;
          if (isListeningRef.current) {
            setState('LISTENING');
            setInterimTranscript('');
            audioCaptureRef.current?.clearRecordedAudio();
            audioChunksRef.current = [];
          } else {
            setState('IDLE');
          }
        }
      } catch {
        isTranscribingRef.current = false;
        if (listeningSessionIdRef.current === sessionId && isListeningRef.current) {
          setState('LISTENING');
          setInterimTranscript('');
        } else if (listeningSessionIdRef.current === sessionId) {
          setState('IDLE');
        }
      }
    },
    [finalizeUserSpeech]
  );

  const startFallbackRecognition = useCallback(
    (stream: MediaStream) => {
      if (!isListeningRef.current || isLiveModeRef.current) return;

      if (typeof MediaRecorder !== 'undefined' && !mediaRecorderRef.current) {
        try {
          let mimeType = '';
          if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) {
            mimeType = 'audio/webm;codecs=opus';
          } else if (MediaRecorder.isTypeSupported('audio/webm')) {
            mimeType = 'audio/webm';
          } else if (MediaRecorder.isTypeSupported('audio/mp4')) {
            mimeType = 'audio/mp4';
          }
          const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
          audioChunksRef.current = [];
          recorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) {
              audioChunksRef.current.push(e.data);
              if (audioChunksRef.current.length > 60) {
                audioChunksRef.current = [audioChunksRef.current[0], ...audioChunksRef.current.slice(-59)];
              }
            }
          };
          recorder.start(250);
          mediaRecorderRef.current = recorder;
        } catch {}
      }

      const SpeechRecAPI =
        typeof window !== 'undefined'
          ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
          : null;

      if (SpeechRecAPI && !recognitionRef.current) {
        try {
          const recognition = new SpeechRecAPI();
          recognition.continuous = true;
          recognition.interimResults = true;
          recognition.maxAlternatives = 1;
          const langMap: Record<string, string> = {
            te: 'te-IN',
            hi: 'hi-IN',
            ta: 'ta-IN',
            kn: 'kn-IN',
            ml: 'ml-IN',
            mr: 'mr-IN',
            bn: 'bn-IN',
            en: 'en-US',
          };
          const activeSettings = settingsRef.current;
          recognition.lang =
            activeSettings.languageMode && activeSettings.languageMode !== 'auto'
              ? langMap[activeSettings.languageMode] || 'en-US'
              : 'en-US';

          recognition.onresult = (event: any) => {
            if (!isListeningRef.current || isLiveModeRef.current) return;
            let interim = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
              const t = event.results[i][0].transcript;
              if (event.results[i].isFinal) {
                accumulatedTranscriptRef.current = `${accumulatedTranscriptRef.current} ${t}`.trim();
              } else {
                interim += t;
              }
            }
            const combined = `${accumulatedTranscriptRef.current} ${interim}`.trim();
            if (combined) {
              latestTranscriptRef.current = combined;
              setInterimTranscript(combined);
              if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
              silenceTimerRef.current = setTimeout(() => {
                if (isListeningRef.current && latestTranscriptRef.current) {
                  finalizeUserSpeech(latestTranscriptRef.current);
                }
              }, 1150);
            }
          };

          recognition.onerror = () => {};
          recognition.onend = () => {
            if (isListeningRef.current && !isLiveModeRef.current) {
              if (latestTranscriptRef.current) {
                finalizeUserSpeech(latestTranscriptRef.current);
              } else {
                recognitionRestartTimerRef.current = setTimeout(() => {
                  try {
                    recognition.start();
                  } catch {}
                }, 250);
              }
            }
          };

          recognition.start();
          recognitionRef.current = recognition;
        } catch {}
      }

      if (vadCheckTimerRef.current) clearInterval(vadCheckTimerRef.current);
      vadCheckTimerRef.current = setInterval(() => {
        if (!isListeningRef.current || isLiveModeRef.current || isTranscribingRef.current) return;
        if (
          hasVoiceSpokenRef.current &&
          !latestTranscriptRef.current &&
          !accumulatedTranscriptRef.current &&
          lastVoiceDetectedTimeRef.current > 0 &&
          Date.now() - lastVoiceDetectedTimeRef.current > 1350 &&
          Date.now() - speechStartTimeRef.current > 450
        ) {
          processServerAudioTranscription(stream);
        }
      }, 250);
    },
    [finalizeUserSpeech, processServerAudioTranscription]
  );

  const startListening = useCallback(
    async (options?: {
      allowNoMic?: boolean;
      suppressWakeChime?: boolean;
      enableMic?: boolean;
    }): Promise<boolean> => {
      const allowNoMic = Boolean(options?.allowNoMic);
      const suppressWakeChime = Boolean(options?.suppressWakeChime);
      const enableMic = options?.enableMic !== false;
      const sessionId = ++listeningSessionIdRef.current;
      hasUserInteractedRef.current = true;
      voiceConversationActiveRef.current = enableMic;
      emitInterruptedProgress();
      stopLocalSpeechAudio(true);
      stopAllAudioGlobally();
      isInterruptedTurnRef.current = false;
      setIsMuted(!enableMic);

      stopRecognition();
      stopAudioCapture();
      stopLiveSession();

      isListeningRef.current = true;
      hasVoiceSpokenRef.current = false;
      speechStartTimeRef.current = 0;
      lastVoiceDetectedTimeRef.current = 0;
      isTranscribingRef.current = false;
      accumulatedTranscriptRef.current = '';
      latestTranscriptRef.current = '';
      audioChunksRef.current = [];
      setInterimTranscript('');
      setState('CONNECTING');

      try {
        await SharedAudioOutputEngine.getInstance().resume();
      } catch {}
      if (listeningSessionIdRef.current !== sessionId || !isListeningRef.current) return false;
      if (!suppressWakeChime && enableMic) {
        playAssistantChime('wake');
      }

      let stream: MediaStream | null = null;
      if (enableMic) {
        try {
          const micResult = await acquireMicrophoneStream();
          if (listeningSessionIdRef.current !== sessionId || !isListeningRef.current) return false;
          if (micResult.stream) {
            stream = micResult.stream;
            activeStreamRef.current = stream;
            setMicPermissionDenied(false);
            setIsMicAvailable(true);
          } else {
            const cached = getCachedPermissionStatus();
            if (cached === 'denied') {
              setMicPermissionDenied(true);
              if (!allowNoMic) {
                isListeningRef.current = false;
                voiceConversationActiveRef.current = false;
                setState('ERROR');
                return false;
              }
            }
          }
        } catch {}

        if (listeningSessionIdRef.current !== sessionId || !isListeningRef.current) return false;

        if (!stream) {
          setIsMicAvailable(false);
          if (!allowNoMic) {
            isListeningRef.current = false;
            voiceConversationActiveRef.current = false;
            setState('ERROR');
            return false;
          }
        }
      }

      // Re-ensure singleton resources before attaching Live player/socket/capture
      stopRecognition();
      stopAudioCapture();
      stopLiveSession();

      const liveReadyPromise = new Promise<boolean>((resolve) => {
        liveConnectResolversRef.current.push(resolve);
      });

      const livePlayer = new LiveAudioPlayer((isPlaying) => {
        if (listeningSessionIdRef.current !== sessionId) return;
        audioCaptureRef.current?.setAssistantSpeaking(isPlaying);
        if (isPlaying) {
          lastAssistantSpeakingActivityRef.current = Date.now();
        }
        onLivePlaybackStateChangeRef.current?.(isPlaying);
        if (!isListeningRef.current && !isPlaying) return;
        if (isPlaying) {
          browserSpeechPlayingRef.current = false;
          setState('SPEAKING');
        } else if (isListeningRef.current) {
          lastAssistantSpeakingActivityRef.current = Date.now();
          setState(enableMic && stream ? 'LISTENING' : 'IDLE');
        }
      });
      livePlayerRef.current = livePlayer;

      let fallbackTriggered = false;
      const engageFallback = () => {
        if (
          fallbackTriggered ||
          !isListeningRef.current ||
          listeningSessionIdRef.current !== sessionId
        ) {
          resolveLiveConnectWaiters(false);
          return;
        }
        fallbackTriggered = true;
        liveUnavailableUntilRef.current = Date.now() + 60_000;
        if (liveReconnectTimerRef.current) {
          clearTimeout(liveReconnectTimerRef.current);
          liveReconnectTimerRef.current = null;
        }
        if (liveConnectTimeoutRef.current) {
          clearTimeout(liveConnectTimeoutRef.current);
          liveConnectTimeoutRef.current = null;
        }
        isLiveModeRef.current = false;
        setIsLiveSessionConnected(false);
        resolveLiveConnectWaiters(false);
        if (stream && enableMic) {
          setState('LISTENING');
          startFallbackRecognition(stream);
        } else {
          isListeningRef.current = false;
          voiceConversationActiveRef.current = false;
          setState('IDLE');
        }
      };

      const connectLiveWebSocket = () => {
        if (
          !isListeningRef.current ||
          fallbackTriggered ||
          listeningSessionIdRef.current !== sessionId
        ) {
          resolveLiveConnectWaiters(false);
          return;
        }
        if (liveWsRef.current) {
          try {
            liveWsRef.current.onopen = null;
            liveWsRef.current.onmessage = null;
            liveWsRef.current.onerror = null;
            liveWsRef.current.onclose = null;
            if (
              liveWsRef.current.readyState === WebSocket.OPEN ||
              liveWsRef.current.readyState === WebSocket.CONNECTING
            ) {
              liveWsRef.current.close();
            }
          } catch {}
          liveWsRef.current = null;
        }
        closeGlobalLiveWs();

        try {
          const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
          const voiceParam = encodeURIComponent(settingsRef.current.voiceName || 'Charon');
          const userParam = encodeURIComponent(userId || 'default');
          const avatarParam = encodeURIComponent(avatarNameRef.current || 'Modi');
          const styleParam = encodeURIComponent(deliveryStyleRef.current || 'warm');
          const langParam = encodeURIComponent(settingsRef.current.languageMode || 'auto');
          const wsUrl = `${wsProtocol}//${window.location.host}/api/live-assistant?userId=${userParam}&voiceName=${voiceParam}&avatarName=${avatarParam}&style=${styleParam}&lang=${langParam}`;
          const ws = new WebSocket(wsUrl);
          activeGlobalLiveWs = ws;
          liveWsRef.current = ws;

          let socketHandled = false;
          if (liveConnectTimeoutRef.current) clearTimeout(liveConnectTimeoutRef.current);
          liveConnectTimeoutRef.current = setTimeout(() => {
            if (
              listeningSessionIdRef.current === sessionId &&
              liveWsRef.current === ws &&
              !isLiveModeRef.current &&
              isListeningRef.current &&
              !socketHandled
            ) {
              handleSocketDrop(true);
            }
          }, 4500);

          const handleSocketDrop = (wasTimeout = false) => {
            if (socketHandled) return;
            socketHandled = true;
            if (liveConnectTimeoutRef.current) {
              clearTimeout(liveConnectTimeoutRef.current);
              liveConnectTimeoutRef.current = null;
            }
            if (activeGlobalLiveWs === ws) {
              activeGlobalLiveWs = null;
            }
            if (liveWsRef.current === ws) {
              try {
                ws.onopen = null;
                ws.onmessage = null;
                ws.onerror = null;
                ws.onclose = null;
                if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
                  ws.close();
                }
              } catch {}
              liveWsRef.current = null;
            }

            if (listeningSessionIdRef.current !== sessionId || !isListeningRef.current || fallbackTriggered) {
              resolveLiveConnectWaiters(false);
              return;
            }

            isLiveModeRef.current = false;
            setIsLiveSessionConnected(false);

            const maxAttempts = liveHasConnectedRef.current ? 3 : 1;
            if ((!wasTimeout || liveHasConnectedRef.current) && liveReconnectAttemptsRef.current < maxAttempts) {
              liveReconnectAttemptsRef.current += 1;
              if (liveReconnectTimerRef.current) clearTimeout(liveReconnectTimerRef.current);
              liveReconnectTimerRef.current = setTimeout(() => {
                liveReconnectTimerRef.current = null;
                connectLiveWebSocket();
              }, 700);
            } else {
              engageFallback();
            }
          };

          ws.onmessage = (event) => {
            if (
              !isListeningRef.current ||
              liveWsRef.current !== ws ||
              listeningSessionIdRef.current !== sessionId
            ) {
              return;
            }
            try {
              const msg = JSON.parse(event.data);
              const isTurnSuppressed = () => {
                if (!isInterruptedTurnRef.current) return false;
                if (Date.now() >= interruptedUntilRef.current) {
                  isInterruptedTurnRef.current = false;
                  return false;
                }
                return true;
              };

              const shouldSuppressInterruptCueFiller = () =>
                Date.now() < interruptCueHoldUntilRef.current &&
                detectInterruptCue(liveInputTranscriptRef.current);

              if (msg.type === 'connected') {
                if (liveConnectTimeoutRef.current) {
                  clearTimeout(liveConnectTimeoutRef.current);
                  liveConnectTimeoutRef.current = null;
                }
                liveReconnectAttemptsRef.current = 0;
                liveHasConnectedRef.current = true;
                liveUnavailableUntilRef.current = 0;
                isLiveModeRef.current = true;
                isInterruptedTurnRef.current = false;
                interruptCueHoldUntilRef.current = 0;
                setIsLiveSessionConnected(true);
                liveInputTranscriptRef.current = '';
                liveTurnHasCommittedInputRef.current = false;
                if (!livePlayer.getIsPlaying()) {
                  setState(enableMic && stream ? 'LISTENING' : 'IDLE');
                }
                resolveLiveConnectWaiters(true);
              } else if (msg.type === 'input_transcript' && msg.text) {
                const rawInput = String(msg.text).replace(/<noise>|\[noise\]|\[inaudible\]/gi, '').trim();
                if (!rawInput || !/[\p{L}\p{N}]/u.test(rawInput)) return;
                if (!isInterruptedTurnRef.current) {
                  liveInputTranscriptRef.current = liveInputTranscriptRef.current
                    ? `${liveInputTranscriptRef.current} ${rawInput}`.replace(/\s+/g, ' ').trim()
                    : rawInput;
                  liveTurnHasCommittedInputRef.current = false;

                  const capturedSnapshot = liveInputTranscriptRef.current;
                  const wasSpeakingRecently =
                    livePlayer.getIsPlaying() ||
                    Date.now() - lastAssistantSpeakingActivityRef.current <= 6000;

                  if (detectInterruptCue(capturedSnapshot) && wasSpeakingRecently) {
                    if (livePlayer.getIsPlaying()) {
                      livePlayer.stopAll();
                      audioCaptureRef.current?.setAssistantSpeaking(false, true);
                      if (liveWsRef.current?.readyState === WebSocket.OPEN) {
                        try {
                          liveWsRef.current.send(JSON.stringify({ type: 'interrupt' }));
                        } catch {}
                      }
                    }
                    interruptCueHoldUntilRef.current = Date.now() + 2600;
                    setState(enableMic && stream ? 'LISTENING' : 'IDLE');
                    setInterimTranscript('Paused — waiting for your voice...');
                  } else {
                    interruptCueHoldUntilRef.current = 0;
                    isInterruptedTurnRef.current = false;
                    setInterimTranscript(capturedSnapshot);
                  }

                  if (liveEndCallSilenceTimerRef.current) {
                    clearTimeout(liveEndCallSilenceTimerRef.current);
                    liveEndCallSilenceTimerRef.current = null;
                  }
                  if (detectEndCallIntent(capturedSnapshot).isEndCall) {
                    liveEndCallSilenceTimerRef.current = setTimeout(() => {
                      liveEndCallSilenceTimerRef.current = null;
                      if (
                        listeningSessionIdRef.current !== sessionId ||
                        !isListeningRef.current ||
                        liveTurnHasCommittedInputRef.current
                      ) {
                        return;
                      }
                      const finalSnapshot = liveInputTranscriptRef.current.trim();
                      if (!finalSnapshot || !detectEndCallIntent(finalSnapshot).isEndCall) return;
                      liveTurnHasCommittedInputRef.current = true;
                      liveInputTranscriptRef.current = '';
                      setInterimTranscript('');
                      onUserLiveTranscriptRef.current?.(finalSnapshot);
                    }, 2100);
                  }
                }
              } else if (msg.type === 'audio' && msg.audio) {
                if (isTurnSuppressed() || shouldSuppressInterruptCueFiller()) return;
                if (liveEndCallSilenceTimerRef.current) {
                  clearTimeout(liveEndCallSilenceTimerRef.current);
                  liveEndCallSilenceTimerRef.current = null;
                }
                // Mutual exclusion: stop any local TTS audio before playing Live audio
                if (
                  isSpeakingLocalRef.current ||
                  browserSpeechPlayingRef.current ||
                  activeBufferSourceRef.current ||
                  activeAudioRef.current
                ) {
                  stopLocalSpeechAudio(true);
                }
                if (liveInputTranscriptRef.current && !liveTurnHasCommittedInputRef.current) {
                  liveTurnHasCommittedInputRef.current = true;
                  const spokenUserText = liveInputTranscriptRef.current.trim();
                  liveInputTranscriptRef.current = '';
                  setInterimTranscript('');
                  onUserLiveTranscriptRef.current?.(spokenUserText);
                }
                livePlayer.resetInterruption();
                livePlayer.playChunk(msg.audio);
              } else if ((msg.type === 'output_transcript' || msg.type === 'transcript') && msg.text) {
                if (isTurnSuppressed() || shouldSuppressInterruptCueFiller()) return;
                if (liveEndCallSilenceTimerRef.current) {
                  clearTimeout(liveEndCallSilenceTimerRef.current);
                  liveEndCallSilenceTimerRef.current = null;
                }
                if (liveInputTranscriptRef.current && !liveTurnHasCommittedInputRef.current) {
                  liveTurnHasCommittedInputRef.current = true;
                  const spokenUserText = liveInputTranscriptRef.current.trim();
                  liveInputTranscriptRef.current = '';
                  setInterimTranscript('');
                  onUserLiveTranscriptRef.current?.(spokenUserText);
                }
                onAssistantTranscriptRef.current?.(msg.text);
              } else if (msg.type === 'tool_call' && msg.name) {
                if (isTurnSuppressed()) return;
                interruptCueHoldUntilRef.current = 0;
                if (liveEndCallSilenceTimerRef.current) {
                  clearTimeout(liveEndCallSilenceTimerRef.current);
                  liveEndCallSilenceTimerRef.current = null;
                }
                if (liveInputTranscriptRef.current && !liveTurnHasCommittedInputRef.current) {
                  liveTurnHasCommittedInputRef.current = true;
                  const spokenUserText = liveInputTranscriptRef.current.trim();
                  liveInputTranscriptRef.current = '';
                  setInterimTranscript('');
                  onUserLiveTranscriptRef.current?.(spokenUserText);
                }
                onToolCallRef.current?.(msg.name, msg.args);
              } else if (msg.type === 'interrupted') {
                isInterruptedTurnRef.current = false;
                lastAssistantSpeakingActivityRef.current = Date.now();
                livePlayer.stopAll();
                audioCaptureRef.current?.setAssistantSpeaking(false, true);
                if (isListeningRef.current) {
                  setState(enableMic && stream ? 'LISTENING' : 'IDLE');
                }
              } else if (msg.type === 'turn_complete') {
                isInterruptedTurnRef.current = false;
                if (shouldSuppressInterruptCueFiller()) {
                  interruptCueHoldUntilRef.current = 0;
                  liveInputTranscriptRef.current = '';
                  liveTurnHasCommittedInputRef.current = false;
                  setInterimTranscript('');
                  if (isListeningRef.current) {
                    setState(enableMic && stream ? 'LISTENING' : 'IDLE');
                  }
                  return;
                }
                if (liveEndCallSilenceTimerRef.current) {
                  clearTimeout(liveEndCallSilenceTimerRef.current);
                  liveEndCallSilenceTimerRef.current = null;
                }
                if (liveInputTranscriptRef.current && !liveTurnHasCommittedInputRef.current) {
                  liveTurnHasCommittedInputRef.current = true;
                  const spokenUserText = liveInputTranscriptRef.current.trim();
                  liveInputTranscriptRef.current = '';
                  setInterimTranscript('');
                  onUserLiveTranscriptRef.current?.(spokenUserText);
                }
                onAssistantTurnCompleteRef.current?.();
                if (!livePlayer.getIsPlaying() && isListeningRef.current) {
                  setState(enableMic && stream ? 'LISTENING' : 'IDLE');
                }
              } else if (msg.type === 'fallback') {
                socketHandled = true;
                liveUnavailableUntilRef.current = Date.now() + 60_000;
                if (liveConnectTimeoutRef.current) {
                  clearTimeout(liveConnectTimeoutRef.current);
                  liveConnectTimeoutRef.current = null;
                }
                try {
                  ws.onopen = null;
                  ws.onmessage = null;
                  ws.onerror = null;
                  ws.onclose = null;
                  if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
                    ws.close();
                  }
                } catch {}
                if (liveWsRef.current === ws) liveWsRef.current = null;
                engageFallback();
              } else if (msg.type === 'error' || msg.type === 'closed') {
                handleSocketDrop(false);
              }
            } catch {}
          };

          ws.onerror = () => handleSocketDrop(false);
          ws.onclose = () => handleSocketDrop(false);
        } catch {
          liveUnavailableUntilRef.current = Date.now() + 60_000;
          engageFallback();
        }
      };

      connectLiveWebSocket();

      if (stream) {
        const audioCapture = new LiveAudioCapture();
        audioCaptureRef.current = audioCapture;
        audioCapture.start(stream, {
          onAudioLevel: (lvl) => setAudioLevel(lvl),
          onAudioChunk: (base64Pcm) => {
            if (
              isListeningRef.current &&
              isLiveModeRef.current &&
              liveWsRef.current &&
              liveWsRef.current.readyState === WebSocket.OPEN
            ) {
              if (audioCapture.isAssistantOutputActive()) return;
              liveWsRef.current.send(
                JSON.stringify({
                  type: 'realtime_audio',
                  audio: base64Pcm,
                })
              );
            }
          },
          onUserVoiceDetected: () => {
            if (
              listeningSessionIdRef.current !== sessionId ||
              settingsRef.current.interruptibility === false
            ) {
              return;
            }
            if (isSpeakingLocalRef.current) {
              emitInterruptedProgress();
              stopLocalSpeechAudio(true);
              audioCapture.setAssistantSpeaking(false, true);
              setState('INTERRUPTED');
              setTimeout(() => {
                if (isListeningRef.current && listeningSessionIdRef.current === sessionId) {
                  setState('LISTENING');
                }
              }, 150);
              onUserInterruptedRef.current?.();
              return;
            }
            if (isLiveModeRef.current && livePlayerRef.current?.getIsPlaying()) {
              isInterruptedTurnRef.current = true;
              interruptedUntilRef.current = Date.now() + 2500;
              lastAssistantSpeakingActivityRef.current = Date.now();
              livePlayerRef.current.stopAll();
              audioCapture.setAssistantSpeaking(false, true);
              if (liveWsRef.current?.readyState === WebSocket.OPEN) {
                liveWsRef.current.send(JSON.stringify({ type: 'interrupt' }));
              }
              setState('INTERRUPTED');
              setTimeout(() => {
                if (isListeningRef.current && listeningSessionIdRef.current === sessionId) {
                  setState('LISTENING');
                }
              }, 180);
              onUserInterruptedRef.current?.();
            }
          },
          onVoiceActivity: (isActive, rms) => {
            if (
              listeningSessionIdRef.current === sessionId &&
              !isLiveModeRef.current &&
              !isSpeakingLocalRef.current &&
              isActive &&
              rms >= 0.012
            ) {
              if (!hasVoiceSpokenRef.current) {
                hasVoiceSpokenRef.current = true;
                speechStartTimeRef.current = Date.now();
              }
              lastVoiceDetectedTimeRef.current = Date.now();
              if (!latestTranscriptRef.current && isListeningRef.current) {
                setInterimTranscript('Listening to your voice...');
              }
            }
          },
        });
      }

      return liveReadyPromise;
    },
    [
      emitInterruptedProgress,
      resolveLiveConnectWaiters,
      startFallbackRecognition,
      stopAudioCapture,
      stopLiveSession,
      stopLocalSpeechAudio,
      stopRecognition,
      userId,
    ]
  );

  const stopListening = useCallback(
    (options?: { force?: boolean; silent?: boolean }) => {
      const force = Boolean(
        options && typeof options === 'object' && 'force' in options && options.force
      );
      const silent = Boolean(
        options && typeof options === 'object' && 'silent' in options && options.silent
      );

      if (liveEndCallSilenceTimerRef.current) {
        clearTimeout(liveEndCallSilenceTimerRef.current);
        liveEndCallSilenceTimerRef.current = null;
      }

      const pendingWords = (latestTranscriptRef.current || accumulatedTranscriptRef.current).trim();
      if (!force && !isLiveModeRef.current && pendingWords && isListeningRef.current) {
        finalizeUserSpeech(pendingWords);
        return;
      }
      if (
        !force &&
        !isLiveModeRef.current &&
        hasVoiceSpokenRef.current &&
        activeStreamRef.current &&
        (audioChunksRef.current.length > 0 || audioCaptureRef.current)
      ) {
        processServerAudioTranscription(activeStreamRef.current);
        return;
      }

      listeningSessionIdRef.current += 1;
      isListeningRef.current = false;
      voiceConversationActiveRef.current = false;
      hasVoiceSpokenRef.current = false;
      isTranscribingRef.current = false;
      isInterruptedTurnRef.current = false;
      accumulatedTranscriptRef.current = '';
      latestTranscriptRef.current = '';
      emitInterruptedProgress();
      stopLocalSpeechAudio(true);
      stopAllAudioGlobally();
      setIsMuted(true);
      if (!silent) {
        playAssistantChime('stop');
      }

      stopRecognition();
      stopAudioCapture();
      stopLiveSession();
      releaseMicrophoneStream();
      activeStreamRef.current = null;

      setState('IDLE');
      setAudioLevel(0);
      setInterimTranscript('');
    },
    [
      emitInterruptedProgress,
      finalizeUserSpeech,
      processServerAudioTranscription,
      stopAudioCapture,
      stopLiveSession,
      stopLocalSpeechAudio,
      stopRecognition,
    ]
  );

  const interruptSpeaking = useCallback(() => {
    const wasPlaying = Boolean(
      isSpeakingLocalRef.current ||
        browserSpeechPlayingRef.current ||
        livePlayerRef.current?.getIsPlaying()
    );
    emitInterruptedProgress();
    if (wasPlaying) {
      playAssistantChime('stop');
    }
    stopLocalSpeechAudio(true);
    stopAllAudioGlobally();

    if (livePlayerRef.current?.getIsPlaying()) {
      isInterruptedTurnRef.current = true;
      interruptedUntilRef.current = Date.now() + 8000;
    }

    if (livePlayerRef.current) {
      livePlayerRef.current.stopAll();
    }

    if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
      isInterruptedTurnRef.current = true;
      interruptedUntilRef.current = Date.now() + 8000;
      try {
        liveWsRef.current.send(JSON.stringify({ type: 'interrupt' }));
      } catch {}
    }

    audioCaptureRef.current?.setAssistantSpeaking(false, true);
    setState(isListeningRef.current && audioCaptureRef.current ? 'LISTENING' : 'IDLE');
    onUserInterruptedRef.current?.();
  }, [emitInterruptedProgress, stopLocalSpeechAudio]);

  const speak = useCallback(
    async (
      text: string,
      lang?: string,
      onComplete?: () => void,
      options?: { suppressAutoResume?: boolean }
    ) => {
      const speechText = prepareTextForSpeech(text);
      if (!speechText.trim()) {
        onComplete?.();
        return;
      }

      const invocationId = ++speakInvocationIdRef.current;
      listeningSessionIdRef.current += 1;
      const suppressAutoResume = Boolean(options?.suppressAutoResume);
      if (suppressAutoResume) {
        voiceConversationActiveRef.current = false;
      }
      const resumeVoiceAfter =
        !suppressAutoResume &&
        ((isListeningRef.current && Boolean(audioCaptureRef.current)) ||
          voiceConversationActiveRef.current);

      // Mutual exclusion: stop any active Live session, fallback STT, or prior local TTS
      stopRecognition();
      stopAudioCapture();
      if (liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
        try {
          liveWsRef.current.send(JSON.stringify({ type: 'interrupt' }));
        } catch {}
      }
      stopLiveSession();
      isListeningRef.current = false;
      stopLocalSpeechAudio(false);
      stopAllAudioGlobally();

      isSpeakingLocalRef.current = true;

      let finished = false;
      let browserStarted = false;

      const isStale = () => finished || speakInvocationIdRef.current !== invocationId;

      if (
        resumeVoiceAfter &&
        activeStreamRef.current &&
        settingsRef.current.interruptibility !== false
      ) {
        const bargeInCapture = new LiveAudioCapture();
        bargeInCaptureRef.current = bargeInCapture;
        bargeInCapture.start(activeStreamRef.current, {
          onAudioLevel: (lvl) => setAudioLevel(lvl),
          onAudioChunk: () => {},
          onUserVoiceDetected: () => {
            if (isStale() || !isSpeakingLocalRef.current) return;
            lastAssistantSpeakingActivityRef.current = Date.now();
            emitInterruptedProgress();
            stopLocalSpeechAudio(true);
            onUserInterruptedRef.current?.();
            setState('INTERRUPTED');
            void startListening({ suppressWakeChime: true });
          },
        });
        bargeInCapture.setAssistantSpeaking(true);
      }

      const finishPlayback = () => {
        if (finished) return;
        finished = true;
        if (speakInvocationIdRef.current !== invocationId) return;

        isSpeakingLocalRef.current = false;
        browserSpeechPlayingRef.current = false;
        activeSpeechMetaRef.current = null;
        stopBargeInCapture();
        if (speechKeepaliveRef.current) {
          clearInterval(speechKeepaliveRef.current);
          speechKeepaliveRef.current = null;
        }
        registerActiveBufferSource(null);
        activeBufferSourceRef.current = null;
        registerActiveHtmlAudio(null);
        activeAudioRef.current = null;
        setActiveWordIndex(0);
        onComplete?.();

        if (resumeVoiceAfter && isHandsFreeRef.current && voiceConversationActiveRef.current) {
          void startListening();
        } else {
          setState((prev) => (prev === 'SPEAKING' || prev === 'PROCESSING' ? 'IDLE' : prev));
        }
      };

      const splitSpeechChunks = (full: string): string[] => {
        const normalized = full.replace(/\s+/g, ' ').trim();
        if (normalized.length <= 150) return [normalized];

        const rawSentences = normalized.match(/[^.!?।]+[.!?।]+(?:\s+|$)|[^.!?।]+$/g) || [normalized];
        const broken: string[] = [];
        for (const s of rawSentences) {
          const trimmed = s.trim();
          if (!trimmed) continue;
          if (trimmed.length <= 240) {
            broken.push(trimmed);
          } else {
            let rest = trimmed;
            while (rest.length > 220) {
              let cut = rest.lastIndexOf(',', 200);
              if (cut < 80) cut = rest.lastIndexOf(' ', 200);
              if (cut < 40) cut = 200;
              broken.push(rest.slice(0, cut + 1).trim());
              rest = rest.slice(cut + 1).trim();
            }
            if (rest) broken.push(rest);
          }
        }

        const chunks: string[] = [];
        let current = '';
        for (const part of broken) {
          // Keep chunks crisp so voice starts fast and mid-answer interrupt resumes accurately
          const targetMax = chunks.length === 0 ? 150 : 210;
          if (!current) {
            current = part;
          } else if (current.length + 1 + part.length <= targetMax) {
            current += ' ' + part;
          } else {
            chunks.push(current);
            current = part;
          }
        }
        if (current) chunks.push(current);
        return chunks.length > 0 ? chunks : [normalized];
      };

      const playViaBrowserSpeech = (allowServerFallback: boolean, textOverride?: string) => {
        if (isStale()) return;
        const spokenSegment = (textOverride || speechText).trim();
        if (!spokenSegment) {
          finishPlayback();
          return;
        }
        if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
          if (allowServerFallback) {
            void playViaServerTTS(false);
          } else {
            finishPlayback();
          }
          return;
        }

        const browserChunks = splitSpeechChunks(spokenSegment);
        activeSpeechMetaRef.current = {
          fullText: spokenSegment,
          chunks: browserChunks,
          currentChunkIdx: 0,
          hasStartedPlaying: false,
        };
        let chunkIdx = 0;
        let wordsBeforeChunk = 0;

        try {
          window.speechSynthesis.cancel();
        } catch {}

        const speakNextBrowserChunk = () => {
          if (isStale()) return;
          if (chunkIdx >= browserChunks.length) {
            browserSpeechPlayingRef.current = false;
            finishPlayback();
            return;
          }

          const currentChunkText = browserChunks[chunkIdx];
          const baseWords = wordsBeforeChunk;
          const activeChunkIndex = chunkIdx;
          try {
            const utterance = new SpeechSynthesisUtterance(currentChunkText);
            activeUtterances.add(utterance);
            utterance.rate = Math.min(1.35, Math.max(0.75, settingsRef.current.voiceSpeed || 1.0));
            utterance.pitch = Math.min(
              1.35,
              Math.max(0.7, 0.92 * (settingsRef.current.voicePitch ?? 1.0))
            );
            utterance.volume = 1.0;
            if (lang && lang !== 'en') {
              utterance.lang = lang;
            }
            browserSpeechTextRef.current = currentChunkText;

            const voices = window.speechSynthesis.getVoices();
            const langPrefix = (lang || 'en').slice(0, 2).toLowerCase();
            const preferred =
              voices.find(
                (v) => v.lang.toLowerCase().startsWith(langPrefix) && /male|daniel|george|rishi|google/i.test(v.name)
              ) ||
              voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix)) ||
              voices.find((v) => v.lang.startsWith('en'));
            if (preferred) utterance.voice = preferred;

            let cancelledByWatchdog = false;
            let thisChunkStarted = false;

            utterance.onboundary = (event) => {
              if (event.name === 'word') {
                const snippet = currentChunkText.slice(0, event.charIndex + 1).trim();
                const wordCount = snippet ? snippet.split(/\s+/).length : 0;
                setActiveWordIndex(baseWords + wordCount);
              }
            };

            utterance.onstart = () => {
              if (isStale() || cancelledByWatchdog) {
                try {
                  window.speechSynthesis.cancel();
                } catch {}
                return;
              }
              stopAllAudioGlobally(undefined);
              thisChunkStarted = true;
              browserStarted = true;
              browserSpeechPlayingRef.current = true;
              if (activeSpeechMetaRef.current) {
                activeSpeechMetaRef.current.currentChunkIdx = activeChunkIndex;
                activeSpeechMetaRef.current.hasStartedPlaying = true;
              }
              setState('SPEAKING');
            };

            utterance.onend = () => {
              activeUtterances.delete(utterance);
              if (isStale() || cancelledByWatchdog) return;
              wordsBeforeChunk += currentChunkText.split(/\s+/).filter(Boolean).length;
              chunkIdx += 1;
              speakNextBrowserChunk();
            };

            utterance.onerror = () => {
              activeUtterances.delete(utterance);
              if (isStale() || cancelledByWatchdog) return;
              if (!browserStarted && allowServerFallback) {
                browserSpeechPlayingRef.current = false;
                void playViaServerTTS(false);
              } else {
                browserSpeechPlayingRef.current = false;
                finishPlayback();
              }
            };

            if (!speechKeepaliveRef.current) {
              speechKeepaliveRef.current = setInterval(() => {
                if (isStale()) {
                  if (speechKeepaliveRef.current) clearInterval(speechKeepaliveRef.current);
                  speechKeepaliveRef.current = null;
                  return;
                }
                if (window.speechSynthesis.paused) {
                  window.speechSynthesis.resume();
                }
              }, 2500);
            }

            window.speechSynthesis.speak(utterance);

            if (chunkIdx === 0) {
              setTimeout(() => {
                if (isStale() || thisChunkStarted || browserStarted) return;
                if (window.speechSynthesis.speaking) {
                  thisChunkStarted = true;
                  browserStarted = true;
                  browserSpeechPlayingRef.current = true;
                  if (activeSpeechMetaRef.current) {
                    activeSpeechMetaRef.current.currentChunkIdx = activeChunkIndex;
                    activeSpeechMetaRef.current.hasStartedPlaying = true;
                  }
                  setState('SPEAKING');
                  return;
                }
                cancelledByWatchdog = true;
                try {
                  window.speechSynthesis.cancel();
                } catch {}
                activeUtterances.clear();
                setTimeout(() => {
                  if (isStale() || browserStarted) return;
                  if (allowServerFallback) {
                    void playViaServerTTS(false);
                  } else {
                    finishPlayback();
                  }
                }, 120);
              }, 2200);
            }
          } catch {
            if (isStale()) return;
            if (!browserStarted && allowServerFallback) {
              void playViaServerTTS(false);
            } else {
              finishPlayback();
            }
          }
        };

        speakNextBrowserChunk();
      };

      const fetchChunkAudio = async (chunkText: string): Promise<string | null> => {
        if (isStale() || Date.now() < ttsCooldownUntilRef.current) return null;
        try {
          const res = await fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: chunkText,
              voiceName: settingsRef.current.voiceName || 'Charon',
            }),
          });
          if (isStale()) return null;
          const data = await res.json();
          if (res.status === 429 || data?.quotaExceeded) {
            ttsCooldownUntilRef.current = Date.now() + 15 * 60 * 1000;
            return null;
          }
          return typeof data?.audio === 'string' && data.audio ? data.audio : null;
        } catch {
          return null;
        }
      };

      const playSingleWavBuffer = async (base64Audio: string, chunkText: string): Promise<boolean> => {
        if (isStale()) return false;
        try {
          const engine = SharedAudioOutputEngine.getInstance();
          const ctx = await engine.resume();
          if (isStale()) return false;
          if (ctx.state === 'suspended') {
            throw new Error('AudioContext suspended');
          }

          const { targetNode } = engine.getOutputNode();
          const binary = atob(base64Audio);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          const audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
          if (isStale()) return false;

          return await new Promise<boolean>((resolve) => {
            stopAllAudioGlobally();
            const source = ctx.createBufferSource();
            source.buffer = audioBuffer;
            source.playbackRate.value = Math.min(1.25, Math.max(0.85, settingsRef.current.voiceSpeed || 1.0));
            const pitchMultiplier = settingsRef.current.voicePitch ?? 1.0;
            if (Math.abs(pitchMultiplier - 1.0) > 0.01 && 'detune' in source) {
              source.detune.value = Math.max(-350, Math.min(350, (pitchMultiplier - 1.0) * 500));
            }
            source.connect(targetNode);
            registerActiveBufferSource(source);
            activeBufferSourceRef.current = source;
            browserSpeechPlayingRef.current = false;
            setState('SPEAKING');

            source.onended = () => {
              if (activeBufferSourceRef.current === source) {
                activeBufferSourceRef.current = null;
              }
              registerActiveBufferSource(null);
              resolve(!isStale());
            };
            source.start(0);
          });
        } catch {
          if (isStale() || !hasUserInteractedRef.current) return false;
          return await new Promise<boolean>((resolve) => {
            stopAllAudioGlobally();
            const audio = new Audio('data:audio/wav;base64,' + base64Audio);
            registerActiveHtmlAudio(audio);
            activeAudioRef.current = audio;
            browserSpeechTextRef.current = chunkText;
            audio.onplay = () => {
              if (!isStale()) {
                browserSpeechPlayingRef.current = true;
                setState('SPEAKING');
              }
            };
            audio.onended = () => {
              if (activeAudioRef.current === audio) activeAudioRef.current = null;
              registerActiveHtmlAudio(null);
              resolve(!isStale());
            };
            audio.onerror = () => {
              if (activeAudioRef.current === audio) activeAudioRef.current = null;
              registerActiveHtmlAudio(null);
              resolve(false);
            };
            audio.play().catch(() => resolve(false));
          });
        }
      };

      const playViaServerTTS = async (allowBrowserFallback: boolean) => {
        if (isStale()) return;
        if (Date.now() < ttsCooldownUntilRef.current) {
          if (allowBrowserFallback && !isStale()) {
            playViaBrowserSpeech(false);
          } else {
            finishPlayback();
          }
          return;
        }

        try {
          const engine = SharedAudioOutputEngine.getInstance();
          const preCtx = await engine.resume().catch(() => null);
          if (isStale()) return;
          if ((!preCtx || preCtx.state === 'suspended') && !hasUserInteractedRef.current) {
            finishPlayback();
            return;
          }

          const chunks = splitSpeechChunks(speechText);
          activeSpeechMetaRef.current = {
            fullText: speechText,
            chunks,
            currentChunkIdx: 0,
            hasStartedPlaying: false,
          };
          let nextAudioPromise: Promise<string | null> | null = fetchChunkAudio(chunks[0]);
          let wordsSpokenSoFar = 0;

          for (let i = 0; i < chunks.length; i++) {
            if (isStale()) return;
            const currentChunk = chunks[i];
            const audioBase64 = await nextAudioPromise;
            if (isStale()) return;

            if (!audioBase64) {
              const remainingText = chunks.slice(i).join(' ');
              if (allowBrowserFallback && remainingText.trim()) {
                playViaBrowserSpeech(false, remainingText);
                return;
              }
              finishPlayback();
              return;
            }

            // Prefetch next chunk in parallel while this chunk plays
            nextAudioPromise = i + 1 < chunks.length ? fetchChunkAudio(chunks[i + 1]) : null;
            setActiveWordIndex(wordsSpokenSoFar);
            wordsSpokenSoFar += currentChunk.split(/\s+/).filter(Boolean).length;
            if (activeSpeechMetaRef.current) {
              activeSpeechMetaRef.current.currentChunkIdx = i;
              activeSpeechMetaRef.current.hasStartedPlaying = true;
            }

            const ok = await playSingleWavBuffer(audioBase64, currentChunk);
            if (!ok) {
              if (!isStale() && allowBrowserFallback) {
                const remainingText = chunks.slice(i).join(' ');
                playViaBrowserSpeech(false, remainingText);
              } else {
                finishPlayback();
              }
              return;
            }
          }

          finishPlayback();
        } catch {
          if (isStale()) return;
          if (allowBrowserFallback) {
            playViaBrowserSpeech(false);
          } else {
            finishPlayback();
          }
        }
      };

      if (settingsRef.current.ttsEngine === 'gemini') {
        await playViaServerTTS(true);
      } else {
        playViaBrowserSpeech(true);
      }
    },
    [
      emitInterruptedProgress,
      startListening,
      stopAudioCapture,
      stopBargeInCapture,
      stopLiveSession,
      stopLocalSpeechAudio,
      stopRecognition,
    ]
  );

  const sendLiveTextMessage = useCallback(
    async (
      text: string,
      options?: {
        interruptedContext?: InterruptedSpeechContext | null;
        conversationHistory?: Array<{ role: string; text: string }>;
      }
    ): Promise<boolean> => {
      const clean = (text || '').trim();
      if (!clean) return false;

      hasUserInteractedRef.current = true;
      let sentHistory: Array<{ role: string; text: string }> | undefined = undefined;
      const keepExistingMic = Boolean(isListeningRef.current && audioCaptureRef.current);

      if (!isLiveModeRef.current || !liveWsRef.current || liveWsRef.current.readyState !== WebSocket.OPEN) {
        if (Date.now() < liveUnavailableUntilRef.current) {
          return false;
        }
        sentHistory = options?.conversationHistory;
        const connected = await startListening({
          allowNoMic: true,
          suppressWakeChime: true,
          enableMic: keepExistingMic,
        });
        if (!connected) return false;
      }

      if (isLiveModeRef.current && liveWsRef.current && liveWsRef.current.readyState === WebSocket.OPEN) {
        const hadPendingInterrupt = isInterruptedTurnRef.current || Boolean(livePlayerRef.current?.getIsPlaying());
        stopLocalSpeechAudio(true);
        stopAllAudioGlobally(livePlayerRef.current || undefined);
        livePlayerRef.current?.stopAll();
        audioCaptureRef.current?.setAssistantThinking(true);
        if (hadPendingInterrupt) {
          isInterruptedTurnRef.current = true;
          interruptedUntilRef.current = Date.now() + 2500;
          await new Promise((resolve) => setTimeout(resolve, 160));
        }
        if (!liveWsRef.current || liveWsRef.current.readyState !== WebSocket.OPEN) {
          return false;
        }
        isInterruptedTurnRef.current = false;
        liveInputTranscriptRef.current = '';
        liveTurnHasCommittedInputRef.current = true;
        setInterimTranscript('');
        setState('PROCESSING');
        liveWsRef.current.send(
          JSON.stringify({
            type: 'text',
            text: clean,
            languageMode: settingsRef.current.languageMode || 'auto',
            interruptedContext: options?.interruptedContext || undefined,
            conversationHistory: sentHistory,
          })
        );
        return true;
      }
      return false;
    },
    [startListening, stopLocalSpeechAudio]
  );

  const sendTextMessage = useCallback((text: string) => {
    onUserSpeechFinalRef.current?.(text);
  }, []);

  const sendLiveVideoFrame = useCallback((base64Data: string, mimeType = 'image/jpeg'): boolean => {
    if (!base64Data) return false;
    if (!isLiveModeRef.current || !liveWsRef.current || liveWsRef.current.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      liveWsRef.current.send(
        JSON.stringify({
          type: 'realtime_video',
          data: base64Data,
          mimeType,
        })
      );
      return true;
    } catch {
      return false;
    }
  }, []);

  const toggleNoiseFilter = useCallback(() => {
    setIsNoiseFilterActive((prev) => !prev);
  }, []);

  useEffect(() => {
    return () => {
      stopRecognition();
      stopAudioCapture();
      stopLiveSession();
      stopAllAudioGlobally();
      releaseMicrophoneStream();
      if (speechKeepaliveRef.current) clearInterval(speechKeepaliveRef.current);
      registerActiveBufferSource(null);
      activeBufferSourceRef.current = null;
      registerActiveHtmlAudio(null);
      activeAudioRef.current = null;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      activeUtterances.clear();
    };
  }, [stopAudioCapture, stopLiveSession, stopRecognition]);

  return {
    state,
    setState,
    audioLevel,
    mouthOpenness,
    viseme,
    activeWordIndex,
    interimTranscript,
    finalTranscript: '',
    isMuted,
    isMicAvailable,
    micPermissionDenied,
    isNoiseFilterActive,
    isLiveActive: isLiveSessionConnected || isListeningRef.current,
    isLiveSessionConnected,
    startListening,
    stopListening,
    interruptSpeaking,
    speak,
    sendTextMessage,
    sendLiveTextMessage,
    sendLiveVideoFrame,
    toggleNoiseFilter,
  };
}
