import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { Download, Loader2, RotateCcw } from "lucide-react";
import type { AssistantState, PortraitFraming, Viseme } from "../types/avatar";

interface ThreeElderAvatarProps {
  backdropColor: string;
  framing: PortraitFraming;
  assistantState: AssistantState;
  isSpeaking: boolean;
  isLoading: boolean;
  mouthOpenness: number;
  viseme: Viseme;
  micLevel?: number;
  activeWordIndex: number;
  onTriggerSpeak: () => void;
}

const GLB_URL = "/assets/models/indian_elder_assistant.glb";

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function setMorphWeight(
  meshes: THREE.Mesh[],
  name: string,
  value: number
): void {
  for (const m of meshes) {
    const dict = m.morphTargetDictionary;
    const infl = m.morphTargetInfluences;
    if (!dict || !infl) continue;
    const idx = dict[name];
    if (idx !== undefined) {
      infl[idx] = value;
    }
  }
}

export const ThreeElderAvatar: React.FC<ThreeElderAvatarProps> = ({
  backdropColor,
  framing,
  assistantState,
  isSpeaking,
  isLoading,
  mouthOpenness,
  viseme,
  micLevel = 0,
  activeWordIndex,
  onTriggerSpeak,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [modelReady, setModelReady] = useState(false);

  const targetLookRef = useRef({ x: 0, y: 0 });
  const lastPointerMoveRef = useRef(0);
  const pointerActiveRef = useRef(false);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);

  const propsRef = useRef({
    backdropColor,
    framing,
    assistantState,
    isSpeaking,
    isLoading,
    mouthOpenness,
    viseme,
    micLevel,
    activeWordIndex,
  });
  propsRef.current = {
    backdropColor,
    framing,
    assistantState,
    isSpeaking,
    isLoading,
    mouthOpenness,
    viseme,
    micLevel,
    activeWordIndex,
  };

  const isDarkBackdrop =
    backdropColor === "#1C212D" || backdropColor === "#1B1C1E";

  // Global cursor gaze tracking
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const host = hostRef.current;
      if (!host) return;
      const rect = host.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.38;
      const nx = clamp(
        (e.clientX - cx) / Math.max(320, window.innerWidth * 0.42),
        -1,
        1
      );
      const ny = clamp(
        (e.clientY - cy) / Math.max(280, window.innerHeight * 0.42),
        -1,
        1
      );
      targetLookRef.current = { x: nx, y: ny };
      lastPointerMoveRef.current = performance.now();
      pointerActiveRef.current = true;
    };

    const onPointerLeave = () => {
      pointerActiveRef.current = false;
      targetLookRef.current = { x: 0, y: 0 };
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("mouseleave", onPointerLeave);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("mouseleave", onPointerLeave);
    };
  }, []);

  // Main Three.js WebGL Stage & GLB Loader
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let disposed = false;
    let rafId = 0;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
    });

    const gl = renderer.getContext();
    const glRenderer = String(gl.getParameter(gl.RENDERER) ?? "");
    const isSoftwareGl = /swiftshader|llvmpipe|software/i.test(glRenderer);

    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.touchAction = "pan-y";

    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(propsRef.current.backdropColor);

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
    camera.position.set(0, 0.46, 1.48);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.enableZoom = true;
    controls.minDistance = 0.72;
    controls.maxDistance = 2.4;
    controls.minPolarAngle = Math.PI * 0.25;
    controls.maxPolarAngle = Math.PI * 0.68;
    controls.minAzimuthAngle = -Math.PI * 0.42;
    controls.maxAzimuthAngle = Math.PI * 0.42;
    controls.target.set(0, 0.41, 0.02);
    controls.update();

    // IBL reflections via RoomEnvironment PMREM
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.58;

    // 3-Point Warm/Cool Studio Lighting
    const hemi = new THREE.HemisphereLight("#F9FBFF", "#D6C4B2", 0.46);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight("#FFF4E6", 2.05);
    keyLight.position.set(1.35, 2.15, 2.2);
    keyLight.castShadow = true;
    const shadowSize = isSoftwareGl ? 512 : 1024;
    keyLight.shadow.mapSize.set(shadowSize, shadowSize);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 6;
    keyLight.shadow.camera.left = -0.8;
    keyLight.shadow.camera.right = 0.8;
    keyLight.shadow.camera.top = 1.0;
    keyLight.shadow.camera.bottom = -0.3;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight("#DCE9FA", 0.78);
    fillLight.position.set(-1.7, 1.25, 1.5);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight("#FFE4C4", 0.92);
    rimLight.position.set(-0.45, 1.75, -1.9);
    scene.add(rimLight);

    // Subtle soft shadow catcher under waist bust
    const shadowPlaneGeo = new THREE.PlaneGeometry(2.4, 2.4);
    shadowPlaneGeo.rotateX(-Math.PI / 2);
    const shadowPlaneMat = new THREE.ShadowMaterial({ opacity: 0.14 });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.position.set(0, -0.02, 0);
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);

    const syncSize = () => {
      if (disposed) return;
      const w = Math.max(240, host.clientWidth);
      const h = Math.max(240, host.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    syncSize();
    const ro = new ResizeObserver(syncSize);
    ro.observe(host);

    // Loaded rig references
    let loadedRoot: THREE.Object3D | null = null;
    const boneMap: Record<string, THREE.Bone> = {};
    const boneRestQuats: Record<string, THREE.Quaternion> = {};
    const morphMeshes: THREE.Mesh[] = [];

    const loader = new GLTFLoader();
    loader.load(
      GLB_URL,
      (gltf) => {
        if (disposed) return;
        loadedRoot = gltf.scene;
        loadedRoot.traverse((obj) => {
          if ((obj as THREE.Bone).isBone) {
            boneMap[obj.name] = obj as THREE.Bone;
            boneRestQuats[obj.name] = obj.quaternion.clone();
          }
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
            if (m.morphTargetDictionary && m.morphTargetInfluences) {
              morphMeshes.push(m);
            }
          }
        });
        scene.add(loadedRoot);
        setLoadError(null);
        setModelReady(true);
      },
      undefined,
      (err) => {
        if (disposed) return;
        console.error("Failed to load GLB model:", err);
        setLoadError("Unable to load 3D character GLB.");
      }
    );

    const animState = {
      lookX: 0,
      lookY: 0,
      headYaw: 0,
      headPitch: 0,
      headRoll: 0,
      saccadeX: 0,
      saccadeY: 0,
      nextSaccadeAt: 1.5,
      nextBlinkAt: 2.2,
      blinkTimer: -1,
      doubleBlink: false,
      smileWeight: 0.25,
      browRaise: 0.08,
      browFurrow: 0,
      jawAngle: 0,
      morphWeights: {
        mouthOpen: 0,
        mouthA: 0,
        mouthE: 0,
        mouthI: 0,
        mouthO: 0,
        mouthU: 0,
        mouthM: 0,
        mouthF: 0,
      },
      lastFraming: propsRef.current.framing,
      camGoalPos: new THREE.Vector3(0, 0.46, 1.48),
      camGoalTarget: new THREE.Vector3(0, 0.41, 0.02),
      camTransition: false,
    };

    const tempEuler = new THREE.Euler();
    const tempQuat = new THREE.Quaternion();

    const applyBoneOffset = (
      name: string,
      rx: number,
      ry: number,
      rz: number
    ) => {
      const b = boneMap[name];
      const rest = boneRestQuats[name];
      if (!b || !rest) return;
      tempEuler.set(rx, ry, rz, "YXZ");
      tempQuat.setFromEuler(tempEuler);
      b.quaternion.copy(rest).multiply(tempQuat);
    };

    const mqReduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const startTime = performance.now();
    let prevTime = startTime;

    const animate = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);

      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      const t = (now - startTime) / 1000;
      const p = propsRef.current;

      // Sync backdrop color cleanly
      const bgCol = scene.background as THREE.Color;
      const desiredBg = new THREE.Color(p.backdropColor);
      if (!bgCol.equals(desiredBg)) {
        bgCol.copy(desiredBg);
      }

      // Smoothly reframe when user toggles Full Bust vs Close-Up
      if (p.framing !== animState.lastFraming) {
        animState.lastFraming = p.framing;
        if (p.framing === "closeup") {
          animState.camGoalPos.set(0, 0.65, 0.88);
          animState.camGoalTarget.set(0, 0.635, 0.04);
        } else {
          animState.camGoalPos.set(0, 0.46, 1.48);
          animState.camGoalTarget.set(0, 0.41, 0.02);
        }
        animState.camTransition = true;
      }

      if (animState.camTransition) {
        camera.position.lerp(animState.camGoalPos, 1 - Math.exp(-6.5 * dt));
        controls.target.lerp(animState.camGoalTarget, 1 - Math.exp(-6.5 * dt));
        if (camera.position.distanceTo(animState.camGoalPos) < 0.005) {
          animState.camTransition = false;
        }
      }

      controls.update();

      if (loadedRoot && !mqReduced.matches) {
        const st = p.assistantState;
        const speaking = p.isSpeaking;
        const open = speaking ? clamp(p.mouthOpenness, 0, 1) : 0;

        // 1. Natural blinking schedule
        if (animState.blinkTimer < 0 && t >= animState.nextBlinkAt) {
          animState.blinkTimer = 0;
          animState.doubleBlink = Math.random() < 0.18;
        }
        let blinkVal = 0;
        if (animState.blinkTimer >= 0) {
          animState.blinkTimer += dt;
          const dur = 0.15;
          if (animState.blinkTimer >= dur) {
            animState.blinkTimer = -1;
            animState.nextBlinkAt = animState.doubleBlink
              ? t + 0.13
              : t + 2.3 + Math.random() * 3.1;
            animState.doubleBlink = false;
          } else {
            const prog = animState.blinkTimer / dur;
            blinkVal =
              prog < 0.4
                ? Math.sin((prog / 0.4) * (Math.PI / 2))
                : Math.cos(((prog - 0.4) / 0.6) * (Math.PI / 2));
          }
        }
        setMorphWeight(morphMeshes, "blinkLeft", blinkVal);
        setMorphWeight(morphMeshes, "blinkRight", blinkVal);

        // 2. Micro-saccades & thinking glances
        if (t >= animState.nextSaccadeAt) {
          if (st === "thinking") {
            animState.saccadeX =
              (Math.random() > 0.5 ? 1 : -1) * (0.28 + Math.random() * 0.25);
            animState.saccadeY = -0.25 - Math.random() * 0.2;
            animState.nextSaccadeAt = t + 1.0 + Math.random() * 1.3;
          } else {
            animState.saccadeX = (Math.random() - 0.5) * 0.14;
            animState.saccadeY = (Math.random() - 0.5) * 0.08;
            animState.nextSaccadeAt = t + 2.4 + Math.random() * 3.0;
          }
        }

        // 3. Intelligent eye tracking (returns smoothly to camera)
        const cursorEngaged =
          pointerActiveRef.current && now - lastPointerMoveRef.current < 2600;
        let goalLookX = 0;
        let goalLookY = 0;
        if (st === "error") {
          goalLookX = 0;
          goalLookY = 0;
        } else if (st === "thinking") {
          goalLookX = animState.saccadeX;
          goalLookY = animState.saccadeY;
        } else if (cursorEngaged) {
          const pull =
            st === "speaking" ? 0.35 : st === "listening" ? 0.52 : 0.88;
          goalLookX =
            targetLookRef.current.x * pull + animState.saccadeX * 0.25;
          goalLookY =
            targetLookRef.current.y * pull + animState.saccadeY * 0.25;
        } else {
          goalLookX = animState.saccadeX;
          goalLookY = animState.saccadeY;
        }

        animState.lookX = damp(animState.lookX, goalLookX, 9.5, dt);
        animState.lookY = damp(animState.lookY, goalLookY, 9.5, dt);

        // Rotate LeftEye & RightEye bones safely inside sockets
        const eyeYaw = clamp(animState.lookX * 0.24, -0.26, 0.26);
        const eyePitch = clamp(animState.lookY * 0.16, -0.16, 0.16);
        applyBoneOffset("LeftEye", eyePitch, eyeYaw, 0);
        applyBoneOffset("RightEye", eyePitch, eyeYaw, 0);

        // 4. Natural breathing + head/neck/arm poise
        const breath = Math.sin(t * 1.45);
        applyBoneOffset("Spine", breath * 0.01, Math.sin(t * 0.4) * 0.01, 0);
        applyBoneOffset("Chest", -breath * 0.018, Math.sin(t * 0.35) * 0.012, 0);

        const deadX =
          Math.max(0, Math.abs(animState.lookX) - 0.16) *
          Math.sign(animState.lookX);
        const deadY =
          Math.max(0, Math.abs(animState.lookY) - 0.16) *
          Math.sign(animState.lookY);
        const idleYaw = Math.sin(t * 0.5) * 0.025 + Math.cos(t * 0.22) * 0.015;
        const speakNod = speaking
          ? Math.sin(t * 4.4) * (0.018 + open * 0.032)
          : 0;
        const stateRoll =
          st === "listening" ? 0.032 : st === "thinking" ? -0.04 : 0;

        animState.headYaw = damp(
          animState.headYaw,
          deadX * 0.18 + idleYaw,
          4.8,
          dt
        );
        animState.headPitch = damp(
          animState.headPitch,
          deadY * 0.12 + breath * 0.012 + speakNod,
          5.2,
          dt
        );
        animState.headRoll = damp(
          animState.headRoll,
          clamp(deadX * 0.05 + Math.sin(t * 0.38) * 0.015 + stateRoll, -0.1, 0.1),
          4.5,
          dt
        );

        applyBoneOffset(
          "Neck",
          animState.headPitch * 0.38,
          animState.headYaw * 0.38,
          animState.headRoll * 0.35
        );
        applyBoneOffset(
          "Head",
          animState.headPitch * 0.62,
          animState.headYaw * 0.62,
          animState.headRoll * 0.65
        );

        // Subtle arm & articulated hand breathing + conversational poise
        const speakLift = speaking ? 0.025 + open * 0.035 : 0;
        const handGesture = speaking ? Math.sin(t * 3.1) * 0.035 * (0.4 + open) : 0;
        applyBoneOffset(
          "LeftUpperArm",
          -speakLift * 0.5,
          0,
          0.02 + breath * 0.014
        );
        applyBoneOffset(
          "RightUpperArm",
          -speakLift * 0.5,
          0,
          -0.02 - breath * 0.014
        );
        applyBoneOffset(
          "LeftForeArm",
          -speakLift - handGesture * 0.4,
          0,
          0.01
        );
        applyBoneOffset(
          "RightForeArm",
          -speakLift + handGesture * 0.4,
          0,
          -0.01
        );
        applyBoneOffset("LeftHand", -handGesture, 0.04, 0.03);
        applyBoneOffset("RightHand", handGesture, -0.04, -0.03);
        applyBoneOffset("LeftFingers", breath * 0.025 + open * 0.06, 0, 0);
        applyBoneOffset("RightFingers", breath * 0.025 + open * 0.06, 0, 0);

        // 5. Facial expression morphs
        const smileTarget =
          st === "error" || st === "thinking"
            ? 0.05
            : st === "listening"
              ? 0.42
              : speaking && p.viseme === "smile"
                ? 0.68
                : speaking
                  ? 0.24
                  : 0.32;
        const browRaiseTarget =
          st === "listening"
            ? 0.34
            : speaking && (p.activeWordIndex === 1 || p.activeWordIndex === 3)
              ? 0.32
              : speaking
                ? open * 0.22
                : 0.08;
        const browFurrowTarget = st === "thinking" ? 0.42 : 0;

        animState.smileWeight = damp(animState.smileWeight, smileTarget, 7, dt);
        animState.browRaise = damp(animState.browRaise, browRaiseTarget, 8, dt);
        animState.browFurrow = damp(
          animState.browFurrow,
          browFurrowTarget,
          7,
          dt
        );

        setMorphWeight(morphMeshes, "smile", animState.smileWeight);
        setMorphWeight(morphMeshes, "browRaise", animState.browRaise);
        setMorphWeight(morphMeshes, "browFurrow", animState.browFurrow);

        // 6. Accurate speech lip-sync (morph targets + Jaw bone)
        const targets = {
          mouthOpen: 0,
          mouthA: 0,
          mouthE: 0,
          mouthI: 0,
          mouthO: 0,
          mouthU: 0,
          mouthM: 0,
          mouthF: 0,
        };
        let jawGoal = 0;

        if (speaking && open > 0.02) {
          switch (p.viseme) {
            case "A":
              targets.mouthA = clamp(0.45 + open * 0.65, 0, 1);
              targets.mouthOpen = clamp(open * 0.45, 0, 1);
              jawGoal = 0.065 + open * 0.085;
              break;
            case "E":
              targets.mouthE = clamp(0.45 + open * 0.55, 0, 1);
              targets.mouthOpen = clamp(open * 0.25, 0, 1);
              jawGoal = 0.04 + open * 0.055;
              break;
            case "I":
              targets.mouthI = clamp(0.5 + open * 0.5, 0, 1);
              jawGoal = 0.025 + open * 0.04;
              break;
            case "O":
              targets.mouthO = clamp(0.45 + open * 0.6, 0, 1);
              jawGoal = 0.05 + open * 0.07;
              break;
            case "U":
            case "W":
              targets.mouthU = clamp(0.55 + open * 0.5, 0, 1);
              jawGoal = 0.03 + open * 0.04;
              break;
            case "M":
              targets.mouthM = 0.85;
              jawGoal = 0.005;
              break;
            case "F":
            case "V":
              targets.mouthF = 0.82;
              jawGoal = 0.015;
              break;
            case "smile":
              targets.mouthI = 0.2;
              jawGoal = 0.01;
              break;
            default:
              targets.mouthOpen = clamp(open * 0.6, 0, 1);
              jawGoal = open * 0.07;
              break;
          }
        }

        const lipRate = speaking ? 24 : 16;
        (Object.keys(targets) as Array<keyof typeof targets>).forEach((k) => {
          animState.morphWeights[k] = damp(
            animState.morphWeights[k],
            targets[k],
            lipRate,
            dt
          );
          setMorphWeight(morphMeshes, k, animState.morphWeights[k]);
        });

        animState.jawAngle = damp(animState.jawAngle, jawGoal, lipRate, dt);
        applyBoneOffset("Jaw", animState.jawAngle, 0, 0);
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    const canvas = renderer.domElement;
    const onContextLost = (e: Event) => {
      e.preventDefault();
      cancelAnimationFrame(rafId);
    };
    const onContextRestored = () => {
      if (!disposed) {
        rafId = requestAnimationFrame(animate);
      }
    };
    canvas.addEventListener("webglcontextlost", onContextLost);
    canvas.addEventListener("webglcontextrestored", onContextRestored);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      canvas.removeEventListener("webglcontextrestored", onContextRestored);
      controls.dispose();
      envRT.dispose();
      pmrem.dispose();
      shadowPlaneGeo.dispose();
      shadowPlaneMat.dispose();

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          mats.forEach((mat) => {
            if (!mat) return;
            const std = mat as THREE.MeshStandardMaterial;
            std.map?.dispose();
            std.normalMap?.dispose();
            std.roughnessMap?.dispose();
            std.metalnessMap?.dispose();
            std.aoMap?.dispose();
            mat.dispose();
          });
        }
      });

      renderer.dispose();
      if (canvas.parentNode === host) {
        host.removeChild(canvas);
      }
    };
  }, []);

  const ringColor =
    assistantState === "listening"
      ? "#10B981"
      : assistantState === "thinking" || isLoading
        ? "#D97706"
        : isSpeaking
          ? "#2563EB"
          : "transparent";

  return (
    <div
      className={`relative w-full aspect-[1/1] max-h-[460px] rounded-2xl overflow-hidden select-none ${
        isDarkBackdrop ? "" : "border border-[#E2E5EB]"
      }`}
      style={{
        backgroundColor: backdropColor,
        boxShadow:
          ringColor !== "transparent"
            ? `inset 0 0 0 2px ${ringColor}`
            : undefined,
      }}
    >
      <div
        ref={hostRef}
        role="button"
        tabIndex={0}
        aria-label='Activate 3D talking avatar to say "How are you?"'
        onPointerDown={(e) => {
          pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          const start = pointerDownPosRef.current;
          pointerDownPosRef.current = null;
          if (!start) return;
          if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 6) {
            onTriggerSpeak();
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onTriggerSpeak();
          }
        }}
        className="w-full h-full cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-[#2563EB]"
      />

      {!modelReady && !loadError && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 pointer-events-none"
          style={{ backgroundColor: backdropColor }}
        >
          <Loader2 className="w-6 h-6 animate-spin text-[#2563EB]" />
          <span
            className={`text-xs font-medium ${
              isDarkBackdrop ? "text-white/80" : "text-[#5B6270]"
            }`}
          >
            Loading 3D Character GLB...
          </span>
        </div>
      )}

      {loadError && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-white/95">
          <p className="text-sm text-[#7F1D1D] font-medium">{loadError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-3.5 py-2 rounded-xl bg-[#111318] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reload</span>
          </button>
        </div>
      )}

      {modelReady && (
        <a
          href={GLB_URL}
          download="indian_elder_assistant.glb"
          onClick={(e) => e.stopPropagation()}
          className={`absolute bottom-3 right-3 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors ${
            isDarkBackdrop
              ? "border-white/20 bg-[#1B1C1E] text-white hover:bg-[#272B36]"
              : "border-[#E2E5EB] bg-white text-[#111318] hover:bg-[#F9FAFB]"
          }`}
        >
          <Download className="w-3 h-3" aria-hidden="true" />
          <span>Download GLB</span>
        </a>
      )}
    </div>
  );
};
