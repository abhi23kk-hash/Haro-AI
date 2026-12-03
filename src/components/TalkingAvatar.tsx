import React, { useEffect, useMemo, useRef, useState } from "react";
import type { AssistantState, AvatarConfig, AvatarReaction, Viseme } from "../types/avatar";
import { RealisticModiAvatar } from "./RealisticModiAvatar";

interface TalkingAvatarProps {
  config: AvatarConfig;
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function darkenHex(hex: string, amount = 0.22): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return hex;
  const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * (1 - amount)));
  const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * (1 - amount)));
  const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * (1 - amount)));
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

function lightenHex(hex: string, amount = 0.16): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return hex;
  const r = Math.min(
    255,
    Math.round(parseInt(clean.slice(0, 2), 16) + (255 - parseInt(clean.slice(0, 2), 16)) * amount)
  );
  const g = Math.min(
    255,
    Math.round(parseInt(clean.slice(2, 4), 16) + (255 - parseInt(clean.slice(2, 4), 16)) * amount)
  );
  const b = Math.min(
    255,
    Math.round(parseInt(clean.slice(4, 6), 16) + (255 - parseInt(clean.slice(4, 6), 16)) * amount)
  );
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

export const TalkingAvatar: React.FC<TalkingAvatarProps> = ({
  config,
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
  const containerRef = useRef<HTMLButtonElement | null>(null);
  const targetLookRef = useRef({ x: 0, y: 0 });
  const lastPointerMoveRef = useRef(0);
  const pointerActiveRef = useRef(false);

  const [look, setLook] = useState({ x: 0, y: 0 });
  const [blinkAmount, setBlinkAmount] = useState(0);
  const [breathPhase, setBreathPhase] = useState(0);
  const [headPose, setHeadPose] = useState({ x: 0, y: 0, tilt: 0 });
  const [reducedMotion, setReducedMotion] = useState(false);

  const stateRef = useRef({ assistantState, isSpeaking, mouthOpenness });
  stateRef.current = { assistantState, isSpeaking, mouthOpenness };

  const animRef = useRef({
    lookX: 0,
    lookY: 0,
    headX: 0,
    headY: 0,
    tilt: 0,
    saccadeX: 0,
    saccadeY: 0,
    nextSaccadeAt: 1.6,
    nextBlinkAt: 2.3,
    blinkTimer: -1,
    doubleBlink: false,
  });

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (config.model === "modi") return;
    if (reducedMotion) {
      setLook({ x: 0, y: 0 });
      setBlinkAmount(0);
      setHeadPose({ x: 0, y: 0, tilt: 0 });
      return;
    }

    let frameId: number;
    const start = performance.now();
    let prev = start;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prev) / 1000));
      prev = now;
      const t = (now - start) / 1000;
      const { assistantState: st, isSpeaking: speaking, mouthOpenness: open } =
        stateRef.current;
      const a = animRef.current;

      // Natural blinking schedule
      if (a.blinkTimer < 0 && t >= a.nextBlinkAt) {
        a.blinkTimer = 0;
        a.doubleBlink = Math.random() < 0.18;
      }
      let nextBlink = 0;
      if (a.blinkTimer >= 0) {
        a.blinkTimer += dt;
        const dur = 0.15;
        if (a.blinkTimer >= dur) {
          a.blinkTimer = -1;
          a.nextBlinkAt = a.doubleBlink
            ? t + 0.14
            : t + 2.4 + Math.random() * 3.2;
          a.doubleBlink = false;
          nextBlink = 0;
        } else {
          const p = a.blinkTimer / dur;
          nextBlink =
            p < 0.4
              ? Math.sin((p / 0.4) * (Math.PI / 2))
              : Math.cos(((p - 0.4) / 0.6) * (Math.PI / 2));
        }
      }

      // Micro-saccades & thinking glances
      if (t >= a.nextSaccadeAt) {
        if (st === "thinking") {
          a.saccadeX = (Math.random() > 0.5 ? 1 : -1) * (0.25 + Math.random() * 0.25);
          a.saccadeY = -0.25 - Math.random() * 0.2;
          a.nextSaccadeAt = t + 1.1 + Math.random() * 1.4;
        } else {
          a.saccadeX = (Math.random() - 0.5) * 0.15;
          a.saccadeY = (Math.random() - 0.5) * 0.08;
          a.nextSaccadeAt = t + 2.6 + Math.random() * 3.2;
        }
      }

      // Intelligent gaze: return to camera after 2.6s stillness
      const cursorEngaged =
        pointerActiveRef.current && now - lastPointerMoveRef.current < 2600;
      let goalX = 0;
      let goalY = 0;
      if (st === "error") {
        goalX = 0;
        goalY = 0;
      } else if (st === "thinking") {
        goalX = a.saccadeX;
        goalY = a.saccadeY;
      } else if (cursorEngaged) {
        const pull = st === "speaking" ? 0.35 : st === "listening" ? 0.52 : 0.9;
        goalX = targetLookRef.current.x * pull + a.saccadeX * 0.3;
        goalY = targetLookRef.current.y * pull + a.saccadeY * 0.3;
      } else {
        goalX = a.saccadeX;
        goalY = a.saccadeY;
      }

      a.lookX = damp(a.lookX, goalX, 9.5, dt);
      a.lookY = damp(a.lookY, goalY, 9.5, dt);

      const deadX = Math.max(0, Math.abs(a.lookX) - 0.18) * Math.sign(a.lookX);
      const deadY = Math.max(0, Math.abs(a.lookY) - 0.18) * Math.sign(a.lookY);
      const breath = Math.sin(t * 1.35) * 1.8;
      const swayX = Math.sin(t * 0.55) * 1.1 + Math.cos(t * 0.23) * 0.7;
      const speakNod = speaking ? Math.sin(t * 4.2) * (1.1 + open * 1.8) : 0;
      const stateTilt = st === "listening" ? 1.4 : st === "thinking" ? -1.8 : 0;

      a.headX = damp(a.headX, deadX * 4.2 + swayX, 5.0, dt);
      a.headY = damp(a.headY, deadY * 2.8 + breath * 0.5 + speakNod, 5.5, dt);
      a.tilt = damp(
        a.tilt,
        clamp(deadX * 1.9 + Math.sin(t * 0.4) * 0.7 + stateTilt, -4.5, 4.5),
        4.6,
        dt
      );

      setBreathPhase(t);
      setBlinkAmount(nextBlink);
      setLook({ x: a.lookX, y: a.lookY });
      setHeadPose({ x: a.headX, y: a.headY, tilt: a.tilt });

      frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [config.model, reducedMotion]);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const el = containerRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height * 0.44;
      const dx = clamp((e.clientX - cx) / Math.max(340, window.innerWidth * 0.45), -1, 1);
      const dy = clamp((e.clientY - cy) / Math.max(300, window.innerHeight * 0.45), -1, 1);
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

  if (config.model === "modi") {
    return (
      <RealisticModiAvatar
        backdropColor={config.backdropColor}
        framing={config.portraitFraming}
        assistantState={assistantState}
        isSpeaking={isSpeaking}
        isLoading={isLoading}
        mouthOpenness={mouthOpenness}
        viseme={viseme}
        micLevel={micLevel}
        activeWordIndex={activeWordIndex}
        reaction={reaction}
        onTriggerSpeak={onTriggerSpeak}
      />
    );
  }

  const isDarkBackdrop =
    config.backdropColor === "#0A162C" ||
    config.backdropColor === "#1C212D" ||
    config.backdropColor === "#1B1C1E";

  const hairHighlight = useMemo(() => lightenHex(config.hairColor, 0.2), [config.hairColor]);
  const hairShadow = useMemo(() => darkenHex(config.hairColor, 0.22), [config.hairColor]);
  const outfitShadow = useMemo(() => darkenHex(config.outfitColor, 0.22), [config.outfitColor]);
  const outfitHighlight = useMemo(() => lightenHex(config.outfitColor, 0.14), [config.outfitColor]);
  const lipColor = useMemo(() => darkenHex(config.cheekColor, 0.18), [config.cheekColor]);

  const breathY = reducedMotion ? 0 : Math.sin(breathPhase * 1.35) * 2.0;

  // Clamp pupils strictly inside classic eyeballs (rx=14.5, ry=13.5)
  const pupilX = clamp(look.x * 4.2, -5.2, 5.2);
  const pupilY = clamp(look.y * 3.0, -4.0, 4.0);
  const featureShiftX = look.x * 2.6;
  const featureShiftY = look.y * 1.8;

  const baseBrowLift =
    assistantState === "listening"
      ? -3.2
      : assistantState === "thinking"
        ? 1.4
        : assistantState === "error"
          ? 0.5
          : config.deliveryStyle === "cheerful"
            ? -3.0
            : config.deliveryStyle === "calm"
              ? 0.6
              : -1.1;
  const wordBrowLift =
    isSpeaking && activeWordIndex === 1
      ? -2.0
      : isSpeaking && activeWordIndex === 3
        ? -3.0
        : isSpeaking
          ? -mouthOpenness * 1.8
          : 0;
  const leftBrowY = baseBrowLift + wordBrowLift;
  const rightBrowY =
    baseBrowLift +
    wordBrowLift +
    (assistantState === "thinking" ? -2.2 : config.deliveryStyle === "playful" ? -2.0 : 0);

  const effectiveOpen = isSpeaking ? clamp(mouthOpenness, 0, 1) : 0;

  const mouthShape = useMemo(() => {
    const cx = 210 + featureShiftX * 0.9;
    const cy = 248 + featureShiftY * 0.85;

    if (!isSpeaking || effectiveOpen < 0.02) {
      const smileDepth =
        assistantState === "error" || assistantState === "thinking"
          ? 2.2
          : assistantState === "listening"
            ? 8.0
            : config.deliveryStyle === "cheerful"
              ? 9.0
              : 6.2;
      return {
        mode: "closed" as const,
        cx,
        cy,
        rx: 21,
        ry: 0,
        path: `M ${cx - 21} ${cy - 1} Q ${cx} ${cy + smileDepth} ${cx + 21} ${cy - 1}`,
        cornerLift: smileDepth,
        showTeeth: false,
      };
    }

    if (viseme === "M") {
      return {
        mode: "pressed" as const,
        cx,
        cy,
        rx: 20,
        ry: 0,
        path: `M ${cx - 20} ${cy + 1} Q ${cx} ${cy + 2.5} ${cx + 20} ${cy + 1}`,
        cornerLift: 1.5,
        showTeeth: false,
      };
    }

    if (viseme === "F" || viseme === "V") {
      return {
        mode: "open" as const,
        cx,
        cy: cy + 1.5,
        rx: 21,
        ry: 3.6 + effectiveOpen * 2.2,
        path: "",
        cornerLift: 0,
        showTeeth: true,
      };
    }

    if (viseme === "smile") {
      return {
        mode: "closed" as const,
        cx,
        cy,
        rx: 25,
        ry: 0,
        path: `M ${cx - 24} ${cy - 2} Q ${cx} ${cy + 11} ${cx + 24} ${cy - 2}`,
        cornerLift: 11,
        showTeeth: false,
      };
    }

    let targetRx = 20;
    let targetRy = 8;
    let showTeeth = true;

    if (viseme === "A") {
      targetRx = 21 + effectiveOpen * 3;
      targetRy = 7 + effectiveOpen * 14;
    } else if (viseme === "E") {
      targetRx = 24 + effectiveOpen * 2.5;
      targetRy = 5.5 + effectiveOpen * 8.5;
    } else if (viseme === "I") {
      targetRx = 24 + effectiveOpen * 2;
      targetRy = 4.2 + effectiveOpen * 6;
    } else if (viseme === "O") {
      targetRx = 14 + effectiveOpen * 3;
      targetRy = 7.5 + effectiveOpen * 11;
      showTeeth = effectiveOpen > 0.45;
    } else if (viseme === "U" || viseme === "W") {
      targetRx = viseme === "W" ? 9.5 + effectiveOpen * 2 : 11 + effectiveOpen * 2.5;
      targetRy = 6 + effectiveOpen * 7;
      showTeeth = false;
    }

    return {
      mode: "open" as const,
      cx,
      cy: cy + 2,
      rx: targetRx,
      ry: targetRy,
      path: "",
      cornerLift: 0,
      showTeeth,
    };
  }, [
    assistantState,
    config.deliveryStyle,
    effectiveOpen,
    featureShiftX,
    featureShiftY,
    isSpeaking,
    viseme,
  ]);

  const eyeScaleY = clamp(1 - blinkAmount * 0.94, 0.06, 1.08);

  return (
    <button
      ref={containerRef}
      type="button"
      onClick={onTriggerSpeak}
      aria-label='Activate talking avatar to say "How are you?"'
      className={`group relative flex w-full items-center justify-center rounded-2xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#22D3EE] cursor-pointer select-none overflow-hidden transition-transform duration-200 active:scale-[0.99] ${
        isDarkBackdrop ? "border border-[#1E3356]" : "border border-[#CBD5E1]"
      }`}
      style={{ backgroundColor: config.backdropColor }}
    >
      <svg
        viewBox="0 0 420 420"
        className="w-full max-w-[440px] h-auto block"
        role="img"
        aria-labelledby="avatar-svg-title"
      >
        <title id="avatar-svg-title">
          {config.name}, interactive talking avatar
        </title>

        <defs>
          <radialGradient id="studioGlow" cx="50%" cy="42%" r="55%">
            <stop
              offset="0%"
              stopColor={isDarkBackdrop ? "#18365E" : "#FFFFFF"}
              stopOpacity={isDarkBackdrop ? 0.9 : 0.9}
            />
            <stop
              offset="100%"
              stopColor={config.backdropColor}
              stopOpacity={0}
            />
          </radialGradient>

          <radialGradient id="cheekBlush" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={config.cheekColor} stopOpacity="0.42" />
            <stop offset="100%" stopColor={config.cheekColor} stopOpacity="0" />
          </radialGradient>

          <linearGradient id="sweaterGrad" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={outfitHighlight} />
            <stop offset="100%" stopColor={outfitShadow} />
          </linearGradient>

          <linearGradient id="lensSheen" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.32" />
            <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.18" />
          </linearGradient>

          <clipPath id="mouthCavityClip">
            <ellipse
              cx={mouthShape.cx}
              cy={mouthShape.cy}
              rx={Math.max(1, mouthShape.rx)}
              ry={Math.max(1, mouthShape.ry)}
            />
          </clipPath>
        </defs>

        <circle cx="210" cy="195" r="185" fill="url(#studioGlow)" />

        {/* State-aware acoustic halos */}
        {!reducedMotion &&
          (isSpeaking ||
            isLoading ||
            assistantState === "listening" ||
            assistantState === "thinking") && (
            <g
              opacity={
                assistantState === "listening"
                  ? 0.28 + micLevel * 0.35
                  : isSpeaking
                    ? 0.24 + effectiveOpen * 0.28
                    : 0.35
              }
            >
              <circle
                cx="210"
                cy="195"
                r={
                  assistantState === "listening"
                    ? 158 + micLevel * 14
                    : 154 + effectiveOpen * 16
                }
                fill="none"
                stroke={
                  assistantState === "listening"
                    ? "#10B981"
                    : assistantState === "thinking" || isLoading
                      ? "#F59E0B"
                      : isDarkBackdrop
                        ? "#22D3EE"
                        : "#0891B2"
                }
                strokeWidth="1.8"
                strokeDasharray={
                  assistantState === "thinking" || isLoading ? "12 10" : undefined
                }
              />
            </g>
          )}

        {/* Torso */}
        <g transform={`translate(0, ${breathY})`}>
          <path
            d="M 86 425 C 88 345, 132 308, 210 308 C 288 308, 332 345, 334 425 Z"
            fill="url(#sweaterGrad)"
          />
          <path
            d="M 164 313 Q 210 342 256 313"
            fill="none"
            stroke={outfitShadow}
            strokeWidth="10"
            strokeLinecap="round"
          />
          <path
            d="M 166 312 Q 210 339 254 312"
            fill="none"
            stroke={outfitHighlight}
            strokeWidth="3"
            strokeLinecap="round"
            opacity="0.55"
          />
        </g>

        {/* Neck */}
        <g transform={`translate(${headPose.x * 0.35}, ${breathY * 0.5})`}>
          <path
            d="M 181 268 L 181 318 Q 210 332 239 318 L 239 268 Z"
            fill={config.skinTone}
          />
          <path
            d="M 181 268 Q 210 302 239 268 L 239 288 Q 210 314 181 288 Z"
            fill={config.skinShadow}
            opacity="0.85"
          />
        </g>

        {/* Head Assembly */}
        <g
          transform={`translate(${headPose.x}, ${headPose.y}) rotate(${headPose.tilt} 210 210)`}
        >
          {config.hairStyle === "waves" && (
            <path
              d="M 122 175 C 110 220, 114 282, 134 316 C 148 334, 174 328, 176 300 L 244 300 C 246 328, 272 334, 286 316 C 306 282, 310 220, 298 175 C 292 105, 256 76, 210 76 C 164 76, 128 105, 122 175 Z"
              fill={hairShadow}
            />
          )}
          {config.hairStyle === "bob" && (
            <path
              d="M 126 170 C 118 214, 122 256, 138 278 L 282 278 C 298 256, 302 214, 294 170 C 288 104, 252 78, 210 78 C 168 78, 132 104, 126 170 Z"
              fill={hairShadow}
            />
          )}
          {config.hairStyle === "curly" && (
            <g fill={hairShadow}>
              <circle cx="142" cy="148" r="32" />
              <circle cx="278" cy="148" r="32" />
              <circle cx="132" cy="190" r="28" />
              <circle cx="288" cy="190" r="28" />
              <circle cx="152" cy="108" r="34" />
              <circle cx="268" cy="108" r="34" />
              <circle cx="210" cy="88" r="38" />
            </g>
          )}

          {/* Ears */}
          <ellipse cx="134" cy="196" rx="14" ry="20" fill={config.skinTone} />
          <path
            d="M 131 185 C 127 192, 127 202, 132 206"
            fill="none"
            stroke={config.skinShadow}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <ellipse cx="286" cy="196" rx="14" ry="20" fill={config.skinTone} />
          <path
            d="M 289 185 C 293 192, 293 202, 288 206"
            fill="none"
            stroke={config.skinShadow}
            strokeWidth="2.5"
            strokeLinecap="round"
          />

          {/* Face Base */}
          <path
            d="M 138 175 C 138 118, 168 92, 210 92 C 252 92, 282 118, 282 175 C 282 232, 255 282, 210 286 C 165 282, 138 232, 138 175 Z"
            fill={config.skinTone}
          />

          <ellipse
            cx={168 + featureShiftX * 0.7}
            cy={215 + featureShiftY * 0.7}
            rx="22"
            ry="13"
            fill="url(#cheekBlush)"
          />
          <ellipse
            cx={252 + featureShiftX * 0.7}
            cy={215 + featureShiftY * 0.7}
            rx="22"
            ry="13"
            fill="url(#cheekBlush)"
          />

          {/* Nose */}
          <path
            d={`M ${210 + featureShiftX * 1.15} ${184 + featureShiftY} Q ${204 + featureShiftX * 1.25} ${212 + featureShiftY * 1.05} ${212 + featureShiftX * 1.15} ${217 + featureShiftY * 1.05}`}
            fill="none"
            stroke={config.skinShadow}
            strokeWidth="3.2"
            strokeLinecap="round"
          />

          {/* Eyes & Brows */}
          <g transform={`translate(${featureShiftX}, ${featureShiftY})`}>
            <g transform={`translate(174, 184) scale(1, ${eyeScaleY})`}>
              <ellipse cx="0" cy="0" rx="14.5" ry="13.5" fill="#FFFFFF" />
              <circle cx={pupilX * 0.85} cy={pupilY * 0.85} r="7.8" fill="#1E2430" />
              <circle cx={pupilX * 0.95} cy={pupilY * 0.95} r="4" fill="#0D1017" />
              <circle cx={pupilX * 0.7 - 2.4} cy={pupilY * 0.7 - 2.5} r="2.2" fill="#FFFFFF" />
              <circle cx={pupilX * 0.7 + 2.2} cy={pupilY * 0.7 + 2} r="1" fill="#FFFFFF" opacity="0.75" />
            </g>
            <path
              d="M 158 181 Q 174 167 190 181"
              fill="none"
              stroke="#1E2430"
              strokeWidth={blinkAmount > 0.7 ? "3.2" : "2.6"}
              strokeLinecap="round"
              opacity={blinkAmount > 0.7 ? 0.9 : 0.75}
            />

            <g transform={`translate(246, 184) scale(1, ${eyeScaleY})`}>
              <ellipse cx="0" cy="0" rx="14.5" ry="13.5" fill="#FFFFFF" />
              <circle cx={pupilX * 0.85} cy={pupilY * 0.85} r="7.8" fill="#1E2430" />
              <circle cx={pupilX * 0.95} cy={pupilY * 0.95} r="4" fill="#0D1017" />
              <circle cx={pupilX * 0.7 - 2.4} cy={pupilY * 0.7 - 2.5} r="2.2" fill="#FFFFFF" />
              <circle cx={pupilX * 0.7 + 2.2} cy={pupilY * 0.7 + 2} r="1" fill="#FFFFFF" opacity="0.75" />
            </g>
            <path
              d="M 230 181 Q 246 167 262 181"
              fill="none"
              stroke="#1E2430"
              strokeWidth={blinkAmount > 0.7 ? "3.2" : "2.6"}
              strokeLinecap="round"
              opacity={blinkAmount > 0.7 ? 0.9 : 0.75}
            />

            <path
              d="M 157 161 Q 174 153 191 160"
              fill="none"
              stroke={config.hairColor}
              strokeWidth="4.6"
              strokeLinecap="round"
              transform={`translate(0, ${leftBrowY})`}
              style={{ transition: "transform 160ms ease-out" }}
            />
            <path
              d="M 229 160 Q 246 153 263 161"
              fill="none"
              stroke={config.hairColor}
              strokeWidth="4.6"
              strokeLinecap="round"
              transform={`translate(0, ${rightBrowY})`}
              style={{ transition: "transform 160ms ease-out" }}
            />
          </g>

          {/* Articulated Mouth */}
          {mouthShape.mode === "open" ? (
            <g>
              <ellipse
                cx={mouthShape.cx}
                cy={mouthShape.cy}
                rx={mouthShape.rx}
                ry={mouthShape.ry}
                fill="#4D1924"
              />
              <g clipPath="url(#mouthCavityClip)">
                {mouthShape.showTeeth && (
                  <rect
                    x={mouthShape.cx - mouthShape.rx}
                    y={mouthShape.cy - mouthShape.ry - 1}
                    width={mouthShape.rx * 2}
                    height={Math.min(7.5, Math.max(3.5, mouthShape.ry * 0.65))}
                    rx="3"
                    fill="#FFFDF9"
                  />
                )}
                <ellipse
                  cx={mouthShape.cx}
                  cy={mouthShape.cy + mouthShape.ry * 0.72}
                  rx={mouthShape.rx * 0.75}
                  ry={mouthShape.ry * 0.55}
                  fill="#D66872"
                />
              </g>
              <ellipse
                cx={mouthShape.cx}
                cy={mouthShape.cy}
                rx={mouthShape.rx}
                ry={mouthShape.ry}
                fill="none"
                stroke={lipColor}
                strokeWidth="2.6"
              />
            </g>
          ) : (
            <g>
              <path
                d={mouthShape.path}
                fill="none"
                stroke="#5A232B"
                strokeWidth={mouthShape.mode === "pressed" ? "4.0" : "3.2"}
                strokeLinecap="round"
              />
              <path
                d={`M ${mouthShape.cx - 10} ${mouthShape.cy + mouthShape.cornerLift * 0.68 + 4} Q ${mouthShape.cx} ${mouthShape.cy + mouthShape.cornerLift * 0.72 + 6} ${mouthShape.cx + 10} ${mouthShape.cy + mouthShape.cornerLift * 0.68 + 4}`}
                fill="none"
                stroke={config.skinShadow}
                strokeWidth="2"
                strokeLinecap="round"
                opacity="0.7"
              />
            </g>
          )}

          {/* Eyewear */}
          {config.eyewear !== "none" && (
            <g transform={`translate(${featureShiftX * 1.05}, ${featureShiftY * 1.05})`}>
              {config.eyewear === "rectangular" ? (
                <g>
                  <rect
                    x="148"
                    y="167"
                    width="52"
                    height="31"
                    rx="5"
                    fill="url(#lensSheen)"
                    stroke="#6B7280"
                    strokeWidth="1.9"
                  />
                  <rect
                    x="220"
                    y="167"
                    width="52"
                    height="31"
                    rx="5"
                    fill="url(#lensSheen)"
                    stroke="#6B7280"
                    strokeWidth="1.9"
                  />
                  <path
                    d="M 200 179 Q 210 175 220 179"
                    fill="none"
                    stroke="#6B7280"
                    strokeWidth="2.2"
                  />
                  <line x1="138" y1="178" x2="148" y2="178" stroke="#6B7280" strokeWidth="2.2" />
                  <line x1="272" y1="178" x2="282" y2="178" stroke="#6B7280" strokeWidth="2.2" />
                </g>
              ) : config.eyewear === "round" ? (
                <g fill="rgba(255,255,255,0.08)" stroke="#374151" strokeWidth="2.4">
                  <circle cx="174" cy="184" r="24" />
                  <circle cx="246" cy="184" r="24" />
                  <path d="M 198 182 Q 210 178 222 182" fill="none" />
                  <line x1="138" y1="181" x2="150" y2="183" />
                  <line x1="270" y1="183" x2="282" y2="181" />
                </g>
              ) : (
                <g fill="rgba(255,255,255,0.06)" stroke="#5C3A21" strokeWidth="4.2">
                  <rect x="148" y="164" width="52" height="40" rx="13" />
                  <rect x="220" y="164" width="52" height="40" rx="13" />
                  <path d="M 200 180 Q 210 176 220 180" fill="none" />
                  <line x1="138" y1="178" x2="148" y2="180" />
                  <line x1="272" y1="180" x2="282" y2="178" />
                </g>
              )}
            </g>
          )}

          {/* Front Hair */}
          {config.hairStyle === "waves" && (
            <g>
              <path
                d="M 132 162 C 132 104, 168 78, 212 78 C 258 78, 290 106, 288 162 C 276 132, 250 116, 224 114 C 194 134, 160 134, 132 162 Z"
                fill={config.hairColor}
              />
              <path
                d="M 162 102 Q 204 86 248 102"
                fill="none"
                stroke={hairHighlight}
                strokeWidth="4"
                strokeLinecap="round"
                opacity="0.45"
              />
            </g>
          )}

          {config.hairStyle === "crop" && (
            <g>
              <path
                d="M 134 166 C 132 106, 164 78, 210 78 C 256 78, 288 106, 286 166 C 278 134, 260 118, 232 114 C 212 112, 186 116, 164 128 C 148 138, 140 152, 134 166 Z"
                fill={config.hairColor}
              />
              <path
                d="M 176 96 Q 212 86 244 98"
                fill="none"
                stroke={hairHighlight}
                strokeWidth="4"
                strokeLinecap="round"
                opacity="0.4"
              />
            </g>
          )}

          {config.hairStyle === "curly" && (
            <g fill={config.hairColor}>
              <circle cx="164" cy="112" r="24" />
              <circle cx="196" cy="98" r="26" />
              <circle cx="232" cy="100" r="26" />
              <circle cx="260" cy="116" r="22" />
              <circle cx="144" cy="134" r="19" />
              <circle cx="276" cy="136" r="19" />
            </g>
          )}

          {config.hairStyle === "bob" && (
            <g>
              <path
                d="M 130 166 C 132 104, 166 78, 210 78 C 254 78, 288 104, 290 166 C 274 140, 250 128, 210 128 C 170 128, 146 140, 130 166 Z"
                fill={config.hairColor}
              />
              <path
                d="M 164 108 Q 210 94 256 108"
                fill="none"
                stroke={hairHighlight}
                strokeWidth="4.5"
                strokeLinecap="round"
                opacity="0.45"
              />
            </g>
          )}
        </g>
      </svg>
    </button>
  );
};
