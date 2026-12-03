import * as THREE from "three";

export interface RawTextureSpec {
  width: number;
  height: number;
  data: Uint8Array;
  srgb: boolean;
  repeat?: [number, number];
}

function hash2(x: number, y: number, seed = 1337): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, y: number, seed = 1337): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number, octaves = 4, seed = 1337): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * smoothNoise(x * freq, y * freq, seed + i * 71);
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function heightToNormalMap(
  heights: Float32Array,
  width: number,
  height: number,
  strength: number
): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const ym = (y - 1 + height) % height;
    const yp = (y + 1) % height;
    for (let x = 0; x < width; x++) {
      const xm = (x - 1 + width) % width;
      const xp = (x + 1) % width;

      const hL = heights[y * width + xm];
      const hR = heights[y * width + xp];
      const hD = heights[ym * width + x];
      const hU = heights[yp * width + x];

      const dx = (hL - hR) * strength;
      const dy = (hD - hU) * strength;
      const dz = 1.0;
      const len = Math.hypot(dx, dy, dz) || 1;

      const p = (y * width + x) * 4;
      out[p] = clampByte(((dx / len) * 0.5 + 0.5) * 255);
      out[p + 1] = clampByte(((dy / len) * 0.5 + 0.5) * 255);
      out[p + 2] = clampByte(((dz / len) * 0.5 + 0.5) * 255);
      out[p + 3] = 255;
    }
  }
  return out;
}

export function buildDataTexture(spec: RawTextureSpec): THREE.DataTexture {
  const tex = new THREE.DataTexture(
    spec.data,
    spec.width,
    spec.height,
    THREE.RGBAFormat
  );
  tex.colorSpace = spec.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  if (spec.repeat) {
    tex.repeat.set(spec.repeat[0], spec.repeat[1]);
  }
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export function createSkinTextures(): {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
} {
  const w = 256;
  const h = 256;
  const albedo = new Uint8Array(w * h * 4);
  const rough = new Uint8Array(w * h * 4);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const ny = y / h;
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const idx = y * w + x;
      const p = idx * 4;

      const baseNoise = fbm(nx * 14, ny * 14, 4, 101);
      const pores = fbm(nx * 64, ny * 64, 3, 409);
      const micro = hash2(x, y, 887) * 0.14;

      // Subtle warm subsurface skin variation (warm ochre/peach/terracotta tones)
      const warmth = (baseNoise - 0.5) * 18 + (pores - 0.5) * 8;
      // Subtle facial zone warmth: cheeks/nose band around ny=0.45..0.68
      const cheekWarmth = Math.exp(-Math.pow((ny - 0.54) * 5.2, 2)) * 10;

      albedo[p] = clampByte(198 + warmth + cheekWarmth);
      albedo[p + 1] = clampByte(142 + warmth * 0.78 + cheekWarmth * 0.25);
      albedo[p + 2] = clampByte(107 + warmth * 0.55 - cheekWarmth * 0.1);
      albedo[p + 3] = 255;

      // Height field for realistic pores + subtle skin grain
      const poreDip = pores < 0.36 ? (0.36 - pores) * 1.4 : 0;
      heights[idx] = baseNoise * 0.25 - poreDip + micro * 0.08;

      // Calibrated skin roughness (0.44..0.64)
      const rVal = clampByte((0.52 + (pores - 0.5) * 0.12 + (baseNoise - 0.5) * 0.08) * 255);
      rough[p] = rVal;
      rough[p + 1] = rVal;
      rough[p + 2] = rVal;
      rough[p + 3] = 255;
    }
  }

  return {
    map: buildDataTexture({ width: w, height: h, data: albedo, srgb: true }),
    normalMap: buildDataTexture({
      width: w,
      height: h,
      data: heightToNormalMap(heights, w, h, 2.2),
      srgb: false,
    }),
    roughnessMap: buildDataTexture({ width: w, height: h, data: rough, srgb: false }),
  };
}

export function createSaffronSilkTextures(): {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
} {
  const w = 256;
  const h = 256;
  const albedo = new Uint8Array(w * h * 4);
  const rough = new Uint8Array(w * h * 4);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const ny = y / h;
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const idx = y * w + x;
      const p = idx * 4;

      // Raw khadi-silk weave: alternating warp/weft plus organic slubs
      const warp = Math.sin(nx * Math.PI * 128);
      const weft = Math.sin(ny * Math.PI * 128);
      const weave = (warp * 0.5 + weft * 0.5) * 0.5 + 0.5;
      const slubX = fbm(nx * 6, ny * 38, 3, 211);
      const slubY = fbm(nx * 38, ny * 6, 3, 523);
      const slub = (slubX + slubY) * 0.5;

      // Rich saffron-orange raw silk palette (#DF6E1B with warm thread highlights)
      const threadShade = (weave - 0.5) * 16 + (slub - 0.5) * 22;
      albedo[p] = clampByte(226 + threadShade * 0.9);
      albedo[p + 1] = clampByte(110 + threadShade * 0.65);
      albedo[p + 2] = clampByte(28 + threadShade * 0.3);
      albedo[p + 3] = 255;

      heights[idx] = weave * 0.55 + slub * 0.45;

      // Woven fabric roughness (0.58..0.82)
      const rVal = clampByte((0.72 - weave * 0.1 + (slub - 0.5) * 0.12) * 255);
      rough[p] = rVal;
      rough[p + 1] = rVal;
      rough[p + 2] = rVal;
      rough[p + 3] = 255;
    }
  }

  return {
    map: buildDataTexture({ width: w, height: h, data: albedo, srgb: true, repeat: [3, 3] }),
    normalMap: buildDataTexture({
      width: w,
      height: h,
      data: heightToNormalMap(heights, w, h, 2.8),
      srgb: false,
      repeat: [3, 3],
    }),
    roughnessMap: buildDataTexture({ width: w, height: h, data: rough, srgb: false, repeat: [3, 3] }),
  };
}

