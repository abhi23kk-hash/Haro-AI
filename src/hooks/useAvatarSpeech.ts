import { useCallback, useEffect, useRef, useState } from "react";
import type { AudioEngine, DeliveryStyle, Viseme, VoiceName } from "../types/avatar";
import { analyzeAudioViseme, textToVisemeSequence } from "../utils/visemeAnalyzer";
import {
  getAudioContextConstructor,
  playAudioViaHtmlElement,
  unlockAudioContext,
  type HtmlAudioPlaybackHandle,
} from "../utils/audioPlayback";

interface UseAvatarSpeechParams {
  voiceName: VoiceName;
  deliveryStyle: DeliveryStyle;
  playbackRate: number;
  engine: AudioEngine;
}

export interface AvatarSpeechState {
  isLoading: boolean;
  isSpeaking: boolean;
  mouthOpenness: number;
  viseme: Viseme;
  activeWordIndex: number; // 0 = none, 1 = How, 2 = are, 3 = you?
  error: string | null;
  speak: (text?: string) => Promise<void>;
  stop: () => void;
  unlockAudio: () => void;
  clearError: () => void;
}

function getGreetingWordIndex(progress: number): number {
  if (progress < 0.37) return 1;
  if (progress < 0.64) return 2;
  return 3;
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binaryString = window.atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes.buffer;
}

