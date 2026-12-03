import * as THREE from "three";
import {
  createCreamKurtaTextures,
  createHairStrandTextures,
  createIrisTexture,
  createSaffronSilkTextures,
  createSkinTextures,
} from "./proceduralTextures";

export const ELDER_MORPH_NAMES = [
  "blinkLeft",
  "blinkRight",
  "smile",
  "mouthOpen",
  "mouthA",
  "mouthE",
  "mouthI",
  "mouthO",
  "mouthU",
  "mouthM",
  "mouthF",
  "browRaise",
  "browFurrow",
] as const;

export type ElderMorphName = (typeof ELDER_MORPH_NAMES)[number];

export interface ElderAssistantRig {
  root: THREE.Group;
  skeleton: THREE.Skeleton;
  bones: Record<string, THREE.Bone>;
  morphMeshes: THREE.Mesh[];
  animations: THREE.AnimationClip[];
  dispose: () => void;
}

type BoneWeightsSpec = {
  indices: [number, number, number, number];
  weights: [number, number, number, number];
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

function gaussian2(
  x: number,
  y: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number
): number {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  return Math.exp(-(dx * dx + dy * dy));
}

function gaussian3(
  x: number,
  y: number,
  z: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number
): number {
  const dx = (x - cx) / rx;
  const dy = (y - cy) / ry;
  const dz = (z - cz) / rz;
  return Math.exp(-(dx * dx + dy * dy + dz * dz));
}

function createSkeletonRig(): {
  rootBone: THREE.Bone;
  bones: Record<string, THREE.Bone>;
  boneList: THREE.Bone[];
  boneIndexMap: Map<string, number>;
} {
  const hips = new THREE.Bone();
  hips.name = "Hips";
  hips.position.set(0, 0.03, 0);

  const spine = new THREE.Bone();
  spine.name = "Spine";
  spine.position.set(0, 0.14, 0);
  hips.add(spine);

  const chest = new THREE.Bone();
  chest.name = "Chest";
  chest.position.set(0, 0.17, 0);
  spine.add(chest);

  const neck = new THREE.Bone();
  neck.name = "Neck";
  neck.position.set(0, 0.145, 0.005);
  chest.add(neck);

  const head = new THREE.Bone();
  head.name = "Head";
  head.position.set(0, 0.085, 0.01);
  neck.add(head);

  const jaw = new THREE.Bone();
  jaw.name = "Jaw";
  jaw.position.set(0, 0.042, 0.024);
  head.add(jaw);

  const leftEye = new THREE.Bone();
  leftEye.name = "LeftEye";
  leftEye.position.set(0.0325, 0.108, 0.072);
  head.add(leftEye);

  const rightEye = new THREE.Bone();
  rightEye.name = "RightEye";
  rightEye.position.set(-0.0325, 0.108, 0.072);
  head.add(rightEye);

  // Left arm chain (+X is character's left)
  const leftShoulder = new THREE.Bone();
  leftShoulder.name = "LeftShoulder";
  leftShoulder.position.set(0.058, 0.095, -0.008);
  chest.add(leftShoulder);

  const leftUpperArm = new THREE.Bone();
  leftUpperArm.name = "LeftUpperArm";
  leftUpperArm.position.set(0.132, -0.008, 0.0);
  leftShoulder.add(leftUpperArm);

  const leftForeArm = new THREE.Bone();
  leftForeArm.name = "LeftForeArm";
  leftForeArm.position.set(0.045, -0.222, 0.032);
  leftUpperArm.add(leftForeArm);

  const leftHand = new THREE.Bone();
  leftHand.name = "LeftHand";
  leftHand.position.set(-0.028, -0.175, 0.102);
  leftForeArm.add(leftHand);

  const leftThumb = new THREE.Bone();
  leftThumb.name = "LeftThumb";
  leftThumb.position.set(-0.022, -0.018, 0.022);
  leftHand.add(leftThumb);

  const leftFingers = new THREE.Bone();
  leftFingers.name = "LeftFingers";
  leftFingers.position.set(-0.004, -0.056, 0.02);
  leftHand.add(leftFingers);

  // Right arm chain (-X is character's right)
  const rightShoulder = new THREE.Bone();
  rightShoulder.name = "RightShoulder";
  rightShoulder.position.set(-0.058, 0.095, -0.008);
  chest.add(rightShoulder);

  const rightUpperArm = new THREE.Bone();
  rightUpperArm.name = "RightUpperArm";
  rightUpperArm.position.set(-0.132, -0.008, 0.0);
  rightShoulder.add(rightUpperArm);

  const rightForeArm = new THREE.Bone();
  rightForeArm.name = "RightForeArm";
  rightForeArm.position.set(-0.045, -0.222, 0.032);
  rightUpperArm.add(rightForeArm);

  const rightHand = new THREE.Bone();
  rightHand.name = "RightHand";
  rightHand.position.set(0.028, -0.175, 0.102);
  rightForeArm.add(rightHand);

  const rightThumb = new THREE.Bone();
  rightThumb.name = "RightThumb";
  rightThumb.position.set(0.022, -0.018, 0.022);
  rightHand.add(rightThumb);

  const rightFingers = new THREE.Bone();
  rightFingers.name = "RightFingers";
  rightFingers.position.set(0.004, -0.056, 0.02);
  rightHand.add(rightFingers);

  const boneList = [
    hips,
    spine,
    chest,
    neck,
    head,
    jaw,
    leftEye,
    rightEye,
    leftShoulder,
    leftUpperArm,
    leftForeArm,
    leftHand,
    leftThumb,
    leftFingers,
    rightShoulder,
    rightUpperArm,
    rightForeArm,
    rightHand,
    rightThumb,
    rightFingers,
  ];

  const bones: Record<string, THREE.Bone> = {};
  const boneIndexMap = new Map<string, number>();
  boneList.forEach((b, i) => {
    bones[b.name] = b;
    boneIndexMap.set(b.name, i);
  });

  hips.updateMatrixWorld(true);
  return { rootBone: hips, bones, boneList, boneIndexMap };
}

function assignSkinAttributes(
  geometry: THREE.BufferGeometry,
  weightFn: (x: number, y: number, z: number) => BoneWeightsSpec
): void {
  const pos = geometry.getAttribute("position");
  const count = pos.count;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    const spec = weightFn(pos.getX(i), pos.getY(i), pos.getZ(i));
    const sum =
      spec.weights[0] + spec.weights[1] + spec.weights[2] + spec.weights[3] || 1;
    for (let k = 0; k < 4; k++) {
      skinIndices[i * 4 + k] = spec.indices[k];
      skinWeights[i * 4 + k] = spec.weights[k] / sum;
    }
  }

  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeights, 4));
}

