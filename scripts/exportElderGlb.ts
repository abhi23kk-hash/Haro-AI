import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { buildElderAssistantModel } from "../src/three/buildElderAssistantModel";

// --- Minimal lossless RGBA PNG encoder (Node built-in zlib) ---
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const len = data.length;
  const out = Buffer.allocUnsafe(12 + len);
  out.writeUInt32BE(len, 0);
  out.write(type, 4, 4, "ascii");
  Buffer.from(data.buffer, data.byteOffset, data.byteLength).copy(out, 8);
  const crc = crc32(out.subarray(4, 8 + len));
  out.writeUInt32BE(crc, 8 + len);
  return out;
}

function encodePng(width: number, height: number, rgba: Uint8Array | Uint8ClampedArray): Buffer {
  const stride = width * 4;
  const raw = Buffer.allocUnsafe(height * (1 + stride));
  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + stride);
    raw[rowStart] = 0; // filter type 0 (None)
    const srcStart = y * stride;
    for (let i = 0; i < stride; i++) {
      raw[rowStart + 1 + i] = rgba[srcStart + i];
    }
  }

  const ihdr = Buffer.allocUnsafe(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idat = zlib.deflateSync(raw, { level: 6 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", new Uint8Array(0)),
  ]);
}

// --- Minimal DOM/Canvas/FileReader shims for GLTFExporter in Node ---
class NodeImageData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  constructor(data: Uint8ClampedArray | number, width: number, height?: number) {
    if (typeof data === "number") {
      this.width = data;
      this.height = width;
      this.data = new Uint8ClampedArray(this.width * this.height * 4);
    } else {
      this.width = width;
      this.height = height ?? Math.floor(data.length / (width * 4));
      this.data = data;
    }
  }
}

class NodeCanvas {
  private _width = 1;
  private _height = 1;
  _pixels = new Uint8ClampedArray(4);
  private _ctx: NodeContext2D | null = null;

  get width() {
    return this._width;
  }
  set width(v: number) {
    this._width = Math.max(1, v | 0);
    this._pixels = new Uint8ClampedArray(this._width * this._height * 4);
  }
  get height() {
    return this._height;
  }
  set height(v: number) {
    this._height = Math.max(1, v | 0);
    this._pixels = new Uint8ClampedArray(this._width * this._height * 4);
  }

  getContext(_type: string) {
    if (!this._ctx) this._ctx = new NodeContext2D(this);
    return this._ctx;
  }

  toBlob(cb: (blob: Blob | null) => void, mimeType = "image/png") {
    const png = encodePng(this._width, this._height, this._pixels);
    const bytes = new Uint8Array(png.buffer, png.byteOffset, png.byteLength);
    cb(new Blob([bytes.slice()], { type: mimeType }));
  }
}

class NodeContext2D {
  private canvas: NodeCanvas;
  fillStyle = "#000000";
  private flipY = false;

  constructor(canvas: NodeCanvas) {
    this.canvas = canvas;
  }

  translate(_x: number, _y: number) {
    // Track standard flipY pattern: translate(0, height) + scale(1, -1)
  }

  scale(_sx: number, sy: number) {
    if (sy < 0) this.flipY = !this.flipY;
  }

  fillRect(x: number, y: number, w: number, h: number) {
    let r = 0;
    let g = 0;
    let b = 0;
    let a = 255;
    if (this.fillStyle.startsWith("#") && this.fillStyle.length === 7) {
      r = parseInt(this.fillStyle.slice(1, 3), 16);
      g = parseInt(this.fillStyle.slice(3, 5), 16);
      b = parseInt(this.fillStyle.slice(5, 7), 16);
    }
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    const x0 = Math.max(0, x | 0);
    const y0 = Math.max(0, y | 0);
    const x1 = Math.min(cw, (x + w) | 0);
    const y1 = Math.min(ch, (y + h) | 0);
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const p = (py * cw + px) * 4;
        this.canvas._pixels[p] = r;
        this.canvas._pixels[p + 1] = g;
        this.canvas._pixels[p + 2] = b;
        this.canvas._pixels[p + 3] = a;
      }
    }
  }

  getImageData(sx: number, sy: number, sw: number, sh: number) {
    const out = new Uint8ClampedArray(sw * sh * 4);
    const cw = this.canvas.width;
    for (let y = 0; y < sh; y++) {
      const srcRow = (sy + y) * cw;
      const dstRow = y * sw;
      for (let x = 0; x < sw; x++) {
        const sp = (srcRow + sx + x) * 4;
        const dp = (dstRow + x) * 4;
        out[dp] = this.canvas._pixels[sp];
        out[dp + 1] = this.canvas._pixels[sp + 1];
        out[dp + 2] = this.canvas._pixels[sp + 2];
        out[dp + 3] = this.canvas._pixels[sp + 3];
      }
    }
    return new NodeImageData(out, sw, sh);
  }

  putImageData(imageData: NodeImageData, dx: number, dy: number) {
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    for (let y = 0; y < imageData.height; y++) {
      const targetY = this.flipY ? ch - 1 - (dy + y) : dy + y;
      if (targetY < 0 || targetY >= ch) continue;
      for (let x = 0; x < imageData.width; x++) {
        const targetX = dx + x;
        if (targetX < 0 || targetX >= cw) continue;
        const sp = (y * imageData.width + x) * 4;
        const dp = (targetY * cw + targetX) * 4;
        this.canvas._pixels[dp] = imageData.data[sp];
        this.canvas._pixels[dp + 1] = imageData.data[sp + 1];
        this.canvas._pixels[dp + 2] = imageData.data[sp + 2];
        this.canvas._pixels[dp + 3] = imageData.data[sp + 3];
      }
    }
  }

  drawImage(
    img: { width: number; height: number; data?: Uint8Array; _pixels?: Uint8ClampedArray },
    dx: number,
    dy: number,
    dw?: number,
    dh?: number
  ) {
    const srcPixels = img._pixels ?? img.data;
    if (!srcPixels) return;
    const w = dw ?? img.width;
    const h = dh ?? img.height;
    const cw = this.canvas.width;
    const ch = this.canvas.height;

    for (let y = 0; y < h; y++) {
      const targetY = this.flipY ? ch - 1 - (dy + y) : dy + y;
      if (targetY < 0 || targetY >= ch) continue;
      const sy = Math.min(img.height - 1, Math.floor((y / h) * img.height));
      for (let x = 0; x < w; x++) {
        const targetX = dx + x;
        if (targetX < 0 || targetX >= cw) continue;
        const sx = Math.min(img.width - 1, Math.floor((x / w) * img.width));
        const sp = (sy * img.width + sx) * 4;
        const dp = (targetY * cw + targetX) * 4;
        this.canvas._pixels[dp] = srcPixels[sp];
        this.canvas._pixels[dp + 1] = srcPixels[sp + 1];
        this.canvas._pixels[dp + 2] = srcPixels[sp + 2];
        this.canvas._pixels[dp + 3] = srcPixels[sp + 3];
      }
    }
  }
}

