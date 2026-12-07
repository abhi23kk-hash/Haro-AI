import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AssistantState,
  ConversationMessage,
  DeliveryStyle,
  GroundingSource,
  Viseme,
  VoiceName,
} from "../types/avatar";
import {
  analyzeAudioViseme,
  base64ToUint8Array,
  downsampleToPcm16Base64,
  encodeFloat32ToWav16k,
  getAudioContextConstructor,
  playAudioViaHtmlElement,
  uint8ArrayToBase64,
  unlockAudioContext,
  type HtmlAudioPlaybackHandle,
} from "../utils/audioPlayback";

interface UseLiveAssistantParams {
  voiceName: VoiceName;
  deliveryStyle: DeliveryStyle;
  avatarName: string;
  onBeforeStart?: () => void;
}

export interface LiveAssistantController {
  isConnected: boolean;
  isConnecting: boolean;
  isMuted: boolean;
  isSpeaking: boolean;
  isThinking: boolean;
  thinkingStage: string | null;
  isHearingSpeech: boolean;
  liveState: AssistantState;
  mouthOpenness: number;
  viseme: Viseme;
  micLevel: number;
  messages: ConversationMessage[];
  error: string | null;
  startLiveSession: () => Promise<void>;
  stopLiveSession: () => void;
  toggleMute: () => void;
  finishSpeakingNow: () => void;
  sendTextPrompt: (text: string) => Promise<string | null>;
  clearError: () => void;
  clearMessages: () => void;
}

function pcmChunksToWavBase64(pcmChunks: Uint8Array[], sampleRate = 24000): string {
  let total = 0;
  for (const c of pcmChunks) total += c.byteLength;
  const wav = new Uint8Array(44 + total);
  const view = new DataView(wav.buffer);
  const writeStr = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(pos + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + total, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, total, true);
  let offset = 44;
  for (const c of pcmChunks) {
    wav.set(c, offset);
    offset += c.byteLength;
  }
  return uint8ArrayToBase64(wav);
}

function decodePcm16ToAudioBuffer(
  ctx: AudioContext,
  base64: string,
  sampleRate = 24000
): AudioBuffer {
  const bytes = base64ToUint8Array(base64);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const buffer = ctx.createBuffer(1, Math.max(1, sampleCount), sampleRate);
  const channel = buffer.getChannelData(0);
  const view = new DataView(bytes.buffer);

  for (let i = 0; i < sampleCount; i++) {
    const sample = view.getInt16(i * 2, true);
    channel[i] = sample / 32768;
  }
  return buffer;
}