function buildGridGeometry(
  cols: number,
  rows: number,
  wrapU: boolean,
  evalFn: (
    u: number,
    v: number
  ) => { x: number; y: number; z: number; color?: [number, number, number] },
  withVertexColors = false
): THREE.BufferGeometry {
  const vertCols = cols + 1;
  const vertRows = rows + 1;
  const count = vertCols * vertRows;

  const positions = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const colors = withVertexColors ? new Float32Array(count * 3) : null;

  for (let r = 0; r <= rows; r++) {
    const v = r / rows;
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const idx = r * vertCols + c;
      const pt = evalFn(u, v);
      positions[idx * 3] = pt.x;
      positions[idx * 3 + 1] = pt.y;
      positions[idx * 3 + 2] = pt.z;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
      if (colors) {
        const col = pt.color ?? [1, 1, 1];
        colors[idx * 3] = col[0];
        colors[idx * 3 + 1] = col[1];
        colors[idx * 3 + 2] = col[2];
      }
    }
  }

  const indices: number[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * vertCols + c;
      const b = r * vertCols + (c + 1);
      const d = (r + 1) * vertCols + c;
      const e = (r + 1) * vertCols + (c + 1);
      indices.push(a, b, d);
      indices.push(b, e, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  if (colors) {
    geom.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  }
  geom.setIndex(indices);
  geom.computeVertexNormals();

  // Stitch normals smoothly across periodic wrap seam
  if (wrapU) {
    const norm = geom.getAttribute("normal");
    const nVec = new THREE.Vector3();
    const n2 = new THREE.Vector3();
    for (let r = 0; r <= rows; r++) {
      const i0 = r * vertCols;
      const i1 = r * vertCols + cols;
      nVec.fromBufferAttribute(norm, i0);
      n2.fromBufferAttribute(norm, i1);
      nVec.add(n2).normalize();
      norm.setXYZ(i0, nVec.x, nVec.y, nVec.z);
      norm.setXYZ(i1, nVec.x, nVec.y, nVec.z);
    }
    norm.needsUpdate = true;
  }

  return geom;
}

function mergeGeometries(
  geoms: THREE.BufferGeometry[],
  withColors = false
): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIndices = 0;
  for (const g of geoms) {
    totalVerts += g.getAttribute("position").count;
    totalIndices += g.index ? g.index.count : g.getAttribute("position").count;
  }

  const pos = new Float32Array(totalVerts * 3);
  const norm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const col = withColors ? new Float32Array(totalVerts * 3) : null;
  const idx = new Uint32Array(totalIndices);

  let vOffset = 0;
  let iOffset = 0;

  for (const g of geoms) {
    const pAttr = g.getAttribute("position");
    const nAttr = g.getAttribute("normal");
    const uAttr = g.getAttribute("uv");
    const cAttr = withColors ? g.getAttribute("color") : null;
    const count = pAttr.count;

    for (let i = 0; i < count; i++) {
      const vi = vOffset + i;
      pos[vi * 3] = pAttr.getX(i);
      pos[vi * 3 + 1] = pAttr.getY(i);
      pos[vi * 3 + 2] = pAttr.getZ(i);
      if (nAttr) {
        norm[vi * 3] = nAttr.getX(i);
        norm[vi * 3 + 1] = nAttr.getY(i);
        norm[vi * 3 + 2] = nAttr.getZ(i);
      }
      if (uAttr) {
        uv[vi * 2] = uAttr.getX(i);
        uv[vi * 2 + 1] = uAttr.getY(i);
      }
      if (col) {
        if (cAttr) {
          col[vi * 3] = cAttr.getX(i);
          col[vi * 3 + 1] = cAttr.getY(i);
          col[vi * 3 + 2] = cAttr.getZ(i);
        } else {
          col[vi * 3] = 1;
          col[vi * 3 + 1] = 1;
          col[vi * 3 + 2] = 1;
        }
      }
    }

    if (g.index) {
      for (let i = 0; i < g.index.count; i++) {
        idx[iOffset + i] = g.index.getX(i) + vOffset;
      }
      iOffset += g.index.count;
    } else {
      for (let i = 0; i < count; i++) {
        idx[iOffset + i] = vOffset + i;
      }
      iOffset += count;
    }
    vOffset += count;
    g.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.Float32BufferAttribute(norm, 3));
  out.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  if (col) {
    out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

/**
 * Shared morphological deformation delta calculator used synchronously across
 * Face, Beard, Mustache, and Eyebrows so skin + facial hair move as one unified rig.
 */
function computeFacialMorphDeltas(
  morphName: ElderMorphName,
  x: number,
  y: number,
  z: number
): [number, number, number] {
  const eyeY = 0.678;
  const eyeX = 0.0325;
  const mouthY = 0.614;
  const mouthZ = 0.098;

  switch (morphName) {
    case "blinkLeft": {
      if (x < 0.005 || z < 0.055) return [0, 0, 0];
      const upper = gaussian2(x, y, eyeX, eyeY + 0.0085, 0.017, 0.008);
      const lower = gaussian2(x, y, eyeX, eyeY - 0.0075, 0.016, 0.006);
      const dy = -upper * 0.0125 + lower * 0.0032;
      const dz = (upper + lower) * 0.0035;
      return [0, dy, dz];
    }
    case "blinkRight": {
      if (x > -0.005 || z < 0.055) return [0, 0, 0];
      const upper = gaussian2(x, y, -eyeX, eyeY + 0.0085, 0.017, 0.008);
      const lower = gaussian2(x, y, -eyeX, eyeY - 0.0075, 0.016, 0.006);
      const dy = -upper * 0.0125 + lower * 0.0032;
      const dz = (upper + lower) * 0.0035;
      return [0, dy, dz];
    }
    case "smile": {
      if (z < 0.035) return [0, 0, 0];
      const cornerL = gaussian2(x, y, 0.022, mouthY, 0.016, 0.016);
      const cornerR = gaussian2(x, y, -0.022, mouthY, 0.016, 0.016);
      const corners = cornerL + cornerR;
      const cheekL = gaussian2(x, y, 0.038, 0.646, 0.022, 0.018);
      const cheekR = gaussian2(x, y, -0.038, 0.646, 0.022, 0.018);
      const cheeks = cheekL + cheekR;
      const upperLip = gaussian2(x, y, 0, mouthY + 0.005, 0.022, 0.007);
      const dx = Math.sign(x) * (corners * 0.0055 + cheeks * 0.0022);
      const dy = corners * 0.0072 + cheeks * 0.004 + upperLip * 0.002;
      const dz = -corners * 0.0022 + cheeks * 0.003;
      return [dx, dy, dz];
    }
    case "mouthOpen": {
      if (z < 0.02) return [0, 0, 0];
      const jawFactor =
        smoothstep(0.628, 0.602, y) * gaussian2(x, y, 0, 0.585, 0.048, 0.045);
      const lowerLip = gaussian3(x, y, z, 0, mouthY - 0.006, mouthZ, 0.028, 0.012, 0.035);
      const upperLip = gaussian3(x, y, z, 0, mouthY + 0.006, mouthZ, 0.024, 0.008, 0.03);
      const dy = -jawFactor * 0.015 - lowerLip * 0.0085 + upperLip * 0.0028;
      const dz = -jawFactor * 0.005 - lowerLip * 0.0025;
      return [0, dy, dz];
    }
    case "mouthA": {
      if (z < 0.02) return [0, 0, 0];
      const jawFactor =
        smoothstep(0.625, 0.598, y) * gaussian2(x, y, 0, 0.582, 0.05, 0.046);
      const lowerLip = gaussian3(x, y, z, 0, mouthY - 0.006, mouthZ, 0.028, 0.012, 0.035);
      const upperLip = gaussian3(x, y, z, 0, mouthY + 0.007, mouthZ, 0.026, 0.008, 0.03);
      const corners =
        gaussian2(x, y, 0.022, mouthY, 0.015, 0.014) +
        gaussian2(x, y, -0.022, mouthY, 0.015, 0.014);
      return [
        Math.sign(x) * corners * 0.003,
        -jawFactor * 0.016 - lowerLip * 0.009 + upperLip * 0.004,
        -jawFactor * 0.005 + upperLip * 0.001,
      ];
    }
    case "mouthE": {
      if (z < 0.025) return [0, 0, 0];
      const corners =
        gaussian2(x, y, 0.022, mouthY, 0.018, 0.015) +
        gaussian2(x, y, -0.022, mouthY, 0.018, 0.015);
      const lowerLip = gaussian2(x, y, 0, mouthY - 0.006, 0.028, 0.011);
      const upperLip = gaussian2(x, y, 0, mouthY + 0.006, 0.026, 0.008);
      return [
        Math.sign(x) * corners * 0.0065,
        -lowerLip * 0.0075 + upperLip * 0.0035 + corners * 0.002,
        -corners * 0.002,
      ];
    }
    case "mouthI": {
      if (z < 0.025) return [0, 0, 0];
      const corners =
        gaussian2(x, y, 0.023, mouthY, 0.02, 0.016) +
        gaussian2(x, y, -0.023, mouthY, 0.02, 0.016);
      const lowerLip = gaussian2(x, y, 0, mouthY - 0.005, 0.026, 0.009);
      const upperLip = gaussian2(x, y, 0, mouthY + 0.005, 0.025, 0.008);
      return [
        Math.sign(x) * corners * 0.0075,
        -lowerLip * 0.005 + upperLip * 0.003 + corners * 0.003,
        -corners * 0.0025,
      ];
    }
    case "mouthO": {
      if (z < 0.02) return [0, 0, 0];
      const mouthRing = gaussian2(x, y, 0, mouthY, 0.032, 0.02);
      const lowerLip = gaussian2(x, y, 0, mouthY - 0.006, 0.024, 0.012);
      const upperLip = gaussian2(x, y, 0, mouthY + 0.006, 0.024, 0.009);
      const jawFactor =
        smoothstep(0.62, 0.59, y) * gaussian2(x, y, 0, 0.585, 0.04, 0.04);
      return [
        -x * mouthRing * 0.24,
        -jawFactor * 0.01 - lowerLip * 0.0085 + upperLip * 0.0035,
        mouthRing * 0.0065 - jawFactor * 0.003,
      ];
    }
    case "mouthU": {
      if (z < 0.02) return [0, 0, 0];
      const pucker = gaussian2(x, y, 0, mouthY, 0.034, 0.022);
      const lowerLip = gaussian2(x, y, 0, mouthY - 0.006, 0.022, 0.01);
      const upperLip = gaussian2(x, y, 0, mouthY + 0.006, 0.022, 0.008);
      return [
        -x * pucker * 0.34,
        -lowerLip * 0.004 + upperLip * 0.002,
        pucker * 0.0085,
      ];
    }
    case "mouthM": {
      if (z < 0.03) return [0, 0, 0];
      const upperPress = gaussian2(x, y, 0, mouthY + 0.004, 0.028, 0.008);
      const lowerPress = gaussian2(x, y, 0, mouthY - 0.004, 0.028, 0.008);
      return [
        0,
        -upperPress * 0.0038 + lowerPress * 0.0038,
        -(upperPress + lowerPress) * 0.002,
      ];
    }
    case "mouthF": {
      if (z < 0.03) return [0, 0, 0];
      const lowerTuck = gaussian2(x, y, 0, mouthY - 0.005, 0.025, 0.009);
      const upperRaise = gaussian2(x, y, 0, mouthY + 0.005, 0.024, 0.008);
      return [0, lowerTuck * 0.003 + upperRaise * 0.004, -lowerTuck * 0.0045];
    }
    case "browRaise": {
      if (z < 0.05) return [0, 0, 0];
      const brow =
        gaussian2(x, y, 0.031, 0.703, 0.026, 0.015) +
        gaussian2(x, y, -0.031, 0.703, 0.026, 0.015);
      return [0, brow * 0.0075, brow * 0.0012];
    }
    case "browFurrow": {
      if (z < 0.05) return [0, 0, 0];
      const innerL = gaussian2(x, y, 0.017, 0.7, 0.018, 0.014);
      const innerR = gaussian2(x, y, -0.017, 0.7, 0.018, 0.014);
      const inner = innerL + innerR;
      return [-Math.sign(x) * inner * 0.0045, -inner * 0.0055, inner * 0.0015];
    }
  }
}

function attachMorphTargets(geometry: THREE.BufferGeometry): void {
  const pos = geometry.getAttribute("position");
  const count = pos.count;
  const targets: THREE.Float32BufferAttribute[] = [];

  for (const name of ELDER_MORPH_NAMES) {
    const deltas = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const [dx, dy, dz] = computeFacialMorphDeltas(
        name,
        pos.getX(i),
        pos.getY(i),
        pos.getZ(i)
      );
      deltas[i * 3] = dx;
      deltas[i * 3 + 1] = dy;
      deltas[i * 3 + 2] = dz;
    }
    targets.push(new THREE.Float32BufferAttribute(deltas, 3));
  }

  geometry.morphAttributes.position = targets;
  geometry.morphTargetsRelative = true;
}

function registerMorphDictionary(mesh: THREE.Mesh): void {
  mesh.morphTargetDictionary = {};
  ELDER_MORPH_NAMES.forEach((name, idx) => {
    mesh.morphTargetDictionary![name] = idx;
  });
  mesh.morphTargetInfluences = new Array(ELDER_MORPH_NAMES.length).fill(0);
}

/**
 * High-resolution sculpted head, neck, orbital eye sockets, nose, lips, and ears.
 */
function buildHeadAndEarsGeometry(): THREE.BufferGeometry {
  // 128 x 96 anatomical head-to-neck loft
  const headGrid = buildGridGeometry(
    128,
    96,
    true,
    (u, v) => {
      const phi = u * Math.PI * 2;
      // theta goes from neck base (y=0.47) over crown (y=0.785)
      // v=0 -> bottom of neck (y=0.47), v=1 -> crown pole
      const sPhi = Math.sin(phi);
      const cPhi = Math.cos(phi);
      const frontWeight = Math.max(0, cPhi); // 1 at front +Z (phi=0), 0 behind

      let y = 0.47 + v * 0.315;
      let rx = 0.056;
      let rz = 0.058;
      let zOffset = 0.008;

      if (v < 0.24) {
        // Neck column transitioning into jaw/skull base
        const t = v / 0.24;
        const neckCurve = Math.sin(t * Math.PI);
        rx = 0.058 - neckCurve * 0.004 + smoothstep(0.65, 1.0, t) * 0.015;
        rz = 0.058 - neckCurve * 0.003 + smoothstep(0.6, 1.0, t) * 0.022;
        zOffset = 0.004 + t * 0.012;
      } else {
        // Skull / face profile (v from 0.24 to 1.0)
        const f = (v - 0.24) / 0.76; // 0=chin/jaw underside, 1=crown
        const arch = Math.sin(f * Math.PI * 0.94 + 0.14);
        // Slightly fuller noble jaw tapering naturally at temples and rounding over crown
        const jawFullness = gaussian2(f, 0.22, 0.22, 0.22, 0.2, 0.2);
        const topPinch = smoothstep(0.75, 1.0, f);
        rx = (0.075 * arch + jawFullness * 0.008) * (1 - topPinch * 0.94);
        rz = (0.092 * arch + jawFullness * 0.01) * (1 - topPinch * 0.94);
        zOffset = 0.016 - f * 0.008;
        // Close crown pole cleanly
        if (v > 0.985) {
          const cap = 1 - (v - 0.985) / 0.015;
          rx *= cap;
          rz *= cap;
          y = 0.785 - (1 - cap) * 0.002;
        }
      }

      let x = sPhi * rx;
      let z = cPhi * rz + zOffset;

      // Flatten chin underside cleanly at v~0.24..0.33
      if (v >= 0.22 && v <= 0.36 && frontWeight > 0.2) {
        const chinShelf =
          gaussian2(u > 0.5 ? u - 1 : u, v, 0, 0.28, 0.14, 0.06) * frontWeight;
        z += chinShelf * 0.012;
        y -= chinShelf * 0.004;
      }

      // Sculpt detailed anterior facial anatomy
      let ao = 1.0;
      let lipRose = 0.0;
      let cheekWarm = 0.0;

      if (cPhi > -0.15 && y > 0.56 && y < 0.75) {
        // Cranial temple hollowing & brow bone projection
        const browRidge =
          (gaussian2(x, y, 0.032, 0.701, 0.025, 0.011) +
            gaussian2(x, y, -0.032, 0.701, 0.025, 0.011)) *
          frontWeight;
        z += browRidge * 0.0075;

        const glabella = gaussian2(x, y, 0, 0.695, 0.012, 0.011) * frontWeight;
        z += glabella * 0.004;

        // Deep orbital eye sockets
        const socketL = gaussian2(x, y, 0.0325, 0.678, 0.0185, 0.0135);
        const socketR = gaussian2(x, y, -0.0325, 0.678, 0.0185, 0.0135);
        const socket = Math.max(socketL, socketR) * frontWeight;
        z -= socket * 0.0135;
        ao -= socket * 0.12;

        // Upper & lower eyelid rims wrapping snug around eyeballs
        const upperLidL = gaussian2(x, y, 0.0325, 0.6885, 0.015, 0.0042);
        const upperLidR = gaussian2(x, y, -0.0325, 0.6885, 0.015, 0.0042);
        const lowerLidL = gaussian2(x, y, 0.0325, 0.668, 0.015, 0.0042);
        const lowerLidR = gaussian2(x, y, -0.0325, 0.668, 0.015, 0.0042);
        const eyeAperture =
          (gaussian2(x, y, 0.0325, 0.678, 0.0115, 0.0062) +
            gaussian2(x, y, -0.0325, 0.678, 0.0115, 0.0062)) *
          frontWeight;
        z += (upperLidL + upperLidR + lowerLidL + lowerLidR) * 0.0095 * frontWeight;
        // Tuck aperture slightly back so eyeball protrudes cleanly through opening
        z -= eyeAperture * 0.011;
        ao -= eyeAperture * 0.16;

        // Sculpted nose bridge, tip, and alar nostrils
        const bridge = gaussian2(x, y, 0, 0.666, 0.009, 0.022) * frontWeight;
        const tip = gaussian2(x, y, 0, 0.646, 0.011, 0.01) * frontWeight;
        const wingL = gaussian2(x, y, 0.0115, 0.643, 0.0065, 0.0065) * frontWeight;
        const wingR = gaussian2(x, y, -0.0115, 0.643, 0.0065, 0.0065) * frontWeight;
        const nostrilL = gaussian2(x, y, 0.0085, 0.6385, 0.004, 0.0035) * frontWeight;
        const nostrilR = gaussian2(x, y, -0.0085, 0.6385, 0.004, 0.0035) * frontWeight;
        z += bridge * 0.016 + tip * 0.022 + (wingL + wingR) * 0.01;
        y -= tip * 0.002;
        z -= (nostrilL + nostrilR) * 0.006;
        ao -= (nostrilL + nostrilR) * 0.25;

        // Zygomatic cheekbones & warm cheek tint
        const cheekL = gaussian2(x, y, 0.042, 0.65, 0.021, 0.018) * frontWeight;
        const cheekR = gaussian2(x, y, -0.042, 0.65, 0.021, 0.018) * frontWeight;
        z += (cheekL + cheekR) * 0.0065;
        cheekWarm = Math.max(cheekL, cheekR);

        // Nasolabial fold crease
        const foldL = gaussian2(x, y, 0.025, 0.628, 0.007, 0.018) * frontWeight;
        const foldR = gaussian2(x, y, -0.025, 0.628, 0.007, 0.018) * frontWeight;
        z -= (foldL + foldR) * 0.0028;
        ao -= (foldL + foldR) * 0.08;

        // Philtrum groove
        const philtrum = gaussian2(x, y, 0, 0.626, 0.0045, 0.007) * frontWeight;
        z -= philtrum * 0.0025;

        // Sculpted upper & lower vermilion lips + mouth parting seam
        const upperLip = gaussian2(x, y, 0, 0.6185, 0.019, 0.0046) * frontWeight;
        const lowerLip = gaussian2(x, y, 0, 0.609, 0.017, 0.005) * frontWeight;
        const lipSeam = gaussian2(x, y, 0, 0.6138, 0.02, 0.0022) * frontWeight;
        z += (upperLip * 0.0075 + lowerLip * 0.007) - lipSeam * 0.0065;
        lipRose = Math.min(1, (upperLip + lowerLip) * 1.15);
        ao -= lipSeam * 0.26;

        // Chin prominence
        const chin = gaussian2(x, y, 0, 0.585, 0.02, 0.014) * frontWeight;
        z += chin * 0.009;
      }

      // Neck sub-chin AO
      if (v < 0.28) {
        ao -= (1 - v / 0.28) * 0.14;
      }

      const rCol = clamp(ao * (1 + cheekWarm * 0.05 + lipRose * 0.06), 0.55, 1.05);
      const gCol = clamp(ao * (1 - cheekWarm * 0.04 - lipRose * 0.16), 0.45, 1.0);
      const bCol = clamp(ao * (1 - cheekWarm * 0.06 - lipRose * 0.18), 0.42, 1.0);

      return { x, y, z, color: [rCol, gCol, bCol] };
    },
    true
  );

  // Build left and right sculpted anatomical ears
  const buildEar = (side: 1 | -1) =>
    buildGridGeometry(
      32,
      20,
      true,
      (u, v) => {
        const theta = u * Math.PI * 2;
        const phi = v * Math.PI;
        const sinP = Math.sin(phi);
        const cosP = Math.cos(phi);

        // Kidney-shaped outer helix + inner concha bowl + soft earlobe
        const outerR = 0.016 * sinP;
        const earH = 0.031 * cosP;
        const earDepth = 0.01 * sinP * Math.sin(theta);

        // Concha depression on anterior face
        const isFront = Math.sin(theta) > 0;
        const bowl =
          isFront && sinP > 0.35
            ? gaussian2(Math.cos(theta) * sinP, cosP, 0.1, 0.0, 0.5, 0.45) * 0.0045
            : 0;
        const helixRim =
          sinP > 0.72 && Math.cos(theta) < 0.4 ? 0.0032 : 0;

        const localX = side * (0.072 + Math.max(0, earDepth + helixRim - bowl));
        const localY = 0.668 + earH - (cosP < -0.4 ? 0.003 : 0);
        const localZ = 0.006 - Math.cos(theta) * outerR * 0.85;

        const shade = 1 - bowl * 35;
        return {
          x: localX,
          y: localY,
          z: localZ,
          color: [shade, shade * 0.96, shade * 0.94],
        };
      },
      true
    );

  return mergeGeometries([headGrid, buildEar(1), buildEar(-1)], true);
}

/**
 * Full white beard sculpted cleanly around jaw/chin/cheeks with carved lip opening.
 */
function buildBeardGeometry(): THREE.BufferGeometry {
  return buildGridGeometry(88, 44, false, (u, v) => {
    // u wraps cheek-to-cheek across chin (-115 deg to +115 deg)
    const angle = (u - 0.5) * Math.PI * 1.24;
    // v goes from beard bottom tip (0) to upper cheek/sideburn line (1)
    const sA = Math.sin(angle);
    const cA = Math.cos(angle);

    const y = 0.548 + v * 0.118;
    // Taper beard cleanly toward chin bottom and sideburns
    const bottomTaper = smoothstep(0.0, 0.25, v);
    const sideFade = 1 - Math.pow(Math.abs(u - 0.5) * 2, 2.6) * 0.35;

    // Beard envelope sits snugly 4-9mm proud of skin
    let rx = (0.074 + (1 - v) * 0.004) * bottomTaper * sideFade + 0.012;
    let rz = (0.095 + (1 - v) * 0.011) * bottomTaper + 0.014;

    // Pull beard softly inward below jaw at bottom tip so chin looks dignified & trimmed
    if (v < 0.18) {
      const tipNarrow = smoothstep(0, 0.18, v);
      rx *= 0.45 + tipNarrow * 0.55;
      rz *= 0.65 + tipNarrow * 0.35;
    }

    let x = sA * rx;
    let z = cA * rz + 0.014;

    // Carve clean elliptical mouth opening around lips so lips & mouth movement stay visible!
    const mouthCut = gaussian2(x, y, 0, 0.614, 0.027, 0.015);
    const hairClump =
      Math.sin(u * Math.PI * 46) * 0.0014 +
      Math.cos(v * Math.PI * 18 + u * 20) * 0.0009;

    // Push vertices inside lip zone smoothly behind lip surface & curl edges
    if (mouthCut > 0.35) {
      z -= (mouthCut - 0.35) * 0.024;
    } else {
      z += hairClump * smoothstep(0.08, 0.4, v);
      rx += hairClump * 0.5;
    }

    // Tuck upper cheek margin seamlessly into skin
    const topTuck = smoothstep(0.76, 1.0, v);
    z -= topTuck * 0.007;

    return { x, y, z };
  });
}

function buildMustacheGeometry(): THREE.BufferGeometry {
  return buildGridGeometry(52, 18, false, (u, v) => {
    const t = (u - 0.5) * 2; // -1 to +1
    const arch = Math.cos(t * Math.PI * 0.45);
    const edgeFade = Math.sin(v * Math.PI);

    const x = t * 0.036;
    const y = 0.6285 - Math.abs(t) * 0.009 + (v - 0.5) * 0.012 * (0.65 + 0.35 * arch);
    const baseZ = 0.104 - t * t * 0.022;
    const hairRidge = Math.sin(u * Math.PI * 36) * 0.0012;
    const z = baseZ + edgeFade * (0.0065 + hairRidge);

    return { x, y, z };
  });
}

function buildEyebrowsGeometry(): THREE.BufferGeometry {
  const buildSide = (side: 1 | -1) =>
    buildGridGeometry(34, 12, false, (u, v) => {
      const t = u; // 0 inner -> 1 outer
      const arch = Math.sin(t * Math.PI * 0.85);
      const thick = Math.sin(v * Math.PI) * (1 - t * 0.42);
      const x = side * (0.013 + t * 0.036);
      const y = 0.699 + arch * 0.0065 + (v - 0.5) * 0.0085 * (1 - t * 0.35);
      const curveZ = 0.101 - t * t * 0.018;
      const ridge = Math.sin(u * Math.PI * 24) * 0.0009;
      const z = curveZ + thick * (0.0052 + ridge);
      return { x, y, z };
    });

  return mergeGeometries([buildSide(1), buildSide(-1)]);
}

function buildHairGeometry(): THREE.BufferGeometry {
  return buildGridGeometry(96, 44, true, (u, v) => {
    const phi = u * Math.PI * 2;
    const sPhi = Math.sin(phi);
    const cPhi = Math.cos(phi);

    // Covers crown, temples, and nape cleanly while leaving forehead/face clear
    // v=0 is bottom hairline / nape, v=1 is crown apex
    const y = 0.635 + v * 0.16;
    const f = clamp((y - 0.605) / 0.185, 0, 1);
    const arch = Math.sin(f * Math.PI * 0.92 + 0.16);
    const topPinch = smoothstep(0.8, 1.0, f);

    // Extra combed crown volume on top & brushed-back sides
    const frontFaceMask = smoothstep(0.18, 0.68, cPhi);
    const hairlineRise = frontFaceMask * smoothstep(0.0, 0.72, 1 - v);

    let rx = 0.08 * arch * (1 - topPinch * 0.94) + 0.0045;
    let rz = 0.097 * arch * (1 - topPinch * 0.94) + 0.0045;

    // Gentle side part asymmetry for distinguished natural hair silhouette
    const partOffset = gaussian2(sPhi, v, 0.45, 0.75, 0.3, 0.25) * 0.005;
    const strandGroove =
      (Math.sin(phi * 28 + v * 5) * 0.0014 + Math.cos(phi * 14) * 0.0012) *
      (1 - topPinch);

    rx += strandGroove + partOffset;
    rz += strandGroove;

    let x = sPhi * rx;
    let z = cPhi * rz + 0.011;

    // Tuck hairline cleanly at forehead (front) so face skin shows cleanly below y=0.715
    if (cPhi > 0.25 && y < 0.728) {
      const pushBack = frontFaceMask * smoothstep(0.728, 0.64, y);
      z -= pushBack * 0.028;
      // Keep neat sideburns along x=±0.068
      const sideburn = gaussian2(Math.abs(x), y, 0.068, 0.665, 0.014, 0.032);
      z += sideburn * 0.016;
    }

    if (v > 0.985) {
      const cap = 1 - (v - 0.985) / 0.015;
      x *= cap;
      z = 0.011 + (z - 0.011) * cap;
    }

    return { x, y: y + hairlineRise * 0.018, z };
  });
}

function buildEyeballGeometry(radius = 0.0142): THREE.BufferGeometry {
  const geom = new THREE.SphereGeometry(radius, 36, 28);
  const pos = geom.getAttribute("position");
  const uv = geom.getAttribute("uv");

  // Map front hemisphere directly to planar iris/pupil texture center (0.5, 0.5)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (z >= 0) {
      uv.setXY(i, 0.5 + (x / radius) * 0.48, 0.5 + (y / radius) * 0.48);
    } else {
      const angle = Math.atan2(y, x);
      uv.setXY(i, 0.5 + Math.cos(angle) * 0.49, 0.5 + Math.sin(angle) * 0.49);
    }
  }
  uv.needsUpdate = true;
  return geom;
}

