export interface PreparedAttachment {
  name: string;
  mimeType: string;
  data: string; // clean base64 (no data:... prefix)
  previewUrl: string;
  isImage: boolean;
  sizeBytes: number;
  sizeLabel: string;
}

export const MAX_ATTACHMENT_BYTES = 18 * 1024 * 1024; // ~24 MB JSON base64 < 25 MB limit
const MAX_IMAGE_DIMENSION = 1920;
const TARGET_MAX_IMAGE_BASE64_CHARS = 2_400_000; // ~1.8 MB decoded

const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'bmp',
  'svg',
  'heic',
  'heif',
  'avif',
  'ico',
  'tif',
  'tiff',
]);

const EXT_MIME_HINTS: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  docm: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xlsm: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  pptm: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
  rtf: 'application/rtf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  json: 'application/json',
  xml: 'application/xml',
  html: 'text/html',
  htm: 'text/html',
  log: 'text/plain',
  yaml: 'text/yaml',
  yml: 'text/yaml',
};

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getFileExtension(name: string): string {
  const clean = (name || '').trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  return idx !== -1 ? clean.slice(idx + 1) : '';
}

function inferMimeType(file: File): string {
  const rawType = (file.type || '').trim().toLowerCase();
  if (rawType && rawType !== 'application/octet-stream') {
    return rawType;
  }
  const ext = getFileExtension(file.name);
  return EXT_MIME_HINTS[ext] || rawType || 'application/octet-stream';
}

function isImageFile(file: File, mimeType: string): boolean {
  if (mimeType.startsWith('image/')) return true;
  const ext = getFileExtension(file.name);
  return IMAGE_EXTENSIONS.has(ext);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read file contents.'));
      }
    };
    reader.onerror = () => reject(new Error(`Failed to read "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image for optimization.'));
    img.src = src;
  });
}

async function normalizeImageForVision(
  rawDataUrl: string,
  mimeType: string
): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  const commaIdx = rawDataUrl.indexOf(',');
  const rawBase64 = commaIdx !== -1 ? rawDataUrl.slice(commaIdx + 1) : rawDataUrl;

  const isGeminiStandardFormat =
    mimeType === 'image/png' || mimeType === 'image/jpeg' || mimeType === 'image/webp';

  try {
    const img = await loadImageElement(rawDataUrl);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    const needsResize = width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION;
    const needsShrink = rawBase64.length > TARGET_MAX_IMAGE_BASE64_CHARS;
    const needsConvert = !isGeminiStandardFormat;

    if (!needsResize && !needsShrink && !needsConvert) {
      return { dataUrl: rawDataUrl, base64: rawBase64, mimeType };
    }

    if (width <= 0 || height <= 0) {
      return { dataUrl: rawDataUrl, base64: rawBase64, mimeType };
    }

    const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { dataUrl: rawDataUrl, base64: rawBase64, mimeType };
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    // Prefer lossless PNG for screenshots if reasonably compact; otherwise crisp JPEG
    const pngUrl = canvas.toDataURL('image/png');
    const pngBase64 = pngUrl.split(',')[1] || '';
    if (pngBase64.length <= 1_400_000 && (mimeType === 'image/png' || mimeType === 'image/svg+xml')) {
      return { dataUrl: pngUrl, base64: pngBase64, mimeType: 'image/png' };
    }

    const jpgUrl = canvas.toDataURL('image/jpeg', 0.88);
    const jpgBase64 = jpgUrl.split(',')[1] || '';
    if (jpgBase64) {
      return { dataUrl: jpgUrl, base64: jpgBase64, mimeType: 'image/jpeg' };
    }
  } catch {
    // Fallback to raw data URL if browser cannot decode (e.g., HEIC in Firefox)
  }

  return { dataUrl: rawDataUrl, base64: rawBase64, mimeType };
}

export async function prepareUploadedFile(file: File): Promise<PreparedAttachment> {
  if (!file) {
    throw new Error('No file was provided.');
  }
  if (file.size === 0) {
    throw new Error(`"${file.name}" is empty (0 bytes).`);
  }
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(
      `"${file.name}" is ${formatFileSize(file.size)}, which exceeds the 18 MB upload limit.`
    );
  }

  const inferredMime = inferMimeType(file);
  const isImage = isImageFile(file, inferredMime);
  const rawDataUrl = await readFileAsDataUrl(file);

  if (isImage) {
    const normalized = await normalizeImageForVision(rawDataUrl, inferredMime);
    return {
      name: file.name || `screenshot-${Date.now()}.png`,
      mimeType: normalized.mimeType,
      data: normalized.base64,
      previewUrl: normalized.dataUrl,
      isImage: true,
      sizeBytes: file.size,
      sizeLabel: formatFileSize(file.size),
    };
  }

  const commaIdx = rawDataUrl.indexOf(',');
  const base64Clean = commaIdx !== -1 ? rawDataUrl.slice(commaIdx + 1) : '';
  if (!base64Clean) {
    throw new Error(`Could not encode "${file.name}".`);
  }

  return {
    name: file.name || 'document',
    mimeType: inferredMime,
    data: base64Clean,
    previewUrl: rawDataUrl,
    isImage: false,
    sizeBytes: file.size,
    sizeLabel: formatFileSize(file.size),
  };
}

export function extractFilesFromClipboard(clipboardData: DataTransfer | null | undefined): File[] {
  if (!clipboardData) return [];
  const files: File[] = [];
  if (clipboardData.files && clipboardData.files.length > 0) {
    for (let i = 0; i < clipboardData.files.length; i++) {
      files.push(clipboardData.files[i]);
    }
    return files;
  }
  if (clipboardData.items) {
    for (let i = 0; i < clipboardData.items.length; i++) {
      const item = clipboardData.items[i];
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
  }
  return files;
}