export function useLiveAssistant({
  voiceName,
  deliveryStyle,
  avatarName,
  onBeforeStart,
}: UseLiveAssistantParams): LiveAssistantController {
  const [isConnected, setIsConnected] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [thinkingStage, setThinkingStage] = useState<string | null>(null);
  const [isHearingSpeech, setIsHearingSpeech] = useState(false);
  const [mouthOpenness, setMouthOpenness] = useState(0);
  const [viseme, setViseme] = useState<Viseme>("rest");
  const [micLevel, setMicLevel] = useState(0);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const inputSilentGainRef = useRef<GainNode | null>(null);
  const turnBasedModeRef = useRef(false);
  const isThinkingRef = useRef(false);
  const isSpeakingRef = useRef(false);
  const lastSpokeEndedAtRef = useRef(0);
  const messagesRef = useRef<ConversationMessage[]>([]);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const outputGainRef = useRef<GainNode | null>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const htmlAudioHandleRef = useRef<HtmlAudioPlaybackHandle | null>(null);
  const lipRafRef = useRef<number | null>(null);
  const isMutedRef = useRef(false);
  const isConnectedRef = useRef(false);
  const smoothedOpenRef = useRef(0);
  const currentVisemeRef = useRef<Viseme>("rest");
  const pendingSourcesRef = useRef<GroundingSource[]>([]);
  const flushUtteranceRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    isThinkingRef.current = isThinking;
  }, [isThinking]);

  useEffect(() => {
    isSpeakingRef.current = isSpeaking;
  }, [isSpeaking]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const stopOutputPlayback = useCallback(() => {
    if (htmlAudioHandleRef.current) {
      htmlAudioHandleRef.current.stop();
      htmlAudioHandleRef.current = null;
    }
    for (const src of activeSourcesRef.current) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    }
    if (lipRafRef.current !== null) {
      cancelAnimationFrame(lipRafRef.current);
      lipRafRef.current = null;
    }
    smoothedOpenRef.current = 0;
    currentVisemeRef.current = "rest";
    if (isSpeakingRef.current) {
      lastSpokeEndedAtRef.current = performance.now();
    }
    isSpeakingRef.current = false;
    setIsSpeaking(false);
    setMouthOpenness(0);
    setViseme("rest");
  }, []);

  const teardownAudioAndSocket = useCallback(() => {
    isConnectedRef.current = false;
    turnBasedModeRef.current = false;
    flushUtteranceRef.current = null;
    stopOutputPlayback();

    if (processorRef.current) {
      try {
        processorRef.current.onaudioprocess = null;
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current = null;
    }

    if (inputSilentGainRef.current) {
      try {
        inputSilentGainRef.current.disconnect();
      } catch {
        // Ignore
      }
      inputSilentGainRef.current = null;
    }

    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
    }

    if (inputCtxRef.current && inputCtxRef.current.state !== "closed") {
      void inputCtxRef.current.close();
      inputCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onerror = null;
        wsRef.current.onclose = null;
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }

    isThinkingRef.current = false;
    setIsConnected(false);
    setIsConnecting(false);
    setIsThinking(false);
    setThinkingStage(null);
    setIsHearingSpeech(false);
    setMicLevel(0);
  }, [stopOutputPlayback]);

  useEffect(() => {
    return () => {
      teardownAudioAndSocket();
      if (outputCtxRef.current && outputCtxRef.current.state !== "closed") {
        void outputCtxRef.current.close();
        outputCtxRef.current = null;
      }
    };
  }, [teardownAudioAndSocket]);

  const ensureOutputAudioReady = useCallback(async () => {
    const AudioCtx = getAudioContextConstructor();
    if (!outputCtxRef.current || outputCtxRef.current.state === "closed") {
      outputCtxRef.current = new AudioCtx();
      outputGainRef.current = null;
      outputAnalyserRef.current = null;
    }
    const outCtx = outputCtxRef.current;
    if (!outputAnalyserRef.current || !outputGainRef.current) {
      const gain = outCtx.createGain();
      gain.gain.value = 1.0;
      const analyser = outCtx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.35;
      gain.connect(analyser);
      analyser.connect(outCtx.destination);
      outputGainRef.current = gain;
      outputAnalyserRef.current = analyser;
    }
    await unlockAudioContext(outCtx);
    return outCtx;
  }, []);

  const ensureOutputLoopRunning = useCallback(() => {
    if (lipRafRef.current !== null) return;
    const analyser = outputAnalyserRef.current;
    const ctx = outputCtxRef.current;
    if (!analyser || !ctx) return;

    const timeData = new Uint8Array(analyser.fftSize);
    const freqData = new Uint8Array(analyser.frequencyBinCount);

    const tick = () => {
      if (activeSourcesRef.current.size === 0) {
        lipRafRef.current = null;
        smoothedOpenRef.current = 0;
        currentVisemeRef.current = "rest";
        if (isSpeakingRef.current) {
          lastSpokeEndedAtRef.current = performance.now();
        }
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        setMouthOpenness(0);
        setViseme("rest");
        return;
      }

      const reading = analyzeAudioViseme(
        analyser,
        ctx.sampleRate,
        timeData,
        freqData,
        smoothedOpenRef.current,
        currentVisemeRef.current
      );
      smoothedOpenRef.current = reading.openness;
      currentVisemeRef.current = reading.viseme;

      isSpeakingRef.current = true;
      setIsSpeaking(true);
      setMouthOpenness(reading.openness);
      setViseme(reading.viseme);

      lipRafRef.current = requestAnimationFrame(tick);
    };

    lipRafRef.current = requestAnimationFrame(tick);
  }, []);

  const schedulePcmAudioChunk = useCallback(
    (base64Audio: string) => {
      const ctx = outputCtxRef.current;
      const gain = outputGainRef.current;
      if (!ctx || !gain) return;

      if (ctx.state === "suspended") {
        void ctx.resume();
      }

      const effectiveRate = voiceName === "Charon" ? 0.92 : 1.0;
      const buffer = decodePcm16ToAudioBuffer(ctx, base64Audio, 24000);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = effectiveRate;
      source.connect(gain);

      const now = ctx.currentTime;
      if (nextStartTimeRef.current < now + 0.02) {
        nextStartTimeRef.current = now + 0.025;
      }

      const startAt = nextStartTimeRef.current;
      nextStartTimeRef.current = startAt + buffer.duration / effectiveRate;

      isSpeakingRef.current = true;
      setIsSpeaking(true);
      activeSourcesRef.current.add(source);
      source.onended = () => {
        activeSourcesRef.current.delete(source);
        if (activeSourcesRef.current.size === 0) {
          lastSpokeEndedAtRef.current = performance.now();
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          setMouthOpenness(0);
          setViseme("rest");
        }
      };

      source.start(startAt);
      ensureOutputLoopRunning();
    },
    [ensureOutputLoopRunning, voiceName]
  );

  const playEncodedAudioBase64 = useCallback(
    async (base64Audio: string, replyText?: string) => {
      const effectiveRate = voiceName === "Charon" ? 0.92 : 1.0;

      const playViaElement = () => {
        if (!isConnectedRef.current) return;
        stopOutputPlayback();
        isSpeakingRef.current = true;
        setIsSpeaking(true);
        htmlAudioHandleRef.current = playAudioViaHtmlElement({
          base64Audio,
          mimeType: "audio/wav",
          playbackRate: effectiveRate,
          textForVisemes: replyText || "Hello there",
          onFrame: (openness, nextViseme) => {
            if (!isConnectedRef.current) return;
            setMouthOpenness(openness);
            setViseme(nextViseme);
          },
          onEnd: () => {
            htmlAudioHandleRef.current = null;
            lastSpokeEndedAtRef.current = performance.now();
            isSpeakingRef.current = false;
            setIsSpeaking(false);
            setMouthOpenness(0);
            setViseme("rest");
          },
          onError: (err) => {
            htmlAudioHandleRef.current = null;
            lastSpokeEndedAtRef.current = performance.now();
            isSpeakingRef.current = false;
            setIsSpeaking(false);
            setMouthOpenness(0);
            setViseme("rest");
            setError(`Audio playback failed: ${err.message}`);
          },
        });
      };

      try {
        const ctx = await ensureOutputAudioReady();
        const gain = outputGainRef.current;
        if (!gain || ctx.state !== "running") {
          playViaElement();
          return;
        }

        const bytes = base64ToUint8Array(base64Audio);
        const decodedBuffer = await ctx.decodeAudioData(
          bytes.buffer.slice(0) as ArrayBuffer
        );
        if (!isConnectedRef.current) return;

        stopOutputPlayback();
        const source = ctx.createBufferSource();
        source.buffer = decodedBuffer;
        source.playbackRate.value = effectiveRate;
        source.connect(gain);

        isSpeakingRef.current = true;
        setIsSpeaking(true);
        activeSourcesRef.current.add(source);
        source.onended = () => {
          activeSourcesRef.current.delete(source);
          if (activeSourcesRef.current.size === 0) {
            lastSpokeEndedAtRef.current = performance.now();
            isSpeakingRef.current = false;
            setIsSpeaking(false);
            setMouthOpenness(0);
            setViseme("rest");
          }
        };

        source.start(0);
        ensureOutputLoopRunning();
      } catch {
        playViaElement();
      }
    },
    [ensureOutputAudioReady, ensureOutputLoopRunning, stopOutputPlayback, voiceName]
  );

  const upsertTranscriptMessage = useCallback(
    (role: "user" | "assistant", textChunk: string, sources?: GroundingSource[]) => {
      const cleaned = textChunk;
      if (!cleaned.trim() && (!sources || sources.length === 0)) return;
      setMessages((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.role === role && Date.now() - last.timestamp < 8000) {
          const updated: ConversationMessage = {
            ...last,
            text: cleaned.trim() ? `${last.text}${cleaned}` : last.text,
            sources: sources && sources.length > 0 ? sources : last.sources,
            timestamp: Date.now(),
          };
          return [...prev.slice(0, -1), updated];
        }
        return [
          ...prev.slice(-24),
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            role,
            text: cleaned,
            sources,
            timestamp: Date.now(),
          },
        ];
      });
    },
    []
  );

  const runGeminiVoiceTurn = useCallback(
    async (promptText: string) => {
      const cleanPrompt = promptText.trim();
      if (!cleanPrompt || !isConnectedRef.current) return;

      setMessages((prev) => [
        ...prev.slice(-24),
        {
          id: `${Date.now()}-u`,
          role: "user",
          text: cleanPrompt,
          timestamp: Date.now(),
        },
      ]);
      isThinkingRef.current = true;
      setIsThinking(true);

      try {
        const askRes = await fetch("/api/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: cleanPrompt,
            avatarName,
            style: deliveryStyle,
            history: messagesRef.current.slice(-8).map((m) => ({
              role: m.role,
              text: m.text,
            })),
          }),
        });

        const askPayload = (await askRes.json()) as {
          reply?: string;
          sources?: GroundingSource[];
          error?: string;
        };

        if (!isConnectedRef.current) return;

        if (!askRes.ok || !askPayload.reply) {
          isThinkingRef.current = false;
          setIsThinking(false);
          setError(
            askPayload.error || "Unable to get a response right now. Please retry."
          );
          return;
        }

        const replyText = askPayload.reply;
        setMessages((prev) => [
          ...prev.slice(-24),
          {
            id: `${Date.now()}-a`,
            role: "assistant",
            text: replyText,
            sources: askPayload.sources,
            timestamp: Date.now(),
          },
        ]);

        const speakRes = await fetch("/api/speak", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            voiceName,
            style: deliveryStyle,
            text: replyText,
          }),
        });

        const speakPayload = (await speakRes.json()) as {
          audioBase64?: string;
          error?: string;
        };

        isThinkingRef.current = false;
        setIsThinking(false);

        if (!isConnectedRef.current) return;

        if (!speakRes.ok || !speakPayload.audioBase64) {
          setError(
            speakPayload.error ||
              "Could not generate voice audio for the response."
          );
          return;
        }

        await playEncodedAudioBase64(speakPayload.audioBase64, replyText);
      } catch (err: unknown) {
        isThinkingRef.current = false;
        setIsThinking(false);
        setError(
          err instanceof Error
            ? `Voice conversation error: ${err.message}`
            : "Voice conversation failed."
        );
      }
    },
    [avatarName, deliveryStyle, playEncodedAudioBase64, voiceName]
  );

  const startLiveSession = useCallback(async () => {
    onBeforeStart?.();
    teardownAudioAndSocket();
    setError(null);
    setIsConnecting(true);

    try {
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices?.getUserMedia
      ) {
        throw new Error(
          "Microphone access is not available in this browser context."
        );
      }

      // Unlock native-rate output AudioContext synchronously inside click gesture
      await ensureOutputAudioReady();

      let provider: "cloudflare" | "gemini" | "none" = "gemini";
      try {
        const statusRes = await fetch("/api/voice-status");
        if (statusRes.ok) {
          const statusData = (await statusRes.json()) as {
            provider?: "cloudflare" | "gemini" | "none";
          };
          if (statusData.provider) {
            provider = statusData.provider;
          }
        }
      } catch {
        // Default to Gemini
      }

      if (provider === "none") {
        throw new Error(
          "Gemini API key is not configured in Settings > Secrets yet."
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;

      const AudioCtx = getAudioContextConstructor();
      const inputCtx = new AudioCtx();
      inputCtxRef.current = inputCtx;
      if (inputCtx.state === "suspended") {
        await inputCtx.resume();
      }

      const inputSampleRate = inputCtx.sampleRate;
      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;

      processorRef.current = processor;
      inputSilentGainRef.current = silentGain;

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);

      // Adaptive VAD + 750ms PCM pre-roll state for turn-based Gemini voice
      const preRollMaxSamples = Math.floor(inputSampleRate * 0.75);
      let preRollChunks: Float32Array[] = [];
      let preRollSamples = 0;
      let utteranceChunks: Float32Array[] = [];
      let utteranceSamples = 0;
      let isRecordingUtterance = false;
      let utteranceStart = 0;
      let lastSpeechAt = 0;
      let noiseFloor = 0.006;

      const submitUtterance = (chunksToSend: Float32Array[]) => {
        if (chunksToSend.length === 0 || !isConnectedRef.current) return;
        const wavBuffer = encodeFloat32ToWav16k(
          chunksToSend,
          inputSampleRate,
          16000
        );
        if (wavBuffer.byteLength < 2000) return;

        isThinkingRef.current = true;
        setIsThinking(true);
        setThinkingStage("Understanding...");
        setIsHearingSpeech(false);

        const audioBase64 = uint8ArrayToBase64(new Uint8Array(wavBuffer));

        void (async () => {
          try {
            const res = await fetch("/api/voice-turn", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                audioBase64,
                mimeType: "audio/wav",
                voiceName,
                style: deliveryStyle,
                avatarName,
                history: messagesRef.current.slice(-8).map((m) => ({
                  role: m.role,
                  text: m.text,
                })),
              }),
            });

            if (!res.ok || !res.body) {
              const errPayload = (await res.json().catch(() => ({}))) as {
                error?: string;
              };
              isThinkingRef.current = false;
              setIsThinking(false);
              setThinkingStage(null);
              setError(
                errPayload.error || "Could not process voice question."
              );
              return;
            }

            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let lineBuffer = "";
            let replyText = "";
            let gotAudio = false;
            const fallbackPcmChunks: Uint8Array[] = [];

            const handleNdjsonLine = async (rawLine: string) => {
              const trimmed = rawLine.trim();
              if (!trimmed || !isConnectedRef.current) return;
              let msg: {
                type?: string;
                text?: string;
                data?: string;
                sources?: GroundingSource[];
                error?: string;
              };
              try {
                msg = JSON.parse(trimmed);
              } catch {
                return;
              }

              if (msg.type === "silent") {
                isThinkingRef.current = false;
                setIsThinking(false);
                setThinkingStage(null);
              } else if (msg.type === "transcript" && msg.text) {
                setThinkingStage("Crafting reply...");
                setMessages((prev) => [
                  ...prev.slice(-24),
                  {
                    id: `${Date.now()}-u`,
                    role: "user",
                    text: msg.text!,
                    timestamp: Date.now(),
                  },
                ]);
              } else if (msg.type === "reply" && msg.text) {
                replyText = msg.text;
                setThinkingStage("Starting voice...");
                setMessages((prev) => [
                  ...prev.slice(-24),
                  {
                    id: `${Date.now()}-a`,
                    role: "assistant",
                    text: replyText,
                    sources: msg.sources,
                    timestamp: Date.now(),
                  },
                ]);
              } else if (msg.type === "audioChunk" && msg.data) {
                gotAudio = true;
                isThinkingRef.current = false;
                setIsThinking(false);
                setThinkingStage(null);
                const outCtx = outputCtxRef.current;
                if (outCtx && outCtx.state === "running") {
                  schedulePcmAudioChunk(msg.data);
                } else {
                  fallbackPcmChunks.push(base64ToUint8Array(msg.data));
                }
              } else if (msg.type === "audioWav" && msg.data) {
                gotAudio = true;
                isThinkingRef.current = false;
                setIsThinking(false);
                setThinkingStage(null);
                await playEncodedAudioBase64(msg.data, replyText);
              } else if (msg.type === "error") {
                isThinkingRef.current = false;
                setIsThinking(false);
                setThinkingStage(null);
                setError(msg.error || "Voice conversation failed.");
              } else if (msg.type === "done") {
                isThinkingRef.current = false;
                setIsThinking(false);
                setThinkingStage(null);
                if (fallbackPcmChunks.length > 0 && isConnectedRef.current) {
                  const wavB64 = pcmChunksToWavBase64(fallbackPcmChunks, 24000);
                  await playEncodedAudioBase64(wavB64, replyText);
                } else if (!gotAudio && replyText) {
                  setError("Voice audio was empty. Please try again.");
                }
              }
            };

            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              lineBuffer += decoder.decode(value, { stream: true });
              let nlIdx = lineBuffer.indexOf("\n");
              while (nlIdx !== -1) {
                const line = lineBuffer.slice(0, nlIdx);
                lineBuffer = lineBuffer.slice(nlIdx + 1);
                await handleNdjsonLine(line);
                nlIdx = lineBuffer.indexOf("\n");
              }
            }
            if (lineBuffer.trim()) {
              await handleNdjsonLine(lineBuffer);
            }
          } catch (err: unknown) {
            isThinkingRef.current = false;
            setIsThinking(false);
            setThinkingStage(null);
            setError(
              err instanceof Error
                ? `Voice conversation error: ${err.message}`
                : "Voice conversation failed."
            );
          }
        })();
      };

      flushUtteranceRef.current = () => {
        if (!isRecordingUtterance || !turnBasedModeRef.current) return;
        isRecordingUtterance = false;
        setIsHearingSpeech(false);
        const chunksToSend = utteranceChunks;
        utteranceChunks = [];
        utteranceSamples = 0;
        if (chunksToSend.length > 0) {
          submitUtterance(chunksToSend);
        }
      };

      processor.onaudioprocess = (e) => {
        const channel = e.inputBuffer.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < channel.length; i += 2) {
          sum += channel[i] * channel[i];
        }
        const rms = Math.sqrt(sum / Math.max(1, channel.length / 2));
        const level = Math.min(1, rms * 8);
        setMicLevel(isMutedRef.current ? 0 : level);

        if (!isConnectedRef.current || isMutedRef.current) {
          return;
        }

        // Direct streaming path when Gemini Live WebSocket is active
        if (
          !turnBasedModeRef.current &&
          wsRef.current &&
          wsRef.current.readyState === WebSocket.OPEN
        ) {
          const base64 = downsampleToPcm16Base64(channel, inputSampleRate, 16000);
          wsRef.current.send(JSON.stringify({ type: "audio", data: base64 }));
          return;
        }

        if (!turnBasedModeRef.current) return;

        const now = performance.now();
        const inEchoCooldown = now - lastSpokeEndedAtRef.current < 450;
        const busy =
          isThinkingRef.current || isSpeakingRef.current || inEchoCooldown;

        if (busy) {
          if (isRecordingUtterance) {
            isRecordingUtterance = false;
            setIsHearingSpeech(false);
            utteranceChunks = [];
            utteranceSamples = 0;
          }
          preRollChunks = [];
          preRollSamples = 0;
          return;
        }

        const frameCopy = new Float32Array(channel);
        const speechThreshold = Math.max(0.011, noiseFloor * 2.4);

        if (!isRecordingUtterance) {
          preRollChunks.push(frameCopy);
          preRollSamples += frameCopy.length;
          while (preRollSamples > preRollMaxSamples && preRollChunks.length > 1) {
            const removed = preRollChunks.shift();
            if (removed) preRollSamples -= removed.length;
          }

          if (rms > speechThreshold) {
            isRecordingUtterance = true;
            utteranceStart = now;
            lastSpeechAt = now;
            utteranceChunks = [...preRollChunks];
            utteranceSamples = preRollSamples;
            preRollChunks = [];
            preRollSamples = 0;
            setIsHearingSpeech(true);
          } else {
            noiseFloor = Math.min(
              0.025,
              Math.max(0.0025, noiseFloor * 0.96 + rms * 0.04)
            );
          }
        } else {
          utteranceChunks.push(frameCopy);
          utteranceSamples += frameCopy.length;

          if (rms > speechThreshold * 0.72) {
            lastSpeechAt = now;
          }

          const silenceMs = now - lastSpeechAt;
          const totalMs = now - utteranceStart;

          if (silenceMs > 750 || totalMs > 15000) {
            isRecordingUtterance = false;
            setIsHearingSpeech(false);
            const chunksToSend = utteranceChunks;
            const recordedSamples = utteranceSamples;
            utteranceChunks = [];
            utteranceSamples = 0;

            if (recordedSamples > inputSampleRate * 0.35) {
              submitUtterance(chunksToSend);
            }
          }
        }
      };

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const params = new URLSearchParams({
        voiceName,
        style: deliveryStyle,
        avatarName,
      });
      const ws = new WebSocket(
        `${protocol}//${window.location.host}/api/live?${params.toString()}`
      );
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type?: string;
            data?: string;
            text?: string;
            active?: boolean;
            sources?: GroundingSource[];
            error?: string;
          };

          if (msg.type === "ready") {
            turnBasedModeRef.current = false;
            isConnectedRef.current = true;
            setIsConnecting(false);
            setIsConnected(true);
            setIsMuted(false);
            isMutedRef.current = false;
          } else if (msg.type === "fallback") {
            ws.onopen = null;
            ws.onmessage = null;
            ws.onerror = null;
            ws.onclose = null;
            try {
              ws.close();
            } catch {
              // Ignore
            }
            wsRef.current = null;
            turnBasedModeRef.current = true;
            isConnectedRef.current = true;
            setIsConnecting(false);
            setIsConnected(true);
            setIsMuted(false);
            isMutedRef.current = false;
          } else if (msg.type === "audio" && msg.data) {
            isThinkingRef.current = false;
            setIsThinking(false);
            schedulePcmAudioChunk(msg.data);
          } else if (msg.type === "interrupted") {
            stopOutputPlayback();
          } else if (msg.type === "thinking") {
            const active = Boolean(msg.active);
            isThinkingRef.current = active;
            setIsThinking(active);
          } else if (msg.type === "inputTranscript" && msg.text) {
            upsertTranscriptMessage("user", msg.text);
          } else if (msg.type === "outputTranscript" && msg.text) {
            const attached = pendingSourcesRef.current;
            pendingSourcesRef.current = [];
            upsertTranscriptMessage(
              "assistant",
              msg.text,
              attached.length > 0 ? attached : undefined
            );
          } else if (msg.type === "sources" && Array.isArray(msg.sources)) {
            pendingSourcesRef.current = msg.sources;
            upsertTranscriptMessage("assistant", "", msg.sources);
          } else if (msg.type === "turnComplete") {
            isThinkingRef.current = false;
            setIsThinking(false);
          } else if (msg.type === "error") {
            setError(
              msg.error || "Live voice session encountered a connection error."
            );
            teardownAudioAndSocket();
          } else if (msg.type === "closed") {
            teardownAudioAndSocket();
          }
        } catch {
          // Ignore invalid JSON message
        }
      };

      ws.onerror = () => {
        setError("Unable to reach the Live voice service. Please retry.");
        teardownAudioAndSocket();
      };

      ws.onclose = () => {
        if (isConnectedRef.current && !turnBasedModeRef.current) {
          teardownAudioAndSocket();
        } else if (!turnBasedModeRef.current) {
          setIsConnecting(false);
        }
      };
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Could not start live microphone conversation.";
      setError(
        msg.toLowerCase().includes("permission") ||
          msg.toLowerCase().includes("denied")
          ? "Microphone permission was denied. Allow microphone access in your browser and click Retry, or ask a question via text below."
          : msg
      );
      teardownAudioAndSocket();
    }
  }, [
    avatarName,
    deliveryStyle,
    ensureOutputAudioReady,
    onBeforeStart,
    runGeminiVoiceTurn,
    schedulePcmAudioChunk,
    stopOutputPlayback,
    teardownAudioAndSocket,
    upsertTranscriptMessage,
    voiceName,
  ]);

  const stopLiveSession = useCallback(() => {
    teardownAudioAndSocket();
  }, [teardownAudioAndSocket]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      if (next) {
        setIsHearingSpeech(false);
      }
      return next;
    });
  }, []);

  const finishSpeakingNow = useCallback(() => {
    flushUtteranceRef.current?.();
  }, []);

  const sendTextPrompt = useCallback(
    async (rawText: string): Promise<string | null> => {
      const prompt = rawText.trim();
      if (!prompt) return null;
      setError(null);

      // Unlock audio output synchronously inside form submit gesture
      void ensureOutputAudioReady();

      if (isConnectedRef.current && turnBasedModeRef.current) {
        await runGeminiVoiceTurn(prompt);
        return null;
      }

      if (
        isConnectedRef.current &&
        wsRef.current &&
        wsRef.current.readyState === WebSocket.OPEN
      ) {
        setMessages((prev) => [
          ...prev.slice(-24),
          {
            id: `${Date.now()}-u`,
            role: "user",
            text: prompt,
            timestamp: Date.now(),
          },
        ]);
        isThinkingRef.current = true;
        setIsThinking(true);
        wsRef.current.send(JSON.stringify({ type: "text", text: prompt }));
        return null;
      }

      const userEntry: ConversationMessage = {
        id: `${Date.now()}-u`,
        role: "user",
        text: prompt,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev.slice(-24), userEntry]);
      isThinkingRef.current = true;
      setIsThinking(true);

      try {
        const res = await fetch("/api/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt,
            avatarName,
            style: deliveryStyle,
            history: messages.slice(-8).map((m) => ({
              role: m.role,
              text: m.text,
            })),
          }),
        });

        const payload = (await res.json()) as {
          reply?: string;
          sources?: GroundingSource[];
          error?: string;
        };

        isThinkingRef.current = false;
        setIsThinking(false);

        if (!res.ok || !payload.reply) {
          setError(
            payload.error || "Unable to get a response right now. Please retry."
          );
          return null;
        }

        const assistantEntry: ConversationMessage = {
          id: `${Date.now()}-a`,
          role: "assistant",
          text: payload.reply,
          sources: payload.sources,
          timestamp: Date.now(),
        };
        setMessages((prev) => [...prev.slice(-24), assistantEntry]);
        return payload.reply;
      } catch (err: unknown) {
        isThinkingRef.current = false;
        setIsThinking(false);
        setError(
          err instanceof Error
            ? `Network error reaching assistant: ${err.message}`
            : "Network error reaching assistant."
        );
        return null;
      }
    },
    [
      avatarName,
      deliveryStyle,
      ensureOutputAudioReady,
      messages,
      runGeminiVoiceTurn,
    ]
  );

  const clearError = useCallback(() => setError(null), []);
  const clearMessages = useCallback(() => setMessages([]), []);

  const liveState: AssistantState = error
    ? "error"
    : isSpeaking
      ? "speaking"
      : isThinking || isConnecting
        ? "thinking"
        : isConnected
          ? "listening"
          : "idle";

  return {
    isConnected,
    isConnecting,
    isMuted,
    isSpeaking,
    isThinking,
    thinkingStage,
    isHearingSpeech,
    liveState,
    mouthOpenness,
    viseme,
    micLevel,
    messages,
    error,
    startLiveSession,
    stopLiveSession,
    toggleMute,
    finishSpeakingNow,
    sendTextPrompt,
    clearError,
    clearMessages,
  };
}