function buildKurtaGeometry(): THREE.BufferGeometry {
  // Torso cream kurta + inner Mandarin collar
  const torso = buildGridGeometry(72, 42, true, (u, v) => {
    const phi = u * Math.PI * 2;
    const sPhi = Math.sin(phi);
    const cPhi = Math.cos(phi);

    let y = -0.018 + v * 0.56; // -0.018 (waist hem) up to 0.542 (collar top)
    let rx = 0.162;
    let rz = 0.114;
    let zOff = -0.002;

    if (v < 0.72) {
      // Waist to chest
      const t = v / 0.72;
      rx = 0.162 + t * 0.032;
      rz = 0.112 + Math.sin(t * Math.PI * 0.7) * 0.016;
      // Subtle front belly / fabric drape
      if (cPhi > 0) rz += Math.sin(t * Math.PI) * 0.008 * cPhi;
    } else if (v < 0.89) {
      // Shoulders tapering toward neck base
      const t = (v - 0.72) / 0.17;
      rx = 0.194 - smoothstep(0, 1, t) * 0.128;
      rz = 0.116 - smoothstep(0, 1, t) * 0.052;
      zOff = t * 0.006;
    } else {
      // Crisp inner cream Mandarin collar peeking cleanly above Nehru jacket
      const t = (v - 0.89) / 0.11;
      rx = 0.064 - t * 0.003;
      rz = 0.064 - t * 0.002;
      zOff = 0.006;
    }

    const x = sPhi * rx;
    const z = cPhi * rz + zOff;
    return { x, y, z };
  });

  // Tapered curved Kurta sleeve following UpperArm -> ForeArm -> Wrist cuff
  const buildSleeve = (side: 1 | -1) => {
    const p0 = new THREE.Vector3(side * 0.17, 0.432, -0.005);
    const p1 = new THREE.Vector3(side * 0.218, 0.305, 0.016);
    const p2 = new THREE.Vector3(side * 0.232, 0.195, 0.038);
    const p3 = new THREE.Vector3(side * 0.207, 0.042, 0.128);
    const curve = new THREE.CatmullRomCurve3([p0, p1, p2, p3]);
    const frames = curve.computeFrenetFrames(44, false);

    return buildGridGeometry(36, 44, true, (u, v) => {
      const phi = u * Math.PI * 2;
      const pt = curve.getPointAt(v);
      const N = frames.normals[Math.min(44, Math.round(v * 44))];
      const B = frames.binormals[Math.min(44, Math.round(v * 44))];

      // Full shoulder cap -> forearm taper -> neat buttoned cuff lip
      const shoulderFlare = (1 - smoothstep(0, 0.32, v)) * 0.022;
      const elbowPleat =
        Math.exp(-Math.pow((v - 0.56) * 8, 2)) *
        Math.sin(phi * 5 + v * 12) *
        0.0035;
      const cuffFlare = v > 0.91 ? Math.sin(((v - 0.91) / 0.09) * Math.PI) * 0.004 : 0;
      const baseR = 0.068 - v * 0.025 + shoulderFlare + elbowPleat + cuffFlare;

      const cP = Math.cos(phi) * baseR;
      const sP = Math.sin(phi) * baseR * 0.92;

      return {
        x: pt.x + N.x * cP + B.x * sP,
        y: pt.y + N.y * cP + B.y * sP,
        z: pt.z + N.z * cP + B.z * sP,
      };
    });
  };

  return mergeGeometries([torso, buildSleeve(1), buildSleeve(-1)]);
}