export function useAvatarSpeech({
  voiceName,
  deliveryStyle,
  playbackRate,
  engine,
}: UseAvatarSpeechParams): AvatarSpeechState {
  const [isLoading, setIsLoading] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [mouthOpenness, setMouthOpenness] = useState(0);
  const [viseme, setViseme] = useState<Viseme>("rest");
  const [activeWordIndex, setActiveWordIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const htmlAudioHandleRef = useRef<HtmlAudioPlaybackHandle | null>(null);
  const rafRef = useRef<number | null>(null);
  const clientAudioCacheRef = useRef<Map<string, string>>(new Map());
  const sessionIdRef = useRef(0);

  const stop = useCallback(() => {
    sessionIdRef.current += 1;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (htmlAudioHandleRef.current) {
      htmlAudioHandleRef.current.stop();
      htmlAudioHandleRef.current = null;
    }
    if (sourceRef.current) {
      try {
        sourceRef.current.onended = null;
        sourceRef.current.stop();
        sourceRef.current.disconnect();
      } catch {
        // Already stopped
      }
      sourceRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    setIsLoading(false);
    setIsSpeaking(false);
    setMouthOpenness(0);
    setViseme("rest");
    setActiveWordIndex(0);
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.getVoices();
      const handleVoicesChanged = () => {
        window.speechSynthesis.getVoices();
      };
      window.speechSynthesis.addEventListener(
        "voiceschanged",
        handleVoicesChanged
      );
      return () => {
        window.speechSynthesis.removeEventListener(
          "voiceschanged",
          handleVoicesChanged
        );
        stop();
        if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
          void audioCtxRef.current.close();
        }
      };
    }

    return () => {
      stop();
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        void audioCtxRef.current.close();
      }
    };
  }, [stop]);

  const clearError = useCallback(() => setError(null), []);

  const speakWithBrowser = useCallback(
    (currentSession: number, textToSpeak: string) => {
      if (typeof window === "undefined" || !("speechSynthesis" in window)) {
        setError("Browser speech synthesis is not supported in this browser.");
        return;
      }

      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      const isElderMale = voiceName === "Charon";
      const isMalePersona =
        isElderMale || voiceName === "Fenrir" || voiceName === "Puck";
      const effectiveRate = isElderMale ? playbackRate * 0.92 : playbackRate;
      utterance.rate = effectiveRate;
      const basePitch = isElderMale ? 0.78 : isMalePersona ? 0.88 : 1.04;
      utterance.pitch =
        deliveryStyle === "cheerful"
          ? basePitch + 0.06
          : deliveryStyle === "playful"
            ? basePitch + 0.04
            : deliveryStyle === "calm"
              ? basePitch - 0.04
              : basePitch;

      const voices = window.speechSynthesis.getVoices();
      const maleVoicePattern =
        /\b(male|david|daniel|alex|mark|george|ravi|prabhat|rishi|hemant|aditya|arjun|guy|ryan|james|andrew|christopher|arthur)\b/i;
      const femaleVoicePattern =
        /\b(female|samantha|victoria|karen|zira|hazel|susan|aria|jenny|natasha|heera|kalpana|veena|neerja|lekha|priya|aditi)\b/i;

      const selectedVoice = isMalePersona
        ? voices.find(
            (v) =>
              v.lang.toLowerCase().startsWith("en-in") &&
              maleVoicePattern.test(v.name)
          ) ??
          voices.find(
            (v) =>
              v.lang.toLowerCase().startsWith("en-in") &&
              !femaleVoicePattern.test(v.name)
          ) ??
          voices.find(
            (v) => v.lang.startsWith("en") && maleVoicePattern.test(v.name)
          ) ??
          voices.find(
            (v) =>
              v.lang.startsWith("en") &&
              v.localService &&
              !femaleVoicePattern.test(v.name)
          ) ??
          voices.find(
            (v) => v.lang.startsWith("en") && !femaleVoicePattern.test(v.name)
          ) ??
          voices.find((v) => v.lang.startsWith("en"))
        : voices.find((v) => v.lang.startsWith("en") && v.localService) ??
          voices.find((v) => v.lang.startsWith("en"));
      if (selectedVoice) {
        utterance.voice = selectedVoice;
      }

      const sequence = textToVisemeSequence(textToSpeak);
      const isGreeting = textToSpeak.trim().toLowerCase() === "how are you?";
      const wordCount = Math.max(1, textToSpeak.trim().split(/\s+/).length);
      const estimatedDurationMs = Math.max(
        780,
        (wordCount * 310) / effectiveRate
      );
      let startTime = performance.now();
      let charProgress = 0;

      utterance.onboundary = (event) => {
        if (sessionIdRef.current !== currentSession) return;
        if (textToSpeak.length > 0) {
          charProgress = Math.min(1, event.charIndex / textToSpeak.length);
        }
      };

      const animateTimedVisemes = (now: number) => {
        if (sessionIdRef.current !== currentSession) return;
        const elapsed = now - startTime;
        const timeProgress = Math.min(elapsed / estimatedDurationMs, 1);
        const progress = Math.max(timeProgress, charProgress);

        const seqIdx = Math.min(
          sequence.length - 1,
          Math.floor(progress * sequence.length)
        );
        const nextViseme = sequence[seqIdx] ?? "rest";
        const pulse = Math.abs(Math.sin(elapsed * 0.017 * effectiveRate));
        const openness =
          nextViseme === "rest" || nextViseme === "M"
            ? 0
            : nextViseme === "F" || nextViseme === "V"
              ? 0.28 + pulse * 0.16
              : 0.32 + pulse * 0.56;

        setMouthOpenness(openness);
        setViseme(nextViseme);
        setActiveWordIndex(isGreeting ? getGreetingWordIndex(progress) : 0);

        rafRef.current = requestAnimationFrame(animateTimedVisemes);
      };

      utterance.onstart = () => {
        if (sessionIdRef.current !== currentSession) return;
        startTime = performance.now();
        setIsSpeaking(true);
        rafRef.current = requestAnimationFrame(animateTimedVisemes);
      };

      utterance.onend = () => {
        if (sessionIdRef.current !== currentSession) return;
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        // Stop mouth animation immediately when speech ends
        setMouthOpenness(0);
        setViseme("rest");
        setIsSpeaking(false);
        setActiveWordIndex(0);
      };

      utterance.onerror = () => {
        if (sessionIdRef.current !== currentSession) return;
        stop();
      };

      setIsSpeaking(true);
      window.speechSynthesis.speak(utterance);
      rafRef.current = requestAnimationFrame(animateTimedVisemes);
    },
    [deliveryStyle, playbackRate, stop, voiceName]
  );

  const speak = useCallback(
    async (text = "How are you?") => {
      const cleanText = text.trim() || "How are you?";
      const isGreeting = cleanText.toLowerCase() === "how are you?";

      stop();
      const currentSession = sessionIdRef.current;
      setError(null);

      if (engine === "browser") {
        speakWithBrowser(currentSession, cleanText);
        return;
      }

      // Unlock AudioContext immediately within user gesture before async network fetch
      try {
        const AudioCtx = getAudioContextConstructor();
        if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
          audioCtxRef.current = new AudioCtx();
        }
        void unlockAudioContext(audioCtxRef.current);
      } catch {
        // Ignore; fallback handles playback
      }

      const cacheKey = `${voiceName}:${deliveryStyle}:${cleanText}`;
      let audioBase64 = clientAudioCacheRef.current.get(cacheKey);

      if (!audioBase64) {
        setIsLoading(true);
        try {
          const res = await fetch("/api/speak", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              voiceName,
              style: deliveryStyle,
              text: cleanText,
            }),
          });

          const payload = (await res.json()) as {
            audioBase64?: string;
            error?: string;
          };

          if (sessionIdRef.current !== currentSession) return;

          if (!res.ok || !payload.audioBase64) {
            setIsLoading(false);
            setError(
              payload.error ||
                "Could not generate studio voice audio right now."
            );
            return;
          }

          audioBase64 = payload.audioBase64;
          if (clientAudioCacheRef.current.size >= 40) {
            const firstKey = clientAudioCacheRef.current.keys().next().value;
            if (firstKey !== undefined) {
              clientAudioCacheRef.current.delete(firstKey);
            }
          }
          clientAudioCacheRef.current.set(cacheKey, audioBase64);
        } catch (err: unknown) {
          if (sessionIdRef.current !== currentSession) return;
          setIsLoading(false);
          setError(
            err instanceof Error
              ? `Network error reaching voice studio: ${err.message}`
              : "Network error reaching voice studio."
          );
          return;
        }
        setIsLoading(false);
      }

      if (sessionIdRef.current !== currentSession) return;

      const effectivePlaybackRate =
        voiceName === "Charon" ? playbackRate * 0.92 : playbackRate;

      const playViaElement = () => {
        if (sessionIdRef.current !== currentSession) return;
        setIsSpeaking(true);
        htmlAudioHandleRef.current = playAudioViaHtmlElement({
          base64Audio: audioBase64,
          mimeType: "audio/wav",
          playbackRate: effectivePlaybackRate,
          textForVisemes: cleanText,
          onFrame: (openness, nextViseme, progress) => {
            if (sessionIdRef.current !== currentSession) return;
            setMouthOpenness(openness);
            setViseme(nextViseme);
            setActiveWordIndex(isGreeting ? getGreetingWordIndex(progress) : 0);
          },
          onEnd: () => {
            if (sessionIdRef.current !== currentSession) return;
            htmlAudioHandleRef.current = null;
            setMouthOpenness(0);
            setViseme("rest");
            setIsSpeaking(false);
            setActiveWordIndex(0);
          },
          onError: (err) => {
            if (sessionIdRef.current !== currentSession) return;
            htmlAudioHandleRef.current = null;
            setError(`Audio playback failed: ${err.message}`);
            setIsSpeaking(false);
            setMouthOpenness(0);
            setViseme("rest");
          },
        });
      };

      try {
        const AudioCtx = getAudioContextConstructor();
        if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
          audioCtxRef.current = new AudioCtx();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === "suspended") {
          await ctx.resume();
        }

        if (ctx.state !== "running") {
          playViaElement();
          return;
        }

        const arrayBuffer = base64ToArrayBuffer(audioBase64);
        const decodedBuffer = await ctx.decodeAudioData(arrayBuffer);

        if (sessionIdRef.current !== currentSession) return;

        const source = ctx.createBufferSource();
        source.buffer = decodedBuffer;
        source.playbackRate.value = effectivePlaybackRate;

        const gain = ctx.createGain();
        gain.gain.value = 1.0;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.35;

        source.connect(gain);
        gain.connect(analyser);
        analyser.connect(ctx.destination);
        sourceRef.current = source;

        const timeData = new Uint8Array(analyser.fftSize);
        const freqData = new Uint8Array(analyser.frequencyBinCount);
        const effectiveDuration = decodedBuffer.duration / effectivePlaybackRate;
        const startTime = ctx.currentTime;
        let smoothedOpenness = 0;
        let currentViseme: Viseme = "rest";

        setIsSpeaking(true);

        const updateLipSync = () => {
          if (sessionIdRef.current !== currentSession) return;
          const elapsed = ctx.currentTime - startTime;
          const progress = Math.min(Math.max(elapsed / effectiveDuration, 0), 1);

          const reading = analyzeAudioViseme(
            analyser,
            ctx.sampleRate,
            timeData,
            freqData,
            smoothedOpenness,
            currentViseme
          );
          smoothedOpenness = reading.openness;
          currentViseme = reading.viseme;

          setMouthOpenness(reading.openness);
          setViseme(reading.viseme);
          setActiveWordIndex(isGreeting ? getGreetingWordIndex(progress) : 0);

          if (progress < 1) {
            rafRef.current = requestAnimationFrame(updateLipSync);
          }
        };

        source.onended = () => {
          if (sessionIdRef.current !== currentSession) return;
          if (rafRef.current !== null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
          }
          // Stop mouth animation immediately when speech ends
          setMouthOpenness(0);
          setViseme("rest");
          setIsSpeaking(false);
          setActiveWordIndex(0);
        };

        source.start(0);
        rafRef.current = requestAnimationFrame(updateLipSync);
      } catch {
        if (sessionIdRef.current !== currentSession) return;
        playViaElement();
      }
    },
    [deliveryStyle, engine, playbackRate, speakWithBrowser, stop, voiceName]
  );

  const unlockAudio = useCallback(() => {
    try {
      const AudioCtx = getAudioContextConstructor();
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new AudioCtx();
      }
      void unlockAudioContext(audioCtxRef.current);
    } catch {
      // Ignore
    }
  }, []);

  return {
    isLoading,
    isSpeaking,
    mouthOpenness,
    viseme,
    activeWordIndex,
    error,
    speak,
    stop,
    unlockAudio,
    clearError,
  };
}
