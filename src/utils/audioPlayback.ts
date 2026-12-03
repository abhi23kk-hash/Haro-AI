import type { Viseme } from "../types/avatar";
import { analyzeAudioViseme, textToVisemeSequence } from "./visemeAnalyzer";

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return window.btoa(binary);
}

export function encodeFloat32ToWav16k(
  chunks: Float32Array[],
  inputSampleRate: number,
  targetSampleRate = 16000
): ArrayBuffer {
  let totalLen = 0;
  for (const c of chunks) {
    totalLen += c.length;
  }
  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  let samples = merged;
  if (inputSampleRate !== targetSampleRate && totalLen > 0) {
    const ratio = inputSampleRate / targetSampleRate;
    const outLength = Math.max(1, Math.floor(totalLen / ratio));
    const resampled = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const srcPos = i * ratio;
      const idx = Math.floor(srcPos);
      const frac = srcPos - idx;
      const s0 = merged[idx] ?? 0;
      const s1 = merged[Math.min(idx + 1, totalLen - 1)] ?? s0;
      resampled[i] = s0 + (s1 - s0) * frac;
    }
    samples = resampled;
  }

  const dataByteLength = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeStr = (pos: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(pos + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataByteLength, true);

  let writePos = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(writePos, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    writePos += 2;
  }

  return buffer;
}

export function downsampleToPcm16Base64(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = 16000
): string {
  const ratio = inputSampleRate / targetSampleRate;
  const outLength = Math.max(1, Math.floor(input.length / ratio));
  const int16 = new Int16Array(outLength);

  for (let i = 0; i < outLength; i++) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = input[idx] ?? 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] ?? s0;
    const s = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }

  return uint8ArrayToBase64(new Uint8Array(int16.buffer));
}

export function getAudioContextConstructor(): typeof AudioContext {
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext
  );
}

export async function unlockAudioContext(ctx: AudioContext): Promise<void> {
  try {
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    const silent = ctx.createBuffer(1, 1, ctx.sampleRate);
    const src = ctx.createBufferSource();
    src.buffer = silent;
    src.connect(ctx.destination);
    src.start(0);
  } catch {
    // Ignore unlock failures; HTMLAudioElement fallback handles blocked contexts
  }
}

export interface HtmlAudioPlaybackHandle {
  stop: () => void;
}

export function playAudioViaHtmlElement(params: {
  base64Audio: string;
  mimeType?: string;
  playbackRate: number;
  textForVisemes?: string;
  onFrame: (openness: number, viseme: Viseme, progress: number) => void;
  onEnd: () => void;
  onError: (err: Error) => void;
}): HtmlAudioPlaybackHandle {
  const {
    base64Audio,
    mimeType = "audio/wav",
    playbackRate,
    textForVisemes = "",
    onFrame,
    onEnd,
    onError,
  } = params;

  const bytes = base64ToUint8Array(base64Audio);
  const blob = new Blob([bytes.buffer.slice(0) as ArrayBuffer], {
    type: mimeType,
  });
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.volume = 1.0;
  audio.playbackRate = playbackRate;

  let rafId: number | null = null;
  let stopped = false;
  const sequence = textToVisemeSequence(textForVisemes || "Hello there");

  const cleanup = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    audio.onended = null;
    audio.onerror = null;
    URL.revokeObjectURL(url);
  };

  const tick = () => {
    if (stopped || audio.paused || audio.ended) return;
    const duration =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.duration
        : Math.max(1.2, sequence.length * 0.085);
    const progress = Math.min(1, Math.max(0, audio.currentTime / duration));
    const idx = Math.min(
      sequence.length - 1,
      Math.floor(progress * sequence.length)
    );
    const nextViseme = sequence[idx] ?? "rest";
    const pulse = Math.abs(Math.sin(audio.currentTime * 16));
    const openness =
      nextViseme === "rest" || nextViseme === "M"
        ? 0
        : nextViseme === "F" || nextViseme === "V"
          ? 0.28 + pulse * 0.16
          : 0.32 + pulse * 0.54;
    onFrame(openness, nextViseme, progress);
    rafId = requestAnimationFrame(tick);
  };

  audio.onended = () => {
    if (stopped) return;
    stopped = true;
    cleanup();
    onEnd();
  };

  audio.onerror = () => {
    if (stopped) return;
    stopped = true;
    cleanup();
    onError(new Error("Audio element playback failed."));
  };

  void audio
    .play()
    .then(() => {
      if (!stopped) {
        rafId = requestAnimationFrame(tick);
      }
    })
    .catch((err: unknown) => {
      if (stopped) return;
      stopped = true;
      cleanup();
      onError(
        err instanceof Error ? err : new Error("Audio playback was blocked.")
      );
    });

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      try {
        audio.pause();
      } catch {
        // Ignore
      }
      cleanup();
    },
  };
}

export { analyzeAudioViseme };