function buildNehruJacketGeometry(): THREE.BufferGeometry {
  // Tailored sleeveless Nehru waistcoat over cream kurta
  const vest = buildGridGeometry(96, 56, true, (u, v) => {
    const phi = u * Math.PI * 2;
    const sPhi = Math.sin(phi);
    const cPhi = Math.cos(phi);

    // y from -0.008 (hem) to 0.53 (top of Mandarin collar)
    const y = -0.008 + v * 0.538;
    let rx = 0.168;
    let rz = 0.12;
    let zOff = 0.0;

    if (v < 0.72) {
      const t = v / 0.72;
      rx = 0.168 + t * 0.028;
      rz = 0.119 + Math.sin(t * Math.PI * 0.7) * 0.018;
      if (cPhi > 0) rz += Math.sin(t * Math.PI) * 0.009 * cPhi;
    } else if (v < 0.905) {
      // Tailored shoulder yoke tapering cleanly into armholes & collar base
      const t = (v - 0.72) / 0.185;
      rx = 0.196 - smoothstep(0, 1, t) * 0.126;
      rz = 0.122 - smoothstep(0, 1, t) * 0.054;
      zOff = t * 0.005;
    } else {
      // Structured Saffron Mandarin collar
      const t = (v - 0.905) / 0.095;
      rx = 0.07 - t * 0.002;
      rz = 0.068 - t * 0.002;
      zOff = 0.005;
    }

    let x = sPhi * rx;
    let z = cPhi * rz + zOff;

    // Armhole tailoring indentation on outer sides at upper chest
    const armholeMask =
      smoothstep(0.65, 0.96, Math.abs(sPhi)) *
      Math.exp(-Math.pow((v - 0.75) * 6.5, 2));
    x *= 1 - armholeMask * 0.14;

    // Overlapping front center placket seam (left over right) + tailored vertical darts
    if (cPhi > 0.75 && v > 0.02 && v < 0.95) {
      const placket = smoothstep(0.018, 0.0, Math.abs(x - 0.004));
      z += placket * 0.0042;
    }

    // Subtle Nehru collar notch opening at front throat
    if (v > 0.89 && cPhi > 0.85 && Math.abs(x) < 0.012) {
      z -= 0.005;
    }

    // Chest welt pocket bevel on character's left (+X)
    if (cPhi > 0.5 && x > 0.04 && x < 0.105 && y > 0.315 && y < 0.345) {
      const lip = Math.exp(-Math.pow((y - 0.33) * 180, 2));
      z += lip * 0.0045;
    }

    // Subtle fabric crease folds around lower ribs
    const drapeFold =
      Math.sin(phi * 7 + v * 10) * 0.0016 * (1 - smoothstep(0.7, 1.0, v));
    z += drapeFold * Math.abs(cPhi);

    return { x, y, z };
  });

  return vest;
}

