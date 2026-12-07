/**
 * Shared Audio Output Engine & Real-Time 24kHz PCM Live Audio Player
 *
 * Audio graph:
 *   sourceNode -> masterGain (1.5x) -> analyserNode -> brickwall limiter -> ctx.destination
 *
 * Exposes `getAnalyserNode()` so Modi & Classic avatars lip-sync at 60fps
 * across Gemini Live PCM streams, Cloud HD WAV TTS, and Web Audio cues.
 */

const ASSISTANT_OUTPUT_GAIN = 1.5;

export class SharedAudioOutputEngine {
  private static instance: SharedAudioOutputEngine | null = null;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;

  private constructor() {}

  public static getInstance(): SharedAudioOutputEngine {
    if (!SharedAudioOutputEngine.instance) {
      SharedAudioOutputEngine.instance = new SharedAudioOutputEngine();
    }
    return SharedAudioOutputEngine.instance;
  }

  public getContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      try {
        this.ctx = new AudioCtx({ sampleRate: 24000 });
      } catch {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public async resume(): Promise<AudioContext> {
    const ctx = this.getContext();
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch (err) {
        console.warn('[AURA Audio] AudioContext resume notice:', err);
      }
    }
    return ctx;
  }

  public getOutputNode(): { ctx: AudioContext; targetNode: AudioNode } {
    const ctx = this.getContext();
    if (!this.masterGain || !this.analyser || !this.limiter) {
      this.masterGain = ctx.createGain();
      this.masterGain.gain.setValueAtTime(ASSISTANT_OUTPUT_GAIN, ctx.currentTime);

      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.3;

      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.setValueAtTime(-1.0, ctx.currentTime);
      this.limiter.knee.setValueAtTime(4, ctx.currentTime);
      this.limiter.ratio.setValueAtTime(16, ctx.currentTime);
      this.limiter.attack.setValueAtTime(0.002, ctx.currentTime);
      this.limiter.release.setValueAtTime(0.1, ctx.currentTime);

      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.limiter);
      this.limiter.connect(ctx.destination);
    }
    return { ctx, targetNode: this.masterGain };
  }

  public getAnalyserNode(): AnalyserNode | null {
    if (!this.analyser) {
      try {
        this.getOutputNode();
      } catch {
        return null;
      }
    }
    return this.analyser;
  }

  public getSampleRate(): number {
    return this.ctx?.sampleRate || 24000;
  }
}

const activeLivePlayers = new Set<LiveAudioPlayer>();
let globalActiveBufferSource: AudioBufferSourceNode | null = null;
let globalActiveHtmlAudio: HTMLAudioElement | null = null;

export function registerActiveBufferSource(source: AudioBufferSourceNode | null) {
  if (globalActiveBufferSource && globalActiveBufferSource !== source) {
    try {
      globalActiveBufferSource.onended = null;
      globalActiveBufferSource.stop();
      globalActiveBufferSource.disconnect();
    } catch {}
  }
  globalActiveBufferSource = source;
}

export function registerActiveHtmlAudio(audio: HTMLAudioElement | null) {
  if (globalActiveHtmlAudio && globalActiveHtmlAudio !== audio) {
    try {
      globalActiveHtmlAudio.onplay = null;
      globalActiveHtmlAudio.onended = null;
      globalActiveHtmlAudio.onerror = null;
      globalActiveHtmlAudio.pause();
      globalActiveHtmlAudio.currentTime = 0;
    } catch {}
  }
  globalActiveHtmlAudio = audio;
}

export function stopAllLivePlayers(except?: LiveAudioPlayer) {
  for (const player of activeLivePlayers) {
    if (player !== except) {
      try {
        player.stopAll();
      } catch {}
    }
  }
}