export function createCreamKurtaTextures(): {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
} {
  const w = 256;
  const h = 256;
  const albedo = new Uint8Array(w * h * 4);
  const rough = new Uint8Array(w * h * 4);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const ny = y / h;
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const idx = y * w + x;
      const p = idx * 4;

      const weave = (Math.sin(nx * Math.PI * 160) * Math.sin(ny * Math.PI * 160)) * 0.5 + 0.5;
      const foldNoise = fbm(nx * 8, ny * 8, 3, 733);
      const tone = (weave - 0.5) * 7 + (foldNoise - 0.5) * 9;

      // Crisp cream cotton-linen (#F4EDE0)
      albedo[p] = clampByte(244 + tone);
      albedo[p + 1] = clampByte(237 + tone);
      albedo[p + 2] = clampByte(223 + tone * 0.9);
      albedo[p + 3] = 255;

      heights[idx] = weave * 0.4 + foldNoise * 0.25;

      const rVal = clampByte((0.78 + (weave - 0.5) * 0.08) * 255);
      rough[p] = rVal;
      rough[p + 1] = rVal;
      rough[p + 2] = rVal;
      rough[p + 3] = 255;
    }
  }

  return {
    map: buildDataTexture({ width: w, height: h, data: albedo, srgb: true, repeat: [3, 3] }),
    normalMap: buildDataTexture({
      width: w,
      height: h,
      data: heightToNormalMap(heights, w, h, 1.9),
      srgb: false,
      repeat: [3, 3],
    }),
    roughnessMap: buildDataTexture({ width: w, height: h, data: rough, srgb: false, repeat: [3, 3] }),
  };
}

export function createHairStrandTextures(): {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
} {
  const w = 256;
  const h = 256;
  const albedo = new Uint8Array(w * h * 4);
  const rough = new Uint8Array(w * h * 4);
  const heights = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const ny = y / h;
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const idx = y * w + x;
      const p = idx * 4;

      // Fine vertical silver-white hair strands with organic salt-and-pepper depth
      const strand = fbm(nx * 96, ny * 6, 3, 919);
      const fine = Math.sin(nx * Math.PI * 190 + strand * 5) * 0.5 + 0.5;
      const depth = strand * 0.65 + fine * 0.35;

      const base = 205 + depth * 45;
      albedo[p] = clampByte(base);
      albedo[p + 1] = clampByte(base - 2);
      albedo[p + 2] = clampByte(base - 5);
      albedo[p + 3] = 255;

      heights[idx] = depth;

      const rVal = clampByte((0.46 + (1 - depth) * 0.24) * 255);
      rough[p] = rVal;
      rough[p + 1] = rVal;
      rough[p + 2] = rVal;
      rough[p + 3] = 255;
    }
  }

  return {
    map: buildDataTexture({ width: w, height: h, data: albedo, srgb: true, repeat: [2, 2] }),
    normalMap: buildDataTexture({
      width: w,
      height: h,
      data: heightToNormalMap(heights, w, h, 3.5),
      srgb: false,
      repeat: [2, 2],
    }),
    roughnessMap: buildDataTexture({ width: w, height: h, data: rough, srgb: false, repeat: [2, 2] }),
  };
}

export function createIrisTexture(): THREE.DataTexture {
  const w = 256;
  const h = 256;
  const data = new Uint8Array(w * h * 4);

  // Spherical UV mapping for eyeball looking forward (+Z at u=0.5, v=0.5 if rotated)
  for (let y = 0; y < h; y++) {
    const ny = (y / h) * 2 - 1;
    for (let x = 0; x < w; x++) {
      const nx = (x / w) * 2 - 1;
      const p = (y * w + x) * 4;

      // Map centered circle in UV patch [0..1]
      const r = Math.hypot(nx, ny);
      const angle = Math.atan2(ny, nx);

      if (r < 0.13) {
        // Deep pupil
        data[p] = 10;
        data[p + 1] = 8;
        data[p + 2] = 9;
      } else if (r < 0.34) {
        // Warm deep-brown radial iris fibers
        const fiber =
          fbm(Math.cos(angle) * 6 + 10, Math.sin(angle) * 6 + 10, 3, 307) * 0.6 +
          Math.sin(angle * 48) * 0.15;
        const limbal = r > 0.3 ? (r - 0.3) / 0.04 : 0;
        const innerGlow = r < 0.19 ? (0.19 - r) / 0.06 : 0;

        const red = 62 + fiber * 48 + innerGlow * 28 - limbal * 38;
        const green = 36 + fiber * 30 + innerGlow * 18 - limbal * 24;
        const blue = 22 + fiber * 16 - limbal * 14;

        data[p] = clampByte(red);
        data[p + 1] = clampByte(green);
        data[p + 2] = clampByte(blue);
      } else {
        // Warm realistic sclera with subtle outer shading
        const edgeShade = Math.max(0, (r - 0.34) * 22);
        const veinNoise = fbm(nx * 10, ny * 10, 3, 613);
        data[p] = clampByte(242 - edgeShade + (veinNoise - 0.5) * 6);
        data[p + 1] = clampByte(234 - edgeShade - veinNoise * 4);
        data[p + 2] = clampByte(226 - edgeShade - veinNoise * 6);
      }
      data[p + 3] = 255;
    }
  }

  const tex = buildDataTexture({ width: w, height: h, data, srgb: true });
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}