function buildJacketButtonsGeometry(): THREE.BufferGeometry {
  const buttons: THREE.BufferGeometry[] = [];
  const buttonHeights = [0.46, 0.375, 0.29, 0.205, 0.12];
  for (const by of buttonHeights) {
    // Approximate front jacket surface Z at center placket
    const t = clamp((by + 0.008) / (0.538 * 0.72), 0, 1);
    const bz =
      by > 0.38
        ? 0.132 - smoothstep(0.38, 0.49, by) * 0.056
        : 0.119 + Math.sin(t * Math.PI * 0.7) * 0.024 + 0.007;

    const btn = new THREE.CylinderGeometry(0.0072, 0.0078, 0.0045, 24);
    btn.rotateX(Math.PI / 2);
    btn.translate(0.004, by, bz + 0.003);
    buttons.push(btn);
  }
  return mergeGeometries(buttons);
}

function buildPocketSquareGeometry(): THREE.BufferGeometry {
  // Crisp folded cream silk pocket square tucked in left-chest welt pocket
  const sq = buildGridGeometry(18, 12, false, (u, v) => {
    const x = 0.048 + u * 0.048;
    const peak = Math.sin(u * Math.PI * 1.45) * 0.012 + (u > 0.5 ? 0.005 : 0);
    const y = 0.332 + v * (0.016 + peak);
    const z = 0.121 - Math.pow((x - 0.048) * 3.5, 2) * 0.02 + v * 0.002;
    return { x, y, z };
  });
  return sq;
}

/**
 * Detailed articulated half-body hand: sculpted palm + 5 multi-segment fingers + fingernails.
 */
