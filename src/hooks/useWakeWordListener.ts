import { useState, useEffect, useRef, useCallback } from 'react';
import type { AssistantState } from '../types.ts';
import { detectWakeWordIntent } from '../utils/voiceCommands.ts';
import {
  acquireMicrophoneStream,
  getCachedPermissionStatus,
  queryMicrophonePermission,
  releaseMicrophoneStream,
} from '../lib/voice/permissions.ts';

interface UseWakeWordListenerProps {
  enabled: boolean;
  assistantState: AssistantState;
  isLiveSessionConnected: boolean;
  micPermissionDenied: boolean;
  cooldownUntilMs: number;
  languageMode?: string;
  onWakeWordDetected: (trailingQuery: string) => void;
}

export function useWakeWordListener({
  enabled,
  assistantState,
  isLiveSessionConnected,
  micPermissionDenied,
  cooldownUntilMs,
  languageMode = 'auto',
  onWakeWordDetected,
}: UseWakeWordListenerProps) {
  const [isWakeListening, setIsWakeListening] = useState(false);
  const [needsMicActivation, setNeedsMicActivation] = useState(false);

  const SpeechRecAPI =
    typeof window !== 'undefined'
      ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
      : null;
  const isWakeWordSupported = Boolean(SpeechRecAPI);

  const recognitionRef = useRef<any>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cooldownTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wakeDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intentionalStopRef = useRef(false);
  const permanentBlockedRef = useRef(false);
  const consecutiveErrorsRef = useRef(0);
  const latestStateRef = useRef({
    enabled,
    assistantState,
    isLiveSessionConnected,
    micPermissionDenied,
    cooldownUntilMs,
    languageMode,
  });
  latestStateRef.current = {
    enabled,
    assistantState,
    isLiveSessionConnected,
    micPermissionDenied,
    cooldownUntilMs,
    languageMode,
  };

  const onWakeWordDetectedRef = useRef(onWakeWordDetected);
  onWakeWordDetectedRef.current = onWakeWordDetected;

  const stopWakeRecognition = useCallback(() => {
    intentionalStopRef.current = true;
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (cooldownTimerRef.current) {
      clearTimeout(cooldownTimerRef.current);
      cooldownTimerRef.current = null;
    }
    if (wakeDebounceTimerRef.current) {
      clearTimeout(wakeDebounceTimerRef.current);
      wakeDebounceTimerRef.current = null;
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
    setIsWakeListening(false);
  }, []);

  const canListenNow = useCallback(() => {
    const cur = latestStateRef.current;
    if (!cur.enabled || !SpeechRecAPI) return false;
    if (cur.assistantState !== 'IDLE' || cur.isLiveSessionConnected || cur.micPermissionDenied) {
      return false;
    }
    if (permanentBlockedRef.current) return false;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return false;
    }
    if (Date.now() < cur.cooldownUntilMs) return false;
    return true;
  }, [SpeechRecAPI]);

  const startWakeRecognition = useCallback(() => {
    if (!canListenNow() || recognitionRef.current) return;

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
      const mode = latestStateRef.current.languageMode;
      recognition.lang = mode && mode !== 'auto' ? langMap[mode] || 'en-US' : 'en-US';

      let triggered = false;
      intentionalStopRef.current = false;

      const triggerWakeCall = (trailingQuery: string) => {
        if (triggered) return;
        triggered = true;
        stopWakeRecognition();
        setTimeout(() => {
          onWakeWordDetectedRef.current(trailingQuery);
        }, 90);
      };

      recognition.onstart = () => {
        consecutiveErrorsRef.current = 0;
        setIsWakeListening(true);
        setNeedsMicActivation(false);
      };

      recognition.onresult = (event: any) => {
        if (triggered || !canListenNow()) return;

        let combinedFinal = '';
        let latestResultText = '';
        let sawFinalMatch = false;

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = String(event.results[i]?.[0]?.transcript || '').trim();
          if (!transcript) continue;
          if (event.results[i].isFinal) {
            combinedFinal = `${combinedFinal} ${transcript}`.trim();
          }
          latestResultText = transcript;
        }

        const candidate = (combinedFinal || latestResultText).trim();
        if (!candidate) return;

        const wakeResult = detectWakeWordIntent(candidate);
        if (!wakeResult.matched) return;

        consecutiveErrorsRef.current = 0;
        if (combinedFinal) {
          sawFinalMatch = true;
        }

        if (wakeDebounceTimerRef.current) {
          clearTimeout(wakeDebounceTimerRef.current);
          wakeDebounceTimerRef.current = null;
        }

        if (sawFinalMatch) {
          triggerWakeCall(wakeResult.trailingQuery);
        } else {
          const capturedTrailing = wakeResult.trailingQuery;
          wakeDebounceTimerRef.current = setTimeout(() => {
            wakeDebounceTimerRef.current = null;
            if (!triggered && canListenNow()) {
              triggerWakeCall(capturedTrailing);
            }
          }, 480);
        }
      };

      recognition.onerror = (errEvent: any) => {
        const code = String(errEvent?.error || '').toLowerCase();
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          permanentBlockedRef.current = true;
          setNeedsMicActivation(true);
          stopWakeRecognition();
          return;
        }
        if (code === 'no-speech') {
          return;
        }
        if (code === 'aborted' && intentionalStopRef.current) {
          return;
        }
        consecutiveErrorsRef.current += 1;
      };

      recognition.onend = () => {
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
        }
        setIsWakeListening(false);
        if (triggered || intentionalStopRef.current) return;
        if (!canListenNow()) return;
        if (consecutiveErrorsRef.current > 3) return;

        const delayMs =
          consecutiveErrorsRef.current > 0 ? 2500 * consecutiveErrorsRef.current : 900;
        if (restartTimerRef.current) clearTimeout(restartTimerRef.current);
        restartTimerRef.current = setTimeout(() => {
          restartTimerRef.current = null;
          startWakeRecognition();
        }, delayMs);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setIsWakeListening(false);
    }
  }, [SpeechRecAPI, canListenNow, stopWakeRecognition]);

  const scheduleOrStart = useCallback(async () => {
    if (!enabled || !SpeechRecAPI || micPermissionDenied) {
      stopWakeRecognition();
      return;
    }

    if (assistantState !== 'IDLE' || isLiveSessionConnected) {
      stopWakeRecognition();
      return;
    }

    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      stopWakeRecognition();
      return;
    }

    let status = getCachedPermissionStatus();
    if (status !== 'granted') {
      status = await queryMicrophonePermission();
    }

    if (status === 'denied') {
      permanentBlockedRef.current = true;
      setNeedsMicActivation(false);
      stopWakeRecognition();
      return;
    }

    if (status !== 'granted') {
      // Wait for user interaction / mic grant before starting background wake listener
      setNeedsMicActivation(true);
      stopWakeRecognition();
      return;
    }

    permanentBlockedRef.current = false;
    setNeedsMicActivation(false);

    const remainingCooldown = cooldownUntilMs - Date.now();
    if (remainingCooldown > 0) {
      stopWakeRecognition();
      cooldownTimerRef.current = setTimeout(() => {
        cooldownTimerRef.current = null;
        startWakeRecognition();
      }, remainingCooldown + 60);
      return;
    }

    startWakeRecognition();
  }, [
    SpeechRecAPI,
    assistantState,
    cooldownUntilMs,
    enabled,
    isLiveSessionConnected,
    micPermissionDenied,
    startWakeRecognition,
    stopWakeRecognition,
  ]);

  useEffect(() => {
    void scheduleOrStart();
    return () => {
      stopWakeRecognition();
    };
  }, [scheduleOrStart, stopWakeRecognition]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void scheduleOrStart();
      } else {
        stopWakeRecognition();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [scheduleOrStart, stopWakeRecognition]);

  const activateWakeWord = useCallback(async (): Promise<boolean> => {
    permanentBlockedRef.current = false;
    consecutiveErrorsRef.current = 0;
    const res = await acquireMicrophoneStream();
    if (res.stream) {
      releaseMicrophoneStream();
      setNeedsMicActivation(false);
      if (latestStateRef.current.enabled && latestStateRef.current.assistantState === 'IDLE') {
        startWakeRecognition();
      }
      return true;
    }
    return false;
  }, [startWakeRecognition]);

  return {
    isWakeWordSupported,
    isWakeListening,
    needsMicActivation,
    activateWakeWord,
  };
}