export function stopAllAudioGlobally(exceptPlayer?: LiveAudioPlayer) {
  stopAllLivePlayers(exceptPlayer);

  if (globalActiveBufferSource) {
    try {
      globalActiveBufferSource.onended = null;
      globalActiveBufferSource.stop();
      globalActiveBufferSource.disconnect();
    } catch {}
    globalActiveBufferSource = null;
  }

  if (globalActiveHtmlAudio) {
    try {
      globalActiveHtmlAudio.onplay = null;
      globalActiveHtmlAudio.onended = null;
      globalActiveHtmlAudio.onerror = null;
      globalActiveHtmlAudio.pause();
      globalActiveHtmlAudio.currentTime = 0;
    } catch {}
    globalActiveHtmlAudio = null;
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {}
  }
}

export class LiveAudioPlayer {
  private engine: SharedAudioOutputEngine;
  private nextStartTime = 0;
  private activeSources: Set<AudioBufferSourceNode> = new Set();
  private sampleRate = 24000;
  private isPlaying = false;
  private isInterrupted = false;
  private checkEndTimeout: ReturnType<typeof setTimeout> | null = null;
  private onPlaybackStateChange?: (isPlaying: boolean) => void;

  constructor(onPlaybackStateChange?: (isPlaying: boolean) => void) {
    this.engine = SharedAudioOutputEngine.getInstance();
    this.onPlaybackStateChange = onPlaybackStateChange;
    stopAllLivePlayers(this);
    activeLivePlayers.add(this);
  }

  public resetInterruption() {
    this.isInterrupted = false;
  }

  public startNewTurn() {
    this.isInterrupted = false;
  }

  public playChunk(base64Pcm: string) {
    if (this.isInterrupted) return;

    // Enforce single active audio voice globally
    stopAllAudioGlobally(this);

    try {
      if (this.checkEndTimeout) {
        clearTimeout(this.checkEndTimeout);
        this.checkEndTimeout = null;
      }

      const { ctx, targetNode } = this.engine.getOutputNode();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      const binary = atob(base64Pcm);
      const len = binary.length;
      if (len < 2) return;

      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binary.charCodeAt(i);
      }

      const numSamples = Math.floor(len / 2);
      const float32Data = new Float32Array(numSamples);
      const view = new DataView(bytes.buffer);
      for (let i = 0; i < numSamples; i++) {
        float32Data[i] = view.getInt16(i * 2, true) / 32768.0;
      }

      const audioBuffer = ctx.createBuffer(1, numSamples, this.sampleRate);
      audioBuffer.getChannelData(0).set(float32Data);

      const sourceNode = ctx.createBufferSource();
      sourceNode.buffer = audioBuffer;
      sourceNode.connect(targetNode);

      const now = ctx.currentTime;
      if (this.nextStartTime < now) {
        this.nextStartTime = now + 0.025;
      }

      sourceNode.start(this.nextStartTime);
      this.activeSources.add(sourceNode);
      this.nextStartTime += audioBuffer.duration;

      if (!this.isPlaying) {
        this.isPlaying = true;
        this.onPlaybackStateChange?.(true);
      }

      sourceNode.onended = () => {
        this.activeSources.delete(sourceNode);
        if (this.activeSources.size === 0) {
          if (this.checkEndTimeout) clearTimeout(this.checkEndTimeout);
          this.checkEndTimeout = setTimeout(() => {
            if (this.activeSources.size === 0 && this.isPlaying) {
              this.isPlaying = false;
              this.nextStartTime = 0;
              this.onPlaybackStateChange?.(false);
            }
          }, 180);
        }
      };
    } catch (err) {
      console.warn('[AURA AudioPlayer] Error playing audio chunk:', err);
    }
  }

  public playPcmChunk(base64Pcm: string) {
    this.playChunk(base64Pcm);
  }

  public stopAll() {
    this.isInterrupted = true;
    if (this.checkEndTimeout) {
      clearTimeout(this.checkEndTimeout);
      this.checkEndTimeout = null;
    }

    for (const source of this.activeSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {}
    }
    this.activeSources.clear();

    const ctx = this.engine.getContext();
    this.nextStartTime = ctx ? ctx.currentTime : 0;

    if (this.isPlaying) {
      this.isPlaying = false;
      this.onPlaybackStateChange?.(false);
    }
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public close() {
    this.stopAll();
    activeLivePlayers.delete(this);
  }
}