function buildDetailedHandParts(side: 1 | -1): {
  handGeo: THREE.BufferGeometry;
  nailsGeo: THREE.BufferGeometry;
} {
  // Wrist anchor sits cleanly at LeftHand / RightHand bone origin
  const wx = side * 0.207;
  const wy = 0.027;
  const wz = 0.127;

  // Sculpted palm (28 x 22 grid)
  const palm = buildGridGeometry(28, 22, true, (u, v) => {
    const phi = u * Math.PI * 2;
    const cP = Math.cos(phi);
    const sP = Math.sin(phi);

    // Local coordinates before mirroring: palm extends down & slightly forward
    const t = v; // 0=wrist cuff, 1=knuckles
    const width = 0.028 + Math.sin(t * Math.PI * 0.72) * 0.014;
    const thick = 0.0155 - t * 0.0025;

    // Slight natural palm cup on inner side (-side in X / +Z)
    const cup = cP < 0 ? Math.sin(t * Math.PI) * 0.0035 * Math.abs(cP) : 0;
    // Thenar thumb pad fullness
    const thenar =
      gaussian2(sP, t, -side * 0.7, 0.42, 0.55, 0.32) * 0.0055;

    const lx = sP * width;
    const ly = -t * 0.072;
    const lz = cP * thick + t * 0.018 + cup + thenar;

    // Close distal knuckle cap smoothly
    const cap = v > 0.93 ? 1 - (v - 0.93) / 0.07 : 1;
    return {
      x: wx + lx * cap,
      y: wy + ly,
      z: wz + lz * (0.7 + 0.3 * cap),
    };
  });

  const fingerMeshes: THREE.BufferGeometry[] = [palm];
  const nailMeshes: THREE.BufferGeometry[] = [];

  const addFinger = (
    baseLocal: [number, number, number],
    dirBase: THREE.Vector3,
    length: number,
    radius: number,
    curlAmount: number
  ) => {
    // 3-segment curved spine for natural finger curl & knuckle swellings
    const d0 = dirBase.clone().normalize();
    const inward = new THREE.Vector3(-side * 0.65, -0.35, 0.65).normalize();
    const p0 = new THREE.Vector3(wx + baseLocal[0], wy + baseLocal[1], wz + baseLocal[2]);
    const p1 = p0.clone().addScaledVector(d0, length * 0.42);
    const p2 = p1
      .clone()
      .addScaledVector(
        d0.clone().lerp(inward, curlAmount * 0.45).normalize(),
        length * 0.33
      );
    const p3 = p2
      .clone()
      .addScaledVector(
        d0.clone().lerp(inward, curlAmount * 0.85).normalize(),
        length * 0.25
      );

    const curve = new THREE.CatmullRomCurve3([p0, p1, p2, p3]);
    const frames = curve.computeFrenetFrames(22, false);

    const fingerGeo = buildGridGeometry(18, 22, true, (u, v) => {
      const phi = u * Math.PI * 2;
      const pt = curve.getPointAt(v);
      const N = frames.normals[Math.min(22, Math.round(v * 22))];
      const B = frames.binormals[Math.min(22, Math.round(v * 22))];

      // Phalanx taper + subtle knuckle swellings at v~0.42 and v~0.75 + rounded tip
      const k1 = Math.exp(-Math.pow((v - 0.42) * 14, 2)) * 0.0012;
      const k2 = Math.exp(-Math.pow((v - 0.74) * 16, 2)) * 0.0009;
      const tipCap = v > 0.86 ? Math.cos(((v - 0.86) / 0.14) * (Math.PI / 2)) : 1;
      const r = (radius * (1 - v * 0.24) + k1 + k2) * tipCap;

      const cP = Math.cos(phi) * r;
      const sP = Math.sin(phi) * r * 0.9;
      return {
        x: pt.x + N.x * cP + B.x * sP,
        y: pt.y + N.y * cP + B.y * sP,
        z: pt.z + N.z * cP + B.z * sP,
      };
    });
    fingerMeshes.push(fingerGeo);

    // Sculpted fingernail resting on dorsal tip of finger
    const nailGeo = new THREE.SphereGeometry(radius * 0.68, 14, 10);
    nailGeo.scale(0.85, 1.15, 0.35);
    const tipPt = curve.getPointAt(0.87);
    const tipTan = curve.getTangentAt(0.87);
    const dorsal = new THREE.Vector3(side * 0.7, 0.2, 0.5).normalize();
    nailGeo.lookAt(dorsal);
    nailGeo.translate(
      tipPt.x + dorsal.x * radius * 0.62 - tipTan.x * 0.002,
      tipPt.y + dorsal.y * radius * 0.62 - tipTan.y * 0.002,
      tipPt.z + dorsal.z * radius * 0.62 - tipTan.z * 0.002
    );
    nailMeshes.push(nailGeo);
  };

  // Thumb
  addFinger(
    [-side * 0.022, -0.024, 0.015],
    new THREE.Vector3(-side * 0.32, -0.78, 0.55),
    0.056,
    0.0098,
    0.35
  );
  // Index
  addFinger(
    [-side * 0.016, -0.068, 0.024],
    new THREE.Vector3(-side * 0.16, -0.92, 0.36),
    0.072,
    0.0085,
    0.42
  );
  // Middle
  addFinger(
    [-side * 0.004, -0.07, 0.019],
    new THREE.Vector3(-side * 0.12, -0.93, 0.34),
    0.078,
    0.0088,
    0.48
  );
  // Ring
  addFinger(
    [side * 0.009, -0.068, 0.013],
    new THREE.Vector3(-side * 0.1, -0.92, 0.35),
    0.072,
    0.0083,
    0.52
  );
  // Pinky
  addFinger(
    [side * 0.02, -0.064, 0.006],
    new THREE.Vector3(-side * 0.06, -0.9, 0.38),
    0.056,
    0.0072,
    0.58
  );

  return {
    handGeo: mergeGeometries(fingerMeshes),
    nailsGeo: mergeGeometries(nailMeshes),
  };
}

function buildRimlessGlassesGroup(): {
  group: THREE.Group;
  disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[] };
} {
  const group = new THREE.Group();
  group.name = "RimlessGlasses";

  // Coordinates relative to Head bone (Head is at (0, 0.57, 0.015))
  const eyeY = 0.678 - 0.57;
  const eyeZ = 0.114 - 0.015;
  const lensOffsetX = 0.0335;

  const lensShape = new THREE.Shape();
  const lw = 0.0215;
  const lh = 0.0122;
  const r = 0.0045;
  lensShape.moveTo(-lw + r, -lh);
  lensShape.lineTo(lw - r, -lh);
  lensShape.quadraticCurveTo(lw, -lh, lw, -lh + r);
  lensShape.lineTo(lw, lh - r);
  lensShape.quadraticCurveTo(lw, lh, lw - r, lh);
  lensShape.lineTo(-lw + r, lh);
  lensShape.quadraticCurveTo(-lw, lh, -lw, lh - r);
  lensShape.lineTo(-lw, -lh + r);
  lensShape.quadraticCurveTo(-lw, -lh, -lw + r, -lh);

  const lensGeo = new THREE.ExtrudeGeometry(lensShape, {
    depth: 0.0014,
    bevelEnabled: true,
    bevelSegments: 3,
    steps: 1,
    bevelSize: 0.0005,
    bevelThickness: 0.0005,
  });
  lensGeo.center();

  const lensMat = new THREE.MeshStandardMaterial({
    name: "GlassesLensMat",
    color: new THREE.Color("#EBF4FA"),
    transparent: true,
    opacity: 0.22,
    roughness: 0.06,
    metalness: 0.12,
    depthWrite: false,
  });

  const frameMat = new THREE.MeshStandardMaterial({
    name: "TitaniumFrameMat",
    color: new THREE.Color("#C7CBD2"),
    metalness: 0.88,
    roughness: 0.24,
  });

  const leftLens = new THREE.Mesh(lensGeo, lensMat);
  leftLens.name = "LeftLens";
  leftLens.position.set(lensOffsetX, eyeY, eyeZ);
  leftLens.rotation.y = 0.08;
  group.add(leftLens);

  const rightLens = new THREE.Mesh(lensGeo, lensMat);
  rightLens.name = "RightLens";
  rightLens.position.set(-lensOffsetX, eyeY, eyeZ);
  rightLens.rotation.y = -0.08;
  group.add(rightLens);

  // Titanium nose bridge
  const bridgeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.0115, eyeY + 0.003, eyeZ),
    new THREE.Vector3(-0.005, eyeY + 0.0052, eyeZ + 0.002),
    new THREE.Vector3(0.005, eyeY + 0.0052, eyeZ + 0.002),
    new THREE.Vector3(0.0115, eyeY + 0.003, eyeZ),
  ]);
  const bridgeGeo = new THREE.TubeGeometry(bridgeCurve, 16, 0.00095, 8, false);
  const bridgeMesh = new THREE.Mesh(bridgeGeo, frameMat);
  bridgeMesh.name = "GlassesBridge";
  group.add(bridgeMesh);

  // Subtle top brow bar pins & curved temple arms over ears
  const geometries: THREE.BufferGeometry[] = [lensGeo, bridgeGeo];
  const materials: THREE.Material[] = [lensMat, frameMat];

  for (const side of [1, -1] as const) {
    // Nose pad stem + pad
    const padCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.0115, eyeY + 0.002, eyeZ - 0.001),
      new THREE.Vector3(side * 0.0085, eyeY - 0.004, eyeZ - 0.008),
    ]);
    const padStemGeo = new THREE.TubeGeometry(padCurve, 8, 0.00055, 6, false);
    const padStem = new THREE.Mesh(padStemGeo, frameMat);
    group.add(padStem);
    geometries.push(padStemGeo);

    const padGeo = new THREE.SphereGeometry(0.0022, 10, 8);
    padGeo.scale(0.6, 1.4, 0.8);
    const pad = new THREE.Mesh(padGeo, lensMat);
    pad.position.set(side * 0.0085, eyeY - 0.005, eyeZ - 0.009);
    group.add(pad);
    geometries.push(padGeo);

    // Temple hinge & curved arm resting cleanly over ear helix
    const templeCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.055, eyeY + 0.002, eyeZ - 0.002),
      new THREE.Vector3(side * 0.068, eyeY + 0.003, eyeZ - 0.032),
      new THREE.Vector3(side * 0.075, eyeY + 0.002, -0.002),
      new THREE.Vector3(side * 0.074, eyeY - 0.016, -0.032),
    ]);
    const templeGeo = new THREE.TubeGeometry(templeCurve, 22, 0.001, 8, false);
    const temple = new THREE.Mesh(templeGeo, frameMat);
    temple.name = side === 1 ? "LeftTempleArm" : "RightTempleArm";
    group.add(temple);
    geometries.push(templeGeo);
  }

  return { group, disposables: { geometries, materials } };
}