class NodeFileReader {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob) {
    blob.arrayBuffer().then((buf) => {
      this.result = buf;
      this.onloadend?.();
    });
  }
  readAsDataURL(blob: Blob) {
    blob.arrayBuffer().then((buf) => {
      const b64 = Buffer.from(buf).toString("base64");
      this.result = `data:${blob.type || "application/octet-stream"};base64,${b64}`;
      this.onloadend?.();
    });
  }
}

function installNodeBrowserShims() {
  const g = globalThis as Record<string, unknown>;
  g.HTMLCanvasElement = NodeCanvas;
  g.ImageData = NodeImageData;
  g.FileReader = NodeFileReader;
  g.document = {
    createElement: (tag: string) => {
      if (tag === "canvas") return new NodeCanvas();
      throw new Error(`Unsupported createElement("${tag}")`);
    },
  };
}

async function main() {
  installNodeBrowserShims();

  const rig = buildElderAssistantModel();
  const exporter = new GLTFExporter();

  const glbBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    exporter.parse(
      rig.root,
      (result) => {
        if (result instanceof ArrayBuffer) {
          resolve(result);
        } else {
          reject(new Error("Expected binary ArrayBuffer from GLTFExporter"));
        }
      },
      (err) => reject(err),
      {
        binary: true,
        animations: rig.animations,
      }
    );
  });

  const outDir = path.resolve(process.cwd(), "public/assets/models");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "indian_elder_assistant.glb");
  fs.writeFileSync(outPath, Buffer.from(glbBuffer));

  // Verify GLB header + JSON metadata
  const view = new DataView(glbBuffer);
  const magic = view.getUint32(0, true);
  const version = view.getUint32(4, true);
  const totalLen = view.getUint32(8, true);
  const jsonLen = view.getUint32(12, true);
  const jsonText = Buffer.from(glbBuffer, 20, jsonLen).toString("utf8");
  const gltfJson = JSON.parse(jsonText);

  let totalTriangles = 0;
  rig.root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      const g = m.geometry;
      totalTriangles += g.index ? g.index.count / 3 : g.getAttribute("position").count / 3;
    }
  });

  // Verify every embedded PNG bufferView inside the GLB binary chunk
  const binChunkOffset = 20 + jsonLen + 8;
  const binBuf = Buffer.from(glbBuffer, binChunkOffset);
  const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  let validPngs = 0;
  for (const img of gltfJson.images ?? []) {
    const bv = gltfJson.bufferViews[img.bufferView];
    const slice = binBuf.subarray(bv.byteOffset, bv.byteOffset + 8);
    if (slice.equals(pngSig)) validPngs++;
  }

  const morphCounts = (gltfJson.meshes ?? []).map(
    (m: { extras?: { targetNames?: string[] } }) => m.extras?.targetNames?.length ?? 0
  );
  const maxMorphTargets = morphCounts.length ? Math.max(...morphCounts) : 0;
  const skinnedMeshes = (gltfJson.nodes ?? []).filter(
    (n: { skin?: number }) => n.skin !== undefined
  ).length;

  console.log("GLB Export Verified:");
  console.log(`- Output file: ${outPath}`);
  console.log(
    `- Size: ${(glbBuffer.byteLength / 1024).toFixed(1)} KB (header len=${totalLen}, magic=0x${magic.toString(16)}, v${version})`
  );
  console.log(`- Total triangles: ${Math.round(totalTriangles).toLocaleString()}`);
  console.log(
    `- Nodes: ${gltfJson.nodes?.length ?? 0}, Meshes: ${gltfJson.meshes?.length ?? 0} (Skinned: ${skinnedMeshes}), Skins: ${gltfJson.skins?.length ?? 0} (${gltfJson.skins?.[0]?.joints?.length ?? 0} joints)`
  );
  console.log(
    `- Materials: ${gltfJson.materials?.length ?? 0}, Embedded PNG Images: ${validPngs}/${gltfJson.images?.length ?? 0}`
  );
  console.log(`- Morph Targets per facial mesh: ${maxMorphTargets}`);
  console.log(
    `- Animations: ${(gltfJson.animations ?? []).map((a: { name?: string }) => a.name).join(", ") || "none"}`
  );

  rig.dispose();
}

main().catch((err) => {
  console.error("Failed to export GLB:", err);
  process.exit(1);
});
