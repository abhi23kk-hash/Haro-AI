import React, { useEffect, useRef, useState } from "react";
import type { AssistantState, AvatarReaction, PortraitFraming, Viseme } from "../types/avatar";

interface RealisticModiAvatarProps {
  backdropColor: string;
  framing: PortraitFraming;
  assistantState: AssistantState;
  isSpeaking: boolean;
  isLoading: boolean;
  mouthOpenness: number;
  viseme: Viseme;
  micLevel?: number;
  activeWordIndex: number;
  reaction?: AvatarReaction;
  onTriggerSpeak: () => void;
}

const IMAGE_SRC = "/assets/aistudio/image_f8cc4069.png";

// Source portrait dimensions (745 x 670)
const SRC_W = 745;
const SRC_H = 670;
const MOUTH_X = 333;
const MOUTH_Y = 284;
const LEFT_EYE = { x: 296, y: 206.5, rx: 11.5, ry: 4.8 };
const RIGHT_EYE = { x: 365, y: 206, rx: 12.2, ry: 5.0 };

interface MouthParams {
  w: number;
  h: number;
  round: number;
  teeth: number;
  lipTuckF: number;
  lipPressM: number;
  smileLift: number;
}

const VISEME_TARGETS: Record<Viseme, MouthParams> = {
  rest: { w: 18, h: 0, round: 0.2, teeth: 0, lipTuckF: 0, lipPressM: 0, smileLift: 0.15 },
  smile: { w: 23, h: 1.8, round: 0.15, teeth: 0.35, lipTuckF: 0, lipPressM: 0, smileLift: 0.95 },
  A: { w: 21.5, h: 15.5, round: 0.65, teeth: 0.72, lipTuckF: 0, lipPressM: 0, smileLift: 0.25 },
  E: { w: 24.5, h: 9.2, round: 0.25, teeth: 0.85, lipTuckF: 0, lipPressM: 0, smileLift: 0.55 },
  I: { w: 23.0, h: 6.2, round: 0.18, teeth: 0.78, lipTuckF: 0, lipPressM: 0, smileLift: 0.75 },
  O: { w: 15.5, h: 13.5, round: 0.92, teeth: 0.28, lipTuckF: 0, lipPressM: 0, smileLift: 0.1 },
  U: { w: 11.5, h: 9.5, round: 0.98, teeth: 0.1, lipTuckF: 0, lipPressM: 0, smileLift: 0.05 },
  W: { w: 9.8, h: 7.4, round: 1.0, teeth: 0.05, lipTuckF: 0, lipPressM: 0, smileLift: 0.05 },
  M: { w: 19.5, h: 0.2, round: 0.1, teeth: 0, lipTuckF: 0, lipPressM: 1.0, smileLift: 0.1 },
  F: { w: 20.5, h: 3.4, round: 0.15, teeth: 0.95, lipTuckF: 1.0, lipPressM: 0, smileLift: 0.2 },
  V: { w: 20.5, h: 4.0, round: 0.18, teeth: 0.85, lipTuckF: 0.85, lipPressM: 0, smileLift: 0.22 },
};

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * Computes the U-shaped jaw/beard contour separating head from mandarin collar.
 */
function getJawBoundaryY(x: number): number {
  if (x <= 265) return 275;
  if (x >= 445) return 245;
  // Smooth spline fit through measured landmarks:
  // x=280:300, 300:335, 320:349, 340:352, 360:353, 380:334, 400:319, 420:288
  const nx = (x - 344) / 86;
  return 353 - 66 * nx * nx - 8 * nx;
}

/**
 * Removes the dark cool-slate studio backdrop cleanly onto transparency,
 * applying 4-pass matte color decontamination & sub-pixel alpha feathering
 * so zero dark halos or jagged edges remain on any light/dark backdrop.
 */
function createCleanCutoutCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const off = document.createElement("canvas");
  off.width = SRC_W;
  off.height = SRC_H;
  const ctx = off.getContext("2d", { willReadFrequently: true });
  if (!ctx) return off;

  ctx.drawImage(img, 0, 0, SRC_W, SRC_H);

  // Clear stray top-left metrics card & bottom bar before keying
  ctx.fillStyle = "#1B1C1C";
  ctx.fillRect(0, 0, 248, 172);
  ctx.fillRect(0, 640, SRC_W, SRC_H - 640);

  const imgData = ctx.getImageData(0, 0, SRC_W, SRC_H);
  const data = imgData.data;
  const visited = new Uint8Array(SRC_W * SRC_H);
  const queue = new Int32Array(SRC_W * SRC_H);
  let head = 0;
  let tail = 0;

  const isBgPixel = (idx: number) => {
    const x = idx % SRC_W;
    const y = (idx - x) / SRC_W;
    if ((x < 248 && y < 172) || y >= 640) return true;

    const p = idx * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);

    if (maxC > 56) return false;
    if (b < r - 1 || maxC - minC > 11) return false;

    if (x >= 2 && x < SRC_W - 2 && y >= 2 && y < SRC_H - 2) {
      const lum = r + g + b;
      const n1 = (y * SRC_W + (x - 2)) * 4;
      const n2 = (y * SRC_W + (x + 2)) * 4;
      const n3 = ((y - 2) * SRC_W + x) * 4;
      const n4 = ((y + 2) * SRC_W + x) * 4;
      const maxDiff = Math.max(
        Math.abs(data[n1] + data[n1 + 1] + data[n1 + 2] - lum),
        Math.abs(data[n2] + data[n2 + 1] + data[n2 + 2] - lum),
        Math.abs(data[n3] + data[n3 + 1] + data[n3 + 2] - lum),
        Math.abs(data[n4] + data[n4 + 1] + data[n4 + 2] - lum)
      );
      if (maxDiff > 13) return false;
    }

    return true;
  };

  const enqueue = (x: number, y: number) => {
    if (x < 0 || x >= SRC_W || y < 0 || y >= SRC_H) return;
    const idx = y * SRC_W + x;
    if (visited[idx]) return;
    if (!isBgPixel(idx)) return;
    visited[idx] = 1;
    queue[tail++] = idx;
  };

  for (let x = 0; x < SRC_W; x++) {
    enqueue(x, 0);
    enqueue(x, SRC_H - 1);
  }
  for (let y = 0; y < SRC_H; y++) {
    enqueue(0, y);
    enqueue(SRC_W - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    data[idx * 4 + 3] = 0;
    const x = idx % SRC_W;
    const y = (idx - x) / SRC_W;
    enqueue(x + 1, y);
    enqueue(x - 1, y);
    enqueue(x, y + 1);
    enqueue(x, y - 1);
  }

  // 4-pass color decontamination + sub-pixel alpha feathering
  for (let pass = 0; pass < 4; pass++) {
    const toClear: number[] = [];
    for (let y = 1; y < SRC_H - 1; y++) {
      for (let x = 1; x < SRC_W - 1; x++) {
        const idx = y * SRC_W + x;
        const p = idx * 4;
        if (data[p + 3] === 0) continue;

        let zeroNeighbors = 0;
        if (data[(idx - 1) * 4 + 3] === 0) zeroNeighbors++;
        if (data[(idx + 1) * 4 + 3] === 0) zeroNeighbors++;
        if (data[(idx - SRC_W) * 4 + 3] === 0) zeroNeighbors++;
        if (data[(idx + SRC_W) * 4 + 3] === 0) zeroNeighbors++;

        if (zeroNeighbors > 0) {
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          const maxC = Math.max(r, g, b);
          const minC = Math.min(r, g, b);

          if (maxC <= 68 && b >= r - 1 && maxC - minC <= 12) {
            toClear.push(idx);
          } else if (pass >= 2) {
            // Decontaminate dark cool-slate fringe on outer hair/skin/sleeve pixels
            const lum = (r + g + b) / 3;
            const alphaFactor = zeroNeighbors >= 2 ? 0.58 : 0.78;
            data[p + 3] = Math.round(data[p + 3] * alphaFactor);
            if (lum > 70 && lum < 210) {
              // Un-premultiply matte dark gray rgb(34,36,39) slightly so edge is crisp
              data[p] = clamp(Math.round((r - 34 * (1 - alphaFactor)) / alphaFactor), 0, 255);
              data[p + 1] = clamp(Math.round((g - 36 * (1 - alphaFactor)) / alphaFactor), 0, 255);
              data[p + 2] = clamp(Math.round((b - 39 * (1 - alphaFactor)) / alphaFactor), 0, 255);
            }
          }
        }
      }
    }
    for (const idx of toClear) {
      data[idx * 4 + 3] = 0;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return off;
}

/**
 * Splits cleaned cutout into stabilized Torso (with seamless collar bridge)
 * and independent Head+Beard layer so head tilts/nods naturally on the shoulders.
 */
function createLayeredParts(cutout: HTMLCanvasElement): {
  torsoCanvas: HTMLCanvasElement;
  headCanvas: HTMLCanvasElement;
} {
  const torsoCanvas = document.createElement("canvas");
  torsoCanvas.width = SRC_W;
  torsoCanvas.height = SRC_H;
  const tCtx = torsoCanvas.getContext("2d", { willReadFrequently: true });

  const headCanvas = document.createElement("canvas");
  headCanvas.width = SRC_W;
  headCanvas.height = SRC_H;
  const hCtx = headCanvas.getContext("2d", { willReadFrequently: true });

  if (tCtx && hCtx) {
    // Torso keeps jacket/shoulders + adds subtle dark collar neck bridge under chin
    tCtx.drawImage(cutout, 0, 0);
    tCtx.save();
    tCtx.globalCompositeOperation = "source-over";
    // Fill soft dark collar interior directly behind chin so tilt never exposes background
    const collarGrad = tCtx.createLinearGradient(340, 288, 340, 358);
    collarGrad.addColorStop(0, "rgba(28, 29, 32, 0.98)");
    collarGrad.addColorStop(1, "rgba(32, 33, 36, 1)");
    tCtx.fillStyle = collarGrad;
    tCtx.beginPath();
    tCtx.ellipse(342, 322, 62, 34, 0, 0, Math.PI * 2);
    tCtx.fill();
    tCtx.restore();

    // Clear head region above collar from torsoCanvas so moving head doesn't double-render behind ears/hair
    const tImg = tCtx.getImageData(0, 0, SRC_W, SRC_H);
    const tData = tImg.data;
    for (let y = 0; y < SRC_H; y++) {
      for (let x = 235; x < 465; x++) {
        const boundary = getJawBoundaryY(x) - 10;
        if (y < boundary) {
          tData[(y * SRC_W + x) * 4 + 3] = 0;
        }
      }
    }
    tCtx.putImageData(tImg, 0, 0);

    // Head keeps everything above & feathered along jaw/beard U-contour
    hCtx.drawImage(cutout, 0, 0);
    const hImg = hCtx.getImageData(0, 0, SRC_W, SRC_H);
    const hData = hImg.data;
    for (let y = 0; y < SRC_H; y++) {
      for (let x = 0; x < SRC_W; x++) {
        const idx = (y * SRC_W + x) * 4;
        if (hData[idx + 3] === 0) continue;
        if (x < 236 || x > 466) {
          hData[idx + 3] = 0;
          continue;
        }
        const boundary = getJawBoundaryY(x);
        const dist = y - boundary;
        if (dist > 6) {
          hData[idx + 3] = 0;
        } else if (dist > -4) {
          // 10px smooth feather along beard/collar edge
          const fade = clamp(1 - (dist + 4) / 10, 0, 1);
          hData[idx + 3] = Math.round(hData[idx + 3] * fade);
        }
      }
    }
    hCtx.putImageData(hImg, 0, 0);
  }

  return { torsoCanvas, headCanvas };
}

function createFeatheredSlice(
  source: HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  radialFeather = true
): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = sw;
  c.height = sh;
  const ctx = c.getContext("2d");
  if (!ctx) return c;

  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
  ctx.globalCompositeOperation = "destination-in";
  if (radialFeather) {
    const grad = ctx.createRadialGradient(
      sw / 2,
      sh * 0.45,
      Math.min(sw, sh) * 0.25,
      sw / 2,
      sh * 0.5,
      Math.max(sw, sh) * 0.52
    );
    grad.addColorStop(0, "rgba(0,0,0,1)");
    grad.addColorStop(0.68, "rgba(0,0,0,0.95)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
  } else {
    const grad = ctx.createLinearGradient(0, 0, sw, 0);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(0.18, "rgba(0,0,0,1)");
    grad.addColorStop(0.82, "rgba(0,0,0,1)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
  }
  ctx.fillRect(0, 0, sw, sh);
  return c;
}

function drawTrackedEye(
  ctx: CanvasRenderingContext2D,
  eye: { x: number; y: number; rx: number; ry: number },
  lookX: number,
  lookY: number,
  blinkAmount: number,
  eyeWide: number,
  lidColor: string
) {
  ctx.save();

  // Continuous eyelid height factor (1 = open, 0.04 = closed)
  const openRatio = clamp(1 - blinkAmount * 0.96 + eyeWide * 0.14, 0.04, 1.18);
  const activeRy = eye.ry * openRatio;

  // Cover original static eye socket cleanly with realistic skin base before clipping active opening
  ctx.beginPath();
  ctx.ellipse(eye.x, eye.y, eye.rx + 1.4, eye.ry + 1.8, 0, 0, Math.PI * 2);
  ctx.fillStyle = lidColor;
  ctx.fill();

  if (blinkAmount > 0.88) {
    ctx.beginPath();
    ctx.moveTo(eye.x - eye.rx - 0.8, eye.y + 1.0);
    ctx.quadraticCurveTo(eye.x, eye.y + 4.3, eye.x + eye.rx + 0.8, eye.y + 1.0);
    ctx.strokeStyle = "rgba(52, 33, 24, 0.82)";
    ctx.lineWidth = 1.75;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Clip strictly inside the natural eye aperture so pupils NEVER exit the eyeball
  ctx.beginPath();
  ctx.ellipse(eye.x, eye.y, eye.rx, activeRy, 0, 0, Math.PI * 2);
  ctx.clip();

  const scleraGrad = ctx.createRadialGradient(
    eye.x,
    eye.y + 0.4,
    1,
    eye.x,
    eye.y,
    eye.rx + 2
  );
  scleraGrad.addColorStop(0, "#EFE7DF");
  scleraGrad.addColorStop(0.72, "#D8C6B7");
  scleraGrad.addColorStop(1, "#B69984");
  ctx.fillStyle = scleraGrad;
  ctx.fillRect(
    eye.x - eye.rx - 2,
    eye.y - eye.ry - 2,
    (eye.rx + 2) * 2,
    (eye.ry + 2) * 2
  );

  // Elliptical boundary clamping inside eyeball (prevents crossed eyes or clipping)
  const maxTravelX = eye.rx - 5.6;
  const maxTravelY = Math.max(1.2, activeRy - 2.3);
  let dx = lookX * 5.0;
  let dy = lookY * 2.1;
  const norm = Math.hypot(dx / maxTravelX, dy / maxTravelY);
  if (norm > 1) {
    dx /= norm;
    dy /= norm;
  }

  const px = eye.x + dx;
  const py = eye.y + dy;

  // Warm deep brown iris
  const irisGrad = ctx.createRadialGradient(px, py, 0.8, px, py, 5.0);
  irisGrad.addColorStop(0, "#241610");
  irisGrad.addColorStop(0.62, "#3E261A");
  irisGrad.addColorStop(1, "#1A110D");
  ctx.beginPath();
  ctx.arc(px, py, 4.9, 0, Math.PI * 2);
  ctx.fillStyle = irisGrad;
  ctx.fill();

  // Pupil
  ctx.beginPath();
  ctx.arc(px, py, 2.4, 0, Math.PI * 2);
  ctx.fillStyle = "#090707";
  ctx.fill();

  // Dual specular catchlights
  ctx.beginPath();
  ctx.arc(px - 1.4, py - 1.4, 1.1, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.94)";
  ctx.fill();

  ctx.beginPath();
  ctx.arc(px + 1.3, py + 1.1, 0.52, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.6)";
  ctx.fill();

  // Upper eyelid cast shadow
  const lidShadow = ctx.createLinearGradient(
    eye.x,
    eye.y - activeRy,
    eye.x,
    eye.y - activeRy + 3.6
  );
  lidShadow.addColorStop(0, "rgba(42, 24, 16, 0.56)");
  lidShadow.addColorStop(1, "rgba(42, 24, 16, 0)");
  ctx.fillStyle = lidShadow;
  ctx.fillRect(eye.x - eye.rx - 1, eye.y - activeRy - 1, (eye.rx + 1) * 2, 4.6);

  ctx.restore();

  // Upper lash curve tracking current lid height
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(eye.x - eye.rx, eye.y - 0.3);
  ctx.quadraticCurveTo(eye.x, eye.y - activeRy - 1.1, eye.x + eye.rx, eye.y - 0.3);
  ctx.strokeStyle = "rgba(46, 29, 21, 0.78)";
  ctx.lineWidth = 1.65;
  ctx.lineCap = "round";
  ctx.stroke();
  ctx.restore();
}

export const RealisticModiAvatar: React.FC<RealisticModiAvatarProps> = ({
  backdropColor,
  framing,
  assistantState,
  isSpeaking,
  isLoading,
  mouthOpenness,
  viseme,
  micLevel = 0,
  activeWordIndex,
  reaction = "neutral",
  onTriggerSpeak,
}) => {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const torsoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const headCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const chinSliceRef = useRef<HTMLCanvasElement | null>(null);
  const upperLipSliceRef = useRef<HTMLCanvasElement | null>(null);
  const leftBrowSliceRef = useRef<HTMLCanvasElement | null>(null);
  const rightBrowSliceRef = useRef<HTMLCanvasElement | null>(null);

  const targetLookRef = useRef({ x: 0, y: 0 });
  const lastPointerMoveRef = useRef<number>(0);
  const pointerActiveRef = useRef<boolean>(false);

  const [imageReady, setImageReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const isDarkBackdrop =
    backdropColor === "#0A162C" || backdropColor === "#1B1C1E";

  const stateRef = useRef({
    backdropColor,
    framing,
    assistantState,
    isSpeaking,
    isLoading,
    mouthOpenness,
    viseme,
    micLevel,
    activeWordIndex,
    reaction,
    reducedMotion,
  });
  stateRef.current = {
    backdropColor,
    framing,
    assistantState,
    isSpeaking,
    isLoading,
    mouthOpenness,
    viseme,
    micLevel,
    activeWordIndex,
    reaction,
    reducedMotion,
  };

  // Persistent spring-damped animation state (zero GC pressure)
  const animRef = useRef({
    lookX: 0,
    lookY: 0,
    headX: 0,
    headY: 0,
    headTilt: 0,
    torsoShiftX: 0,
    torsoTilt: 0,
    saccadeX: 0,
    saccadeY: 0,
    nextSaccadeAt: 1.8,
    nextBlinkAt: 2.2,
    blinkTimer: -1,
    doubleBlinkQueued: false,
    blinkAmount: 0,
    smileWeight: 0.25,
    browLift: 0,
    browFocus: 0,
    eyeWide: 0,
    speakNodEnergy: 0,
    listenNodEnergy: 0,
    thinkPoseEnergy: 0,
    reactionTimer: 0,
    activeReaction: "neutral" as AvatarReaction,
    lastReactionProp: "neutral" as AvatarReaction,
    mouth: {
      w: 18,
      h: 0,
      round: 0.2,
      teeth: 0,
      lipTuckF: 0,
      lipPressM: 0,
      smileLift: 0.2,
    } as MouthParams,
  });

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // Intelligent cursor tracking within assistant interaction area
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const el = buttonRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();

      // Measure relative to avatar portrait eye-line
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.35;

      // Soft interaction zone around the workspace
      const maxRangeX = Math.max(360, window.innerWidth * 0.45);
      const maxRangeY = Math.max(320, window.innerHeight * 0.45);

      const dx = clamp((e.clientX - cx) / maxRangeX, -1, 1);
      const dy = clamp((e.clientY - cy) / maxRangeY, -1, 1);

      targetLookRef.current = { x: dx, y: dy };
      lastPointerMoveRef.current = performance.now();
      pointerActiveRef.current = true;
    };

    const handlePointerLeave = () => {
      pointerActiveRef.current = false;
      targetLookRef.current = { x: 0, y: 0 };
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    document.addEventListener("mouseleave", handlePointerLeave);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("mouseleave", handlePointerLeave);
    };
  }, []);

  // Load portrait once & construct layered torso/head/brow/chin canvases
  useEffect(() => {
    let active = true;
    const img = new Image();
    img.src = IMAGE_SRC;
    img.onload = () => {
      if (!active) return;
      const cutout = createCleanCutoutCanvas(img);
      const { torsoCanvas, headCanvas } = createLayeredParts(cutout);
      torsoCanvasRef.current = torsoCanvas;
      headCanvasRef.current = headCanvas;

      chinSliceRef.current = createFeatheredSlice(cutout, 273, 285, 120, 70, true);
      upperLipSliceRef.current = createFeatheredSlice(cutout, 293, 266, 80, 20, false);
      leftBrowSliceRef.current = createFeatheredSlice(cutout, 272, 178, 48, 20, false);
      rightBrowSliceRef.current = createFeatheredSlice(cutout, 342, 175, 58, 20, false);

      setImageReady(true);
    };
    img.onerror = () => {
      if (active) setLoadFailed(true);
    };
    return () => {
      active = false;
    };
  }, []);

  // 60fps damped physics & rendering loop
  useEffect(() => {
    if (!imageReady) return;
    let frameId: number;
    const startTime = performance.now();
    let prevTime = startTime;

    const render = (now: number) => {
      const canvas = canvasRef.current;
      const torso = torsoCanvasRef.current;
      const head = headCanvasRef.current;
      if (!canvas || !torso || !head) {
        frameId = requestAnimationFrame(render);
        return;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      const t = (now - startTime) / 1000;

      const {
        backdropColor: bg,
        framing: currentFraming,
        assistantState: state,
        isSpeaking: speaking,
        isLoading: loading,
        mouthOpenness: openness,
        viseme: currentViseme,
        micLevel: mic,
        reaction: currentReaction,
        reducedMotion: noMotion,
      } = stateRef.current;

      const a = animRef.current;

      if (currentReaction !== a.lastReactionProp) {
        a.lastReactionProp = currentReaction;
        if (currentReaction !== "neutral") {
          a.activeReaction = currentReaction;
          a.reactionTimer = 1.65;
        }
      }
      if (a.reactionTimer > 0) {
        a.reactionTimer = Math.max(0, a.reactionTimer - dt);
        if (a.reactionTimer === 0) {
          a.activeReaction = "neutral";
        }
      }

      // 1. Natural blinking schedule (varied intervals + occasional double blink)
      if (noMotion) {
        a.blinkAmount = 0;
      } else {
        if (a.blinkTimer < 0 && t >= a.nextBlinkAt) {
          a.blinkTimer = 0;
          a.doubleBlinkQueued = Math.random() < 0.18;
        }
        if (a.blinkTimer >= 0) {
          a.blinkTimer += dt;
          const blinkDuration = 0.155;
          if (a.blinkTimer >= blinkDuration) {
            a.blinkAmount = 0;
            a.blinkTimer = -1;
            if (a.doubleBlinkQueued) {
              a.doubleBlinkQueued = false;
              a.nextBlinkAt = t + 0.14;
            } else {
              a.nextBlinkAt = t + 2.4 + Math.random() * 3.4;
            }
          } else {
            // Asymmetric fast-close / smooth-open blink curve
            const p = a.blinkTimer / blinkDuration;
            a.blinkAmount = p < 0.4 ? Math.sin((p / 0.4) * (Math.PI / 2)) : Math.cos(((p - 0.4) / 0.6) * (Math.PI / 2));
          }
        }
      }

      // 2. Subtle natural micro-saccades (never continuous scanning)
      if (!noMotion && t >= a.nextSaccadeAt) {
        if (state === "thinking") {
          a.saccadeX = (Math.random() > 0.5 ? 1 : -1) * (0.28 + Math.random() * 0.25);
          a.saccadeY = -0.25 - Math.random() * 0.22;
          a.nextSaccadeAt = t + 1.1 + Math.random() * 1.4;
        } else if (state === "idle") {
          a.saccadeX = (Math.random() - 0.5) * 0.16;
          a.saccadeY = (Math.random() - 0.5) * 0.1;
          a.nextSaccadeAt = t + 2.8 + Math.random() * 3.5;
        } else {
          a.saccadeX = (Math.random() - 0.5) * 0.06;
          a.saccadeY = (Math.random() - 0.5) * 0.04;
          a.nextSaccadeAt = t + 2.0 + Math.random() * 2.5;
        }
      }

      // 3. Intelligent Gaze Target: look at user by default, follow active cursor smoothly,
      //    return naturally to camera after cursor stillness, never distract during speech
      const timeSincePointerMs = now - lastPointerMoveRef.current;
      const cursorEngaged = pointerActiveRef.current && timeSincePointerMs < 2600;
      let desiredLookX = 0;
      let desiredLookY = 0;

      if (noMotion || state === "error") {
        desiredLookX = 0;
        desiredLookY = 0;
      } else if (state === "thinking") {
        desiredLookX = a.saccadeX;
        desiredLookY = a.saccadeY;
      } else if (cursorEngaged) {
        // Attenuate cursor pull during speaking/listening so eye contact stays warm & focused
        const pull = state === "speaking" ? 0.34 : state === "listening" ? 0.5 : 0.88;
        desiredLookX = targetLookRef.current.x * pull + a.saccadeX * 0.35;
        desiredLookY = targetLookRef.current.y * pull + a.saccadeY * 0.35;
      } else {
        // Return naturally to direct user camera gaze with tiny organic life
        desiredLookX = a.saccadeX;
        desiredLookY = a.saccadeY;
      }

      a.lookX = damp(a.lookX, desiredLookX, 9.5, dt);
      a.lookY = damp(a.lookY, desiredLookY, 9.5, dt);

      // 4. Facial expression & gesture targets per AssistantState + active Reaction
      let targetSmile = 0.28;
      let targetBrowLift = 0;
      let targetBrowFocus = 0;
      let targetEyeWide = 0;

      const isThinkingPose = state === "thinking" || (loading && !speaking);
      a.thinkPoseEnergy = damp(a.thinkPoseEnergy, !noMotion && isThinkingPose ? 1 : 0, 5.2, dt);

      const listeningActive = state === "listening";
      const micDrive = listeningActive && mic > 0.035 ? clamp(mic * 2.4, 0.4, 1.0) : listeningActive ? 0.16 : 0;
      a.listenNodEnergy = damp(a.listenNodEnergy, !noMotion ? micDrive : 0, 7.5, dt);

      if (listeningActive) {
        targetSmile = 0.4 + a.listenNodEnergy * 0.14;
        targetBrowLift = 1.6 + Math.min(1.2, mic * 1.6);
        targetEyeWide = 0.45 + a.listenNodEnergy * 0.15;
      } else if (isThinkingPose) {
        targetSmile = 0.08;
        targetBrowLift = 0.35;
        targetBrowFocus = 1.15;
        targetEyeWide = -0.18;
      } else if (state === "speaking" || speaking) {
        targetSmile = 0.42;
        targetBrowLift = 0.85 + openness * 2.1;
        targetEyeWide = 0.22 + openness * 0.28;
      } else if (state === "error") {
        targetSmile = 0.04;
        targetBrowLift = 0;
        targetBrowFocus = 0.25;
        targetEyeWide = 0;
      }

      const reactFactor = !noMotion && a.reactionTimer > 0
        ? Math.sin(clamp(a.reactionTimer / 1.65, 0, 1) * Math.PI)
        : 0;
      let reactHeadY = 0;
      let reactHeadTilt = 0;
      let reactTorsoTilt = 0;

      if (reactFactor > 0.01) {
        if (a.activeReaction === "happy") {
          targetSmile = Math.max(targetSmile, 0.78 * reactFactor);
          targetBrowLift += 1.2 * reactFactor;
          reactHeadY = Math.sin(t * 7.5) * 2.6 * reactFactor;
          reactHeadTilt = 0.016 * reactFactor;
        } else if (a.activeReaction === "curious") {
          targetBrowLift += 2.1 * reactFactor;
          targetEyeWide += 0.5 * reactFactor;
          reactHeadTilt = 0.032 * reactFactor;
          reactHeadY = -1.2 * reactFactor;
        } else if (a.activeReaction === "affirm") {
          targetSmile = Math.max(targetSmile, 0.56 * reactFactor);
          reactHeadY = Math.sin(t * 8.4) * 3.4 * reactFactor;
          reactTorsoTilt = 0.008 * reactFactor;
        } else if (a.activeReaction === "thoughtful") {
          targetBrowFocus += 0.65 * reactFactor;
          reactHeadTilt = -0.024 * reactFactor;
        }
      }

      a.smileWeight = damp(a.smileWeight, targetSmile, 6.5, dt);
      a.browLift = damp(a.browLift, targetBrowLift, 7.5, dt);
      a.browFocus = damp(a.browFocus, targetBrowFocus, 6.5, dt);
      a.eyeWide = damp(a.eyeWide, targetEyeWide, 7.5, dt);

      // 5. Natural Head & Torso Movement, Listening Nods, and Thinking Pose
      const breathWave = noMotion
        ? 0
        : Math.sin(t * 1.25) * 0.82 + Math.sin(t * 0.52) * 0.18;
      const torsoBreathX = noMotion ? 0 : Math.sin(t * 0.37) * 0.75;
      const torsoBreathY = breathWave * 2.3 + a.listenNodEnergy * 1.1;
      const torsoScale = 1 + (noMotion ? 0 : breathWave * 0.004 + a.listenNodEnergy * 0.006);

      const organicSwayX = noMotion
        ? 0
        : Math.sin(t * 0.55) * 1.45 + Math.cos(t * 0.22) * 0.9;
      const organicTilt = noMotion
        ? 0
        : Math.sin(t * 0.39) * 0.0095 + Math.cos(t * 0.18) * 0.006;

      // Head only follows gaze slightly beyond a soft deadzone
      const gazeDeadzoneX = Math.max(0, Math.abs(a.lookX) - 0.18) * Math.sign(a.lookX);
      const gazeDeadzoneY = Math.max(0, Math.abs(a.lookY) - 0.18) * Math.sign(a.lookY);

      a.speakNodEnergy = damp(a.speakNodEnergy, speaking ? openness : 0, 10, dt);
      const speakNodY =
        noMotion || !speaking
          ? 0
          : Math.sin(t * 4.6) * (1.5 + a.speakNodEnergy * 3.1);
      const speakTilt =
        noMotion || !speaking
          ? 0
          : Math.sin(t * 2.2) * (0.009 + a.speakNodEnergy * 0.015);

      // Responsive listening head nods when user speaks
      const listenNodY =
        noMotion || !listeningActive
          ? 0
          : (Math.sin(t * 5.2) * 3.4 + 1.2) * a.listenNodEnergy;
      const listenTilt =
        noMotion || !listeningActive
          ? 0
          : (0.018 + Math.sin(t * 2.6) * 0.012) * a.listenNodEnergy;

      // Distinct contemplative thinking pose
      const thinkHeadX = 4.0 * a.thinkPoseEnergy;
      const thinkHeadY = -2.4 * a.thinkPoseEnergy;
      const thinkHeadTilt = -0.032 * a.thinkPoseEnergy;

      const targetTorsoShiftX =
        noMotion ? 0 : -2.2 * a.thinkPoseEnergy + (speaking ? Math.sin(t * 1.4) * 1.2 : 0);
      const targetTorsoTilt =
        noMotion ? 0 : -0.011 * a.thinkPoseEnergy + (listeningActive ? 0.007 * a.listenNodEnergy : 0) + reactTorsoTilt;

      a.torsoShiftX = damp(a.torsoShiftX, targetTorsoShiftX, 4.5, dt);
      a.torsoTilt = damp(a.torsoTilt, targetTorsoTilt, 4.5, dt);

      const targetHeadX =
        gazeDeadzoneX * 3.8 + organicSwayX + thinkHeadX;
      const targetHeadY =
        gazeDeadzoneY * 2.6 + breathWave * 1.35 + speakNodY + listenNodY + thinkHeadY + reactHeadY;
      const targetHeadTilt =
        clamp(
          gazeDeadzoneX * 0.022 + organicTilt + speakTilt + listenTilt + thinkHeadTilt + reactHeadTilt,
          -0.068,
          0.068
        );

      a.headX = damp(a.headX, noMotion ? 0 : targetHeadX, 5.2, dt);
      a.headY = damp(a.headY, noMotion ? 0 : targetHeadY, 5.8, dt);
      a.headTilt = damp(a.headTilt, noMotion ? 0 : targetHeadTilt, 5.0, dt);

      // 6. Lip-sync target computation (stops immediately when !isSpeaking)
      const activeSpeech = speaking && openness > 0.02;
      const resolvedViseme: Viseme = activeSpeech
        ? currentViseme
        : "rest";

      const vTarget = VISEME_TARGETS[resolvedViseme] ?? VISEME_TARGETS.rest;
      const ampScale = activeSpeech ? clamp(0.34 + openness * 0.86, 0.26, 1.16) : 0;

      const goalW = activeSpeech ? vTarget.w : 18 + a.smileWeight * 4;
      const goalH = activeSpeech ? vTarget.h * ampScale : 0;
      const goalRound = activeSpeech ? vTarget.round : 0.2;
      const goalTeeth = activeSpeech ? vTarget.teeth * clamp(ampScale, 0.4, 1) : 0;
      const goalLipTuckF = activeSpeech ? vTarget.lipTuckF : 0;
      const goalLipPressM = activeSpeech ? vTarget.lipPressM : 0;
      const goalSmileLift = activeSpeech
        ? Math.max(vTarget.smileLift, a.smileWeight * 0.65)
        : a.smileWeight;

      // Fast close when speech stops so mouth never trails audio
      const mouthLambda = activeSpeech ? 28 : 44;
      a.mouth.w = damp(a.mouth.w, goalW, mouthLambda, dt);
      a.mouth.h = damp(a.mouth.h, goalH, mouthLambda, dt);
      a.mouth.round = damp(a.mouth.round, goalRound, 24, dt);
      a.mouth.teeth = damp(a.mouth.teeth, goalTeeth, 26, dt);
      a.mouth.lipTuckF = damp(a.mouth.lipTuckF, goalLipTuckF, 26, dt);
      a.mouth.lipPressM = damp(a.mouth.lipPressM, goalLipPressM, 26, dt);
      a.mouth.smileLift = damp(a.mouth.smileLift, goalSmileLift, 9, dt);

      if (!activeSpeech && a.mouth.h < 0.25) {
        a.mouth.h = 0;
      }

      // ---- Canvas Setup & Studio Lighting Backdrop ----
      const darkBg = bg === "#0A162C" || bg === "#1B1C1E";
      const navyBg = bg === "#0A162C";
      const cw = canvas.width;
      const ch = canvas.height;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      ctx.clearRect(0, 0, cw, ch);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, cw, ch);

      // Layered studio backdrop gradient & key/rim lighting behind portrait
      const bgGrad = ctx.createRadialGradient(
        cw * 0.5,
        ch * 0.38,
        cw * 0.04,
        cw * 0.5,
        ch * 0.46,
        cw * 0.68
      );
      if (navyBg) {
        bgGrad.addColorStop(0, "#142B52");
        bgGrad.addColorStop(0.55, "#0B1933");
        bgGrad.addColorStop(1, "#060D1D");
      } else if (darkBg) {
        bgGrad.addColorStop(0, "#2A2E37");
        bgGrad.addColorStop(0.65, "#1B1C1E");
        bgGrad.addColorStop(1, "#121316");
      } else {
        bgGrad.addColorStop(0, "#FFFFFF");
        bgGrad.addColorStop(0.7, "#EEF4FA");
        bgGrad.addColorStop(1, bg);
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, cw, ch);

      // Crisp cyan rim-light atmospheric aura + warm studio fill behind subject
      const rimGlow = ctx.createRadialGradient(
        cw * 0.48,
        ch * 0.36,
        cw * 0.1,
        cw * 0.5,
        ch * 0.42,
        cw * 0.44
      );
      if (darkBg) {
        rimGlow.addColorStop(0, "rgba(34, 211, 238, 0.14)");
        rimGlow.addColorStop(0.52, "rgba(14, 165, 233, 0.06)");
        rimGlow.addColorStop(1, "rgba(6, 13, 29, 0)");
      } else {
        rimGlow.addColorStop(0, "rgba(6, 182, 212, 0.08)");
        rimGlow.addColorStop(1, "rgba(255, 255, 255, 0)");
      }
      ctx.fillStyle = rimGlow;
      ctx.fillRect(0, 0, cw, ch);

      // Subtle grounded base contact shadow beneath bust
      if (currentFraming === "bust") {
        const floorShadow = ctx.createRadialGradient(
          cw * 0.5,
          ch * 0.96,
          cw * 0.05,
          cw * 0.5,
          ch * 0.96,
          cw * 0.38
        );
        floorShadow.addColorStop(
          0,
          darkBg ? "rgba(2, 6, 18, 0.65)" : "rgba(15, 23, 42, 0.12)"
        );
        floorShadow.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = floorShadow;
        ctx.fillRect(cw * 0.1, ch * 0.84, cw * 0.8, ch * 0.16);
      }

      // State-aware subtle studio ring (listening / thinking / speaking)
      if (!noMotion && (speaking || loading || state === "listening" || state === "thinking")) {
        ctx.save();
        const ringPulse =
          state === "listening"
            ? 0.012 + mic * 0.025 + Math.sin(t * 3.2) * 0.006
            : speaking
              ? a.mouth.h * 0.0018
              : 0.008;
        ctx.beginPath();
        ctx.arc(cw * 0.5, ch * 0.42, cw * (0.375 + ringPulse), 0, Math.PI * 2);
        if (state === "listening") {
          ctx.strokeStyle = darkBg
            ? `rgba(16, 185, 129, ${0.34 + mic * 0.35})`
            : `rgba(5, 150, 105, ${0.24 + mic * 0.35})`;
        } else if (state === "thinking" || loading) {
          ctx.strokeStyle = darkBg
            ? "rgba(245, 158, 11, 0.36)"
            : "rgba(217, 119, 6, 0.28)";
          ctx.setLineDash([12, 10]);
          ctx.lineDashOffset = -t * 28;
        } else {
          ctx.strokeStyle = darkBg
            ? `rgba(34, 211, 238, ${0.28 + openness * 0.36})`
            : `rgba(8, 145, 178, ${0.2 + openness * 0.28})`;
        }
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      const crop =
        currentFraming === "closeup"
          ? { sx: 166, sy: 44, sw: 332, sh: 344 }
          : { sx: 108, sy: 42, sw: 544, sh: 598 };

      const scale = Math.min(cw / crop.sw, ch / crop.sh);
      const drawW = crop.sw * scale;
      const drawH = crop.sh * scale;
      const offsetX = (cw - drawW) / 2;
      const offsetY = currentFraming === "closeup" ? (ch - drawH) / 2 : ch - drawH;

      ctx.save();
      ctx.translate(offsetX, offsetY);
      ctx.scale(scale, scale);
      ctx.translate(-crop.sx, -crop.sy);

      // ---- Layer 1: Stabilized Breathing & Expressive Torso ----
      ctx.save();
      ctx.translate(360 + torsoBreathX + a.torsoShiftX, 520 + torsoBreathY);
      ctx.rotate(a.torsoTilt);
      ctx.scale(torsoScale, torsoScale);
      ctx.translate(-360, -520);
      ctx.shadowColor = darkBg
        ? "rgba(34, 211, 238, 0.14)"
        : "rgba(15, 23, 42, 0.1)";
      ctx.shadowBlur = darkBg ? 22 : 16;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = darkBg ? -2 : 5;
      ctx.drawImage(torso, 0, 0);
      ctx.restore();

      // ---- Layer 2: Expressive Pivoting Head + Neck ----
      const neckPivotX = 342;
      const neckPivotY = 326;

      ctx.save();
      ctx.translate(neckPivotX + a.headX, neckPivotY + a.headY);
      ctx.rotate(a.headTilt);
      ctx.translate(-neckPivotX, -neckPivotY);

      ctx.save();
      ctx.shadowColor = darkBg
        ? "rgba(34, 211, 238, 0.12)"
        : "rgba(15, 23, 42, 0.08)";
      ctx.shadowBlur = darkBg ? 18 : 12;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = darkBg ? -1 : 4;
      ctx.drawImage(head, 0, 0);
      ctx.restore();

      // Subtle warm cheek lift shading when smiling / greeting / speaking
      if (a.mouth.smileLift > 0.18) {
        const cheekOpacity = clamp((a.mouth.smileLift - 0.18) * 0.22, 0, 0.18);
        const cheekLiftY = -a.mouth.smileLift * 1.4;
        ctx.save();
        const leftCheek = ctx.createRadialGradient(
          282,
          244 + cheekLiftY,
          2,
          282,
          244 + cheekLiftY,
          24
        );
        leftCheek.addColorStop(0, `rgba(244, 165, 138, ${cheekOpacity})`);
        leftCheek.addColorStop(1, "rgba(244, 165, 138, 0)");
        ctx.fillStyle = leftCheek;
        ctx.fillRect(256, 218, 52, 52);

        const rightCheek = ctx.createRadialGradient(
          384,
          244 + cheekLiftY,
          2,
          384,
          244 + cheekLiftY,
          24
        );
        rightCheek.addColorStop(0, `rgba(244, 165, 138, ${cheekOpacity})`);
        rightCheek.addColorStop(1, "rgba(244, 165, 138, 0)");
        ctx.fillStyle = rightCheek;
        ctx.fillRect(358, 218, 52, 52);
        ctx.restore();
      }

      // Subtle eyebrow micro-movement using portrait-sampled brow slices
      const browDeltaY = -a.browLift * 1.25 + a.browFocus * 1.0;
      const browFocusInward = a.browFocus * 1.1;
      if (Math.abs(browDeltaY) > 0.15 || browFocusInward > 0.15) {
        // Soft forehead skin cover behind original static brow position
        ctx.save();
        ctx.fillStyle = "rgba(235, 192, 164, 0.85)";
        ctx.beginPath();
        ctx.ellipse(296, 188, 21, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(370, 185, 24, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();

        if (leftBrowSliceRef.current) {
          ctx.drawImage(
            leftBrowSliceRef.current,
            272 + browFocusInward,
            178 + browDeltaY
          );
        }
        if (rightBrowSliceRef.current) {
          ctx.drawImage(
            rightBrowSliceRef.current,
            342 - browFocusInward,
            175 + browDeltaY
          );
        }
        ctx.restore();
      }

      // Cursor-tracking eyes + continuous blinking
      drawTrackedEye(
        ctx,
        LEFT_EYE,
        a.lookX,
        a.lookY,
        a.blinkAmount,
        a.eyeWide,
        "rgba(181, 139, 116, 0.96)"
      );
      drawTrackedEye(
        ctx,
        RIGHT_EYE,
        a.lookX,
        a.lookY,
        a.blinkAmount,
        a.eyeWide,
        "rgba(201, 154, 126, 0.96)"
      );

      // Subtle rimless eyeglass specular sheen synced to head tilt & gaze
      ctx.save();
      const glareOffset = a.headTilt * 140 + a.lookX * 6;
      const drawLensSheen = (lx: number, ly: number, lw: number, lh: number) => {
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(lx, ly, lw, lh, 7);
        ctx.clip();
        const sheen = ctx.createLinearGradient(
          lx + glareOffset,
          ly,
          lx + lw + glareOffset,
          ly + lh
        );
        sheen.addColorStop(0.22, "rgba(255, 255, 255, 0)");
        sheen.addColorStop(0.45, "rgba(255, 255, 255, 0.09)");
        sheen.addColorStop(0.55, "rgba(255, 255, 255, 0.02)");
        sheen.addColorStop(1, "rgba(255, 255, 255, 0)");
        ctx.fillStyle = sheen;
        ctx.fillRect(lx, ly, lw, lh);
        ctx.restore();
      };
      drawLensSheen(266, 194, 54, 26);
      drawLensSheen(342, 193, 55, 26);
      ctx.restore();

      // ---- Articulated Mouth, Teeth, Lips & Jaw-Coupled Beard ----
      const m = a.mouth;
      const jawDrop = m.h * 0.65;

      if (m.h > 0.35 || m.lipPressM > 0.25 || m.lipTuckF > 0.25 || m.smileLift > 0.32) {
        if (m.h <= 0.6 && m.lipPressM > 0.25) {
          // Bilabial M/B/P soft closed lip seam
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(MOUTH_X - m.w, MOUTH_Y + 0.5);
          ctx.quadraticCurveTo(
            MOUTH_X,
            MOUTH_Y + 1.8 - m.smileLift * 1.2,
            MOUTH_X + m.w,
            MOUTH_Y + 0.5
          );
          ctx.strokeStyle = `rgba(92, 42, 36, ${0.65 * m.lipPressM})`;
          ctx.lineWidth = 2.2;
          ctx.lineCap = "round";
          ctx.stroke();
          ctx.restore();
        } else if (m.h <= 0.6 && m.smileLift > 0.32) {
          // Gentle natural smile curve when greeting or happy idle
          const cornerUp = (m.smileLift - 0.3) * 3.4;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(MOUTH_X - 18, MOUTH_Y - cornerUp * 0.7);
          ctx.quadraticCurveTo(
            MOUTH_X,
            MOUTH_Y + 2.4 + cornerUp * 0.4,
            MOUTH_X + 18,
            MOUTH_Y - cornerUp * 0.7
          );
          ctx.strokeStyle = `rgba(116, 58, 49, ${0.42 * m.smileLift})`;
          ctx.lineWidth = 2.1;
          ctx.lineCap = "round";
          ctx.stroke();
          ctx.restore();
        } else if (m.h > 0.35) {
          const openW = m.w;
          const openH = m.h;
          const cavityRy = Math.max(1.2, openH * 0.54);
          const cavityCenterY = MOUTH_Y + openH * 0.32;

          ctx.save();
          // Outer natural lip shading ring
          ctx.beginPath();
          ctx.ellipse(
            MOUTH_X,
            cavityCenterY,
            openW + 2.2,
            cavityRy + 1.8,
            0,
            0,
            Math.PI * 2
          );
          ctx.fillStyle = "rgba(112, 56, 46, 0.48)";
          ctx.fill();

          // Mouth cavity clip
          ctx.beginPath();
          ctx.ellipse(MOUTH_X, cavityCenterY, openW, cavityRy, 0, 0, Math.PI * 2);
          ctx.clip();

          const cavityGrad = ctx.createLinearGradient(
            MOUTH_X,
            cavityCenterY - cavityRy,
            MOUTH_X,
            cavityCenterY + cavityRy
          );
          cavityGrad.addColorStop(0, "#1E090C");
          cavityGrad.addColorStop(0.55, "#3A1119");
          cavityGrad.addColorStop(1, "#521D27");
          ctx.fillStyle = cavityGrad;
          ctx.fillRect(
            MOUTH_X - openW,
            cavityCenterY - cavityRy,
            openW * 2,
            cavityRy * 2
          );

          // Upper teeth (strongly visible on F/V/E/I/A)
          if (m.teeth > 0.15 && (openH > 2.0 || m.lipTuckF > 0.3)) {
            ctx.beginPath();
            ctx.ellipse(
              MOUTH_X,
              cavityCenterY - cavityRy + (m.lipTuckF > 0.3 ? 1.0 : 1.7),
              openW * (m.lipTuckF > 0.3 ? 0.88 : 0.82),
              Math.min(4.6, Math.max(2.2, cavityRy * 0.72)),
              0,
              0,
              Math.PI
            );
            ctx.fillStyle = `rgba(238, 232, 222, ${clamp(0.65 + m.teeth * 0.35, 0, 1)})`;
            ctx.fill();
          }

          // Subtle tongue curve for open vowels (A, O, E)
          if (openH > 4.6 && m.lipTuckF < 0.4) {
            ctx.beginPath();
            ctx.ellipse(
              MOUTH_X,
              cavityCenterY + cavityRy * 0.8,
              openW * 0.64,
              cavityRy * 0.52,
              0,
              Math.PI,
              Math.PI * 2
            );
            ctx.fillStyle = "#AA555E";
            ctx.fill();
          }
          ctx.restore();

          // Natural lower lip + chin beard moving smoothly with jaw
          if (chinSliceRef.current) {
            ctx.drawImage(chinSliceRef.current, 273, 285 + jawDrop);
          }

          // Upper lip & mustache edge anchored cleanly above mouth cavity
          if (upperLipSliceRef.current) {
            ctx.drawImage(upperLipSliceRef.current, 293, 266);
          }
        }
      }

      ctx.restore(); // End head transform
      ctx.restore(); // End crop transform

      frameId = requestAnimationFrame(render);
    };

    frameId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frameId);
  }, [imageReady]);

  const ariaStateDesc =
    assistantState === "listening"
      ? "Listening to your voice"
      : assistantState === "thinking"
        ? "Thinking through response"
        : assistantState === "speaking"
          ? "Speaking response"
          : assistantState === "error"
            ? "Assistant error state"
            : 'Ready. Click to say "How are you?"';

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onTriggerSpeak}
      aria-label={`Interactive Modi AI avatar — ${ariaStateDesc}`}
      className={`group relative flex w-full items-center justify-center rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#22D3EE] cursor-pointer select-none overflow-hidden transition-transform duration-200 active:scale-[0.99] ${
        isDarkBackdrop ? "border border-[#1E3356]" : "border border-[#CBD5E1]"
      }`}
      style={{ backgroundColor: backdropColor }}
    >
      {loadFailed ? (
        <div
          className={`w-full aspect-square max-w-[440px] flex flex-col items-center justify-center p-8 text-center ${
            isDarkBackdrop ? "text-white/80" : "text-[#111318]"
          }`}
        >
          <img
            src={IMAGE_SRC}
            alt="Narendra Modi interactive talking avatar portrait"
            referrerPolicy="no-referrer"
            className="w-64 h-64 object-cover rounded-xl mb-3"
          />
          <span className="text-xs opacity-70">Click to speak</span>
        </div>
      ) : (
        <div className="relative w-full max-w-[440px] aspect-square flex items-center justify-center">
          <canvas
            ref={canvasRef}
            width={720}
            height={720}
            className="w-full h-full block"
          />
          {!imageReady && (
            <div
              className={`absolute inset-0 flex items-center justify-center text-xs ${
                isDarkBackdrop ? "text-white/60" : "text-[#5B6270]"
              }`}
            >
              Loading portrait...
            </div>
          )}
        </div>
      )}
    </button>
  );
};