function buildOralCavity(
  headBone: THREE.Bone,
  jawBone: THREE.Bone
): {
  disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[] };
} {
  // Coordinates relative to Head (0, 0.57, 0.015) and Jaw (0, 0.612, 0.039)
  const cavityMat = new THREE.MeshStandardMaterial({
    name: "OralCavityMat",
    color: new THREE.Color("#3D161A"),
    roughness: 0.82,
    metalness: 0.0,
  });
  const teethMat = new THREE.MeshStandardMaterial({
    name: "TeethMat",
    color: new THREE.Color("#F4EFE6"),
    roughness: 0.28,
    metalness: 0.0,
  });
  const tongueMat = new THREE.MeshStandardMaterial({
    name: "TongueMat",
    color: new THREE.Color("#B8585B"),
    roughness: 0.45,
    metalness: 0.0,
  });

  // Dark inner mouth backing inside head
  const cavityGeo = new THREE.SphereGeometry(0.022, 16, 12);
  cavityGeo.scale(1.1, 0.72, 0.8);
  const cavityMesh = new THREE.Mesh(cavityGeo, cavityMat);
  cavityMesh.name = "OralCavity";
  cavityMesh.position.set(0, 0.614 - 0.57, 0.088 - 0.015);
  headBone.add(cavityMesh);

  // Sculpted upper teeth arch
  const buildToothArch = (isUpper: boolean) => {
    const pieces: THREE.BufferGeometry[] = [];
    for (let i = -3; i <= 3; i++) {
      const ang = i * 0.22;
      const tooth = new THREE.CapsuleGeometry(0.0024, 0.0028, 6, 10);
      tooth.scale(1.0, 1.0, 0.7);
      tooth.translate(
        Math.sin(ang) * 0.016,
        isUpper ? 0.0475 : 0.001,
        Math.cos(ang) * 0.012 + (isUpper ? 0.072 : 0.048)
      );
      pieces.push(tooth);
    }
    return mergeGeometries(pieces);
  };

  const upperTeethGeo = buildToothArch(true);
  const upperTeeth = new THREE.Mesh(upperTeethGeo, teethMat);
  upperTeeth.name = "UpperTeeth";
  headBone.add(upperTeeth);

  const lowerTeethGeo = buildToothArch(false);
  const lowerTeeth = new THREE.Mesh(lowerTeethGeo, teethMat);
  lowerTeeth.name = "LowerTeeth";
  jawBone.add(lowerTeeth);

  const tongueGeo = new THREE.SphereGeometry(0.012, 16, 12);
  tongueGeo.scale(1.1, 0.42, 1.25);
  const tongue = new THREE.Mesh(tongueGeo, tongueMat);
  tongue.name = "Tongue";
  tongue.position.set(0, -0.003, 0.048);
  jawBone.add(tongue);

  return {
    disposables: {
      geometries: [cavityGeo, upperTeethGeo, lowerTeethGeo, tongueGeo],
      materials: [cavityMat, teethMat, tongueMat],
    },
  };
}

function buildIdleBreathingClip(bones: Record<string, THREE.Bone>): THREE.AnimationClip {
  const times = [0, 1.0, 2.0, 3.0, 4.0];

  const makeQuatTrack = (
    nodeName: string,
    eulerKeys: Array<[number, number, number]>
  ) => {
    const values: number[] = [];
    const baseQ = bones[nodeName].quaternion.clone();
    const dq = new THREE.Quaternion();
    const e = new THREE.Euler();
    for (const [rx, ry, rz] of eulerKeys) {
      e.set(rx, ry, rz);
      dq.setFromEuler(e);
      const out = baseQ.clone().multiply(dq);
      values.push(out.x, out.y, out.z, out.w);
    }
    return new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, times, values);
  };

  const chestTrack = makeQuatTrack("Chest", [
    [0.0, 0, 0],
    [-0.014, 0.003, 0],
    [-0.024, 0, 0],
    [-0.012, -0.003, 0],
    [0.0, 0, 0],
  ]);

  const headTrack = makeQuatTrack("Head", [
    [0.0, 0, 0],
    [0.01, 0.012, 0.005],
    [0.016, 0, 0],
    [0.008, -0.012, -0.005],
    [0.0, 0, 0],
  ]);

  const leftArmTrack = makeQuatTrack("LeftUpperArm", [
    [0, 0, 0],
    [0, 0, 0.014],
    [0, 0, 0.022],
    [0, 0, 0.012],
    [0, 0, 0],
  ]);

  const rightArmTrack = makeQuatTrack("RightUpperArm", [
    [0, 0, 0],
    [0, 0, -0.014],
    [0, 0, -0.022],
    [0, 0, -0.012],
    [0, 0, 0],
  ]);

  return new THREE.AnimationClip("IdleBreathing", 4.0, [
    chestTrack,
    headTrack,
    leftArmTrack,
    rightArmTrack,
  ]);
}

/**
 * Builds the full high-resolution, rigged, morph-targeted half-body fictional Indian elder assistant.
 */
export function buildElderAssistantModel(): ElderAssistantRig {
  const root = new THREE.Group();
  root.name = "ElderAssistantRoot";

  const { rootBone, bones, boneList, boneIndexMap } = createSkeletonRig();
  root.add(rootBone);

  const skeleton = new THREE.Skeleton(boneList);

  const idx = (name: string): number => boneIndexMap.get(name) ?? 0;

  // Procedural PBR textures
  const skinTex = createSkinTextures();
  const saffronTex = createSaffronSilkTextures();
  const kurtaTex = createCreamKurtaTextures();
  const hairTex = createHairStrandTextures();
  const irisTex = createIrisTexture();

  // Calibrated PBR Materials
  const skinMat = new THREE.MeshStandardMaterial({
    name: "SkinPBR",
    map: skinTex.map,
    normalMap: skinTex.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: skinTex.roughnessMap,
    roughness: 0.76,
    metalness: 0.0,
    vertexColors: true,
  });

  const handSkinMat = new THREE.MeshStandardMaterial({
    name: "HandSkinPBR",
    map: skinTex.map,
    normalMap: skinTex.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: skinTex.roughnessMap,
    roughness: 0.74,
    metalness: 0.0,
  });

  const nailMat = new THREE.MeshStandardMaterial({
    name: "FingernailMat",
    color: new THREE.Color("#E8C4AE"),
    roughness: 0.34,
    metalness: 0.02,
  });

  const saffronMat = new THREE.MeshStandardMaterial({
    name: "SaffronNehruSilkPBR",
    map: saffronTex.map,
    normalMap: saffronTex.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: saffronTex.roughnessMap,
    roughness: 0.85,
    metalness: 0.02,
  });

  const kurtaMat = new THREE.MeshStandardMaterial({
    name: "CreamKurtaCottonPBR",
    map: kurtaTex.map,
    normalMap: kurtaTex.normalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughnessMap: kurtaTex.roughnessMap,
    roughness: 0.88,
    metalness: 0.0,
  });

  const hairMat = new THREE.MeshStandardMaterial({
    name: "WhiteHairPBR",
    map: hairTex.map,
    normalMap: hairTex.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: hairTex.roughnessMap,
    roughness: 0.72,
    metalness: 0.04,
  });

  const buttonMat = new THREE.MeshStandardMaterial({
    name: "JacketButtonMat",
    color: new THREE.Color("#693514"),
    roughness: 0.32,
    metalness: 0.18,
  });

  const eyeballMat = new THREE.MeshStandardMaterial({
    name: "EyeballIrisMat",
    map: irisTex,
    roughness: 0.12,
    metalness: 0.02,
  });

  // 1. Face & Neck + Ears SkinnedMesh with 13 Morph Targets
  const headGeo = buildHeadAndEarsGeometry();
  assignSkinAttributes(headGeo, (_x, y) => {
    const t = smoothstep(0.47, 0.6, y);
    const neckT = smoothstep(0.46, 0.54, y) * (1 - smoothstep(0.55, 0.62, y));
    return {
      indices: [idx("Head"), idx("Neck"), idx("Chest"), 0],
      weights: [t, neckT, Math.max(0.02, 1 - t - neckT), 0],
    };
  });
  attachMorphTargets(headGeo);
  const faceMesh = new THREE.SkinnedMesh(headGeo, skinMat);
  faceMesh.name = "FaceMesh";
  faceMesh.castShadow = true;
  faceMesh.receiveShadow = true;
  faceMesh.bind(skeleton);
  registerMorphDictionary(faceMesh);
  root.add(faceMesh);

  // 2. White Hair, Beard, Mustache & Eyebrows
  const hairGeo = buildHairGeometry();
  assignSkinAttributes(hairGeo, () => ({
    indices: [idx("Head"), 0, 0, 0],
    weights: [1, 0, 0, 0],
  }));
  const hairMesh = new THREE.SkinnedMesh(hairGeo, hairMat);
  hairMesh.name = "HairMesh";
  hairMesh.castShadow = true;
  hairMesh.receiveShadow = true;
  hairMesh.bind(skeleton);
  root.add(hairMesh);

  const beardGeo = buildBeardGeometry();
  assignSkinAttributes(beardGeo, (_x, y, z) => {
    const jawW = smoothstep(0.64, 0.56, y) * smoothstep(0.02, 0.08, z) * 0.4;
    return {
      indices: [idx("Head"), idx("Jaw"), 0, 0],
      weights: [1 - jawW, jawW, 0, 0],
    };
  });
  attachMorphTargets(beardGeo);
  const beardMesh = new THREE.SkinnedMesh(beardGeo, hairMat);
  beardMesh.name = "BeardMesh";
  beardMesh.castShadow = true;
  beardMesh.receiveShadow = true;
  beardMesh.bind(skeleton);
  registerMorphDictionary(beardMesh);
  root.add(beardMesh);

  const mustacheGeo = buildMustacheGeometry();
  assignSkinAttributes(mustacheGeo, () => ({
    indices: [idx("Head"), 0, 0, 0],
    weights: [1, 0, 0, 0],
  }));
  attachMorphTargets(mustacheGeo);
  const mustacheMesh = new THREE.SkinnedMesh(mustacheGeo, hairMat);
  mustacheMesh.name = "MustacheMesh";
  mustacheMesh.castShadow = true;
  mustacheMesh.bind(skeleton);
  registerMorphDictionary(mustacheMesh);
  root.add(mustacheMesh);

  const browsGeo = buildEyebrowsGeometry();
  assignSkinAttributes(browsGeo, () => ({
    indices: [idx("Head"), 0, 0, 0],
    weights: [1, 0, 0, 0],
  }));
  attachMorphTargets(browsGeo);
  const browsMesh = new THREE.SkinnedMesh(browsGeo, hairMat);
  browsMesh.name = "EyebrowsMesh";
  browsMesh.castShadow = true;
  browsMesh.bind(skeleton);
  registerMorphDictionary(browsMesh);
  root.add(browsMesh);

  // 3. Cream Kurta (Torso + Sleeves)
  const kurtaGeo = buildKurtaGeometry();
  const weightTorsoOrArm = (x: number, y: number): BoneWeightsSpec => {
    const absX = Math.abs(x);
    if (absX > 0.145 && y < 0.48) {
      const side = x >= 0 ? "Left" : "Right";
      const shoulderW = smoothstep(0.35, 0.45, y);
      const upperW =
        smoothstep(0.46, 0.36, y) * (1 - smoothstep(0.24, 0.18, y));
      const foreW =
        smoothstep(0.25, 0.17, y) * (1 - smoothstep(0.08, 0.03, y));
      const handW = smoothstep(0.08, 0.03, y);
      return {
        indices: [
          idx(`${side}Shoulder`),
          idx(`${side}UpperArm`),
          idx(`${side}ForeArm`),
          idx(`${side}Hand`),
        ],
        weights: [
          Math.max(0.02, shoulderW),
          upperW,
          foreW,
          handW,
        ],
      };
    }
    const hipW = 1 - smoothstep(0.03, 0.16, y);
    const chestW = smoothstep(0.16, 0.35, y) * (1 - smoothstep(0.44, 0.51, y));
    const neckW = smoothstep(0.46, 0.53, y);
    const spineW = Math.max(0.02, 1 - hipW - chestW - neckW);
    return {
      indices: [idx("Hips"), idx("Spine"), idx("Chest"), idx("Neck")],
      weights: [hipW, spineW, chestW, neckW],
    };
  };
  assignSkinAttributes(kurtaGeo, weightTorsoOrArm);
  const kurtaMesh = new THREE.SkinnedMesh(kurtaGeo, kurtaMat);
  kurtaMesh.name = "KurtaMesh";
  kurtaMesh.castShadow = true;
  kurtaMesh.receiveShadow = true;
  kurtaMesh.bind(skeleton);
  root.add(kurtaMesh);

  // 4. Saffron-Orange Nehru Jacket + Buttons + Pocket Square
  const jacketGeo = buildNehruJacketGeometry();
  assignSkinAttributes(jacketGeo, (x, y) => {
    const hipW = 1 - smoothstep(0.03, 0.16, y);
    const chestW = smoothstep(0.16, 0.35, y) * (1 - smoothstep(0.46, 0.52, y));
    const neckW = smoothstep(0.48, 0.53, y);
    const shW = smoothstep(0.12, 0.19, Math.abs(x)) * smoothstep(0.35, 0.45, y) * 0.45;
    const shBone = x >= 0 ? idx("LeftShoulder") : idx("RightShoulder");
    const spineW = Math.max(0.02, 1 - hipW - chestW - neckW - shW);
    return {
      indices: [idx("Hips"), idx("Spine"), idx("Chest"), shW > 0 ? shBone : idx("Neck")],
      weights: [hipW, spineW, chestW, shW > 0 ? shW : neckW],
    };
  });
  const jacketMesh = new THREE.SkinnedMesh(jacketGeo, saffronMat);
  jacketMesh.name = "NehruJacketMesh";
  jacketMesh.castShadow = true;
  jacketMesh.receiveShadow = true;
  jacketMesh.bind(skeleton);
  root.add(jacketMesh);

  const buttonsGeo = buildJacketButtonsGeometry();
  assignSkinAttributes(buttonsGeo, (_x, y) => ({
    indices: [idx("Chest"), idx("Spine"), idx("Hips"), 0],
    weights: [
      smoothstep(0.18, 0.34, y),
      smoothstep(0.06, 0.2, y) * (1 - smoothstep(0.28, 0.38, y)),
      1 - smoothstep(0.06, 0.18, y),
      0,
    ],
  }));
  const buttonsMesh = new THREE.SkinnedMesh(buttonsGeo, buttonMat);
  buttonsMesh.name = "JacketButtonsMesh";
  buttonsMesh.castShadow = true;
  buttonsMesh.bind(skeleton);
  root.add(buttonsMesh);

  const pocketSqGeo = buildPocketSquareGeometry();
  assignSkinAttributes(pocketSqGeo, () => ({
    indices: [idx("Chest"), 0, 0, 0],
    weights: [1, 0, 0, 0],
  }));
  const pocketSqMesh = new THREE.SkinnedMesh(pocketSqGeo, kurtaMat);
  pocketSqMesh.name = "PocketSquareMesh";
  pocketSqMesh.castShadow = true;
  pocketSqMesh.bind(skeleton);
  root.add(pocketSqMesh);

  // 5. Detailed Articulated Hands & Fingernails
  const leftHandParts = buildDetailedHandParts(1);
  const rightHandParts = buildDetailedHandParts(-1);

  const weightHand = (side: 1 | -1) => (x: number, y: number): BoneWeightsSpec => {
    const thumbSide = (x - side * 0.207) * -side > 0.012 && y > -0.055;
    const fingerT = smoothstep(-0.025, -0.08, y);
    if (thumbSide) {
      return {
        indices: [idx(`${side === 1 ? "Left" : "Right"}Hand`), idx(`${side === 1 ? "Left" : "Right"}Thumb`), 0, 0],
        weights: [0.3, 0.7, 0, 0],
      };
    }
    return {
      indices: [idx(`${side === 1 ? "Left" : "Right"}Hand`), idx(`${side === 1 ? "Left" : "Right"}Fingers`), 0, 0],
      weights: [1 - fingerT * 0.78, fingerT * 0.78, 0, 0],
    };
  };

  assignSkinAttributes(leftHandParts.handGeo, weightHand(1));
  const leftHandMesh = new THREE.SkinnedMesh(leftHandParts.handGeo, handSkinMat);
  leftHandMesh.name = "LeftHandMesh";
  leftHandMesh.castShadow = true;
  leftHandMesh.receiveShadow = true;
  leftHandMesh.bind(skeleton);
  root.add(leftHandMesh);

  assignSkinAttributes(leftHandParts.nailsGeo, weightHand(1));
  const leftNailsMesh = new THREE.SkinnedMesh(leftHandParts.nailsGeo, nailMat);
  leftNailsMesh.name = "LeftFingernailsMesh";
  leftNailsMesh.bind(skeleton);
  root.add(leftNailsMesh);

  assignSkinAttributes(rightHandParts.handGeo, weightHand(-1));
  const rightHandMesh = new THREE.SkinnedMesh(rightHandParts.handGeo, handSkinMat);
  rightHandMesh.name = "RightHandMesh";
  rightHandMesh.castShadow = true;
  rightHandMesh.receiveShadow = true;
  rightHandMesh.bind(skeleton);
  root.add(rightHandMesh);

  assignSkinAttributes(rightHandParts.nailsGeo, weightHand(-1));
  const rightNailsMesh = new THREE.SkinnedMesh(rightHandParts.nailsGeo, nailMat);
  rightNailsMesh.name = "RightFingernailsMesh";
  rightNailsMesh.bind(skeleton);
  root.add(rightNailsMesh);

  // 6. Rotatable Eyeballs parented to LeftEye & RightEye bones
  const eyeGeo = buildEyeballGeometry(0.0142);
  const leftEyeball = new THREE.Mesh(eyeGeo, eyeballMat);
  leftEyeball.name = "LeftEyeball";
  bones.LeftEye.add(leftEyeball);

  const rightEyeball = new THREE.Mesh(eyeGeo, eyeballMat);
  rightEyeball.name = "RightEyeball";
  bones.RightEye.add(rightEyeball);

  // 7. Oral Cavity, Teeth & Tongue
  const oralDisposables = buildOralCavity(bones.Head, bones.Jaw);

  // 8. Rimless Glasses parented to Head
  const glasses = buildRimlessGlassesGroup();
  bones.Head.add(glasses.group);

  // 9. Idle Breathing AnimationClip
  const animations = [buildIdleBreathingClip(bones)];

  const morphMeshes: THREE.Mesh[] = [faceMesh, beardMesh, mustacheMesh, browsMesh];

  const dispose = () => {
    [
      headGeo,
      hairGeo,
      beardGeo,
      mustacheGeo,
      browsGeo,
      kurtaGeo,
      jacketGeo,
      buttonsGeo,
      pocketSqGeo,
      leftHandParts.handGeo,
      leftHandParts.nailsGeo,
      rightHandParts.handGeo,
      rightHandParts.nailsGeo,
      eyeGeo,
      ...oralDisposables.disposables.geometries,
      ...glasses.disposables.geometries,
    ].forEach((g) => g.dispose());

    [
      skinMat,
      handSkinMat,
      nailMat,
      saffronMat,
      kurtaMat,
      hairMat,
      buttonMat,
      eyeballMat,
      ...oralDisposables.disposables.materials,
      ...glasses.disposables.materials,
    ].forEach((m) => m.dispose());

    [
      skinTex.map,
      skinTex.normalMap,
      skinTex.roughnessMap,
      saffronTex.map,
      saffronTex.normalMap,
      saffronTex.roughnessMap,
      kurtaTex.map,
      kurtaTex.normalMap,
      kurtaTex.roughnessMap,
      hairTex.map,
      hairTex.normalMap,
      hairTex.roughnessMap,
      irisTex,
    ].forEach((t) => t.dispose());
  };

  return {
    root,
    skeleton,
    bones,
    morphMeshes,
    animations,
    dispose,
  };
}
