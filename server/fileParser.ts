import zlib from 'node:zlib';

export interface RawDocumentAttachment {
  name?: string;
  fileName?: string;
  mimeType?: string;
  text?: string;
  data?: string;
  content?: string;
  encoding?: 'base64' | 'utf8';
}

export interface ParsedAttachmentResult {
  kind: 'image' | 'pdf' | 'text' | 'unsupported';
  fileName: string;
  mimeType: string;
  base64Data?: string;
  textContent?: string;
  reason?: string;
}

const MAX_EXTRACTED_CHARS = 85000;
const MAX_ZIP_ENTRIES = 80;
const MAX_ZIP_ENTRY_BYTES = 2 * 1024 * 1024;
const MAX_ZIP_TOTAL_BYTES = 8 * 1024 * 1024;

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'jsonl', 'xml', 'yaml', 'yml',
  'log', 'ini', 'toml', 'cfg', 'conf', 'env', 'html', 'htm', 'css', 'scss',
  'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'py', 'java', 'c', 'cpp', 'cc', 'h',
  'hpp', 'cs', 'go', 'rs', 'rb', 'php', 'sql', 'sh', 'bash', 'zsh', 'ps1',
  'r', 'kt', 'swift', 'dart', 'tex', 'svg',
]);

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  doc: 'application/msword',
  rtf: 'application/rtf',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  html: 'text/html',
};

function getExt(fileName: string): string {
  const clean = (fileName || '').trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  return idx !== -1 ? clean.slice(idx + 1) : '';
}

function detectMimeFromBytes(buf: Buffer): string | null {
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (
    buf.length >= 6 &&
    (buf.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      buf.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return 'image/gif';
  }
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  if (
    buf.length >= 4 &&
    buf[0] === 0x50 &&
    buf[1] === 0x4b &&
    (buf[2] === 0x03 || buf[2] === 0x05) &&
    (buf[3] === 0x04 || buf[3] === 0x06)
  ) {
    return 'application/zip';
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0xd0 &&
    buf[1] === 0xcf &&
    buf[2] === 0x11 &&
    buf[3] === 0xe0
  ) {
    return 'application/msword';
  }
  return null;
}

function looksLikeBase64String(str: string): boolean {
  const compact = str.replace(/\s+/g, '');
  if (compact.length < 8 || compact.length % 4 !== 0) return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return false;
  return compact.includes('=') || compact.length >= 16;
}

function isLikelyUtf8Text(buf: Buffer): boolean {
  if (buf.length === 0) return false;
  const sample = buf.subarray(0, Math.min(buf.length, 8192));
  let suspicious = 0;
  for (let i = 0; i < sample.length; i++) {
    const b = sample[i];
    if (b === 0) return false; // binary NUL byte
    if (b < 0x09 || (b > 0x0d && b < 0x20)) {
      suspicious++;
    }
  }
  return suspicious / sample.length < 0.04;
}

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : '';
    });
}

function xmlToPlainText(xml: string): string {
  const withBreaks = xml
    .replace(/<\/(w:p|w:tr|text:p|text:h|p|tr|row|li|div|a:p)>/gi, '\n')
    .replace(/<(w:tab|tab)\s*\/>/gi, '\t')
    .replace(/<(w:br|br)\s*\/>/gi, '\n')
    .replace(/<\/(w:tc|c|table:table-cell)>/gi, ' | ')
    .replace(/<[^>]+>/g, '');
  return decodeXmlEntities(withBreaks)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

interface ZipEntry {
  name: string;
  data: Buffer;
}

/**
 * Pure-Node ZIP Central Directory reader (supports Stored=0 & Deflate=8)
 * with strict bounds so corrupt/huge archives never exhaust memory.
 */
function readZipXmlEntries(zipBuffer: Buffer, targetExtFilter: (name: string) => boolean): ZipEntry[] {
  // Find End of Central Directory signature (0x06054b50) within last 64KB
  const searchStart = Math.max(0, zipBuffer.length - 65558);
  let eocdOffset = -1;
  for (let i = zipBuffer.length - 22; i >= searchStart; i--) {
    if (
      zipBuffer[i] === 0x50 &&
      zipBuffer[i + 1] === 0x4b &&
      zipBuffer[i + 2] === 0x05 &&
      zipBuffer[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return [];

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuffer.readUInt32LE(eocdOffset + 16);
  if (cdOffset >= zipBuffer.length) return [];

  const results: ZipEntry[] = [];
  let cursor = cdOffset;
  let totalDecompressed = 0;

  for (let idx = 0; idx < Math.min(totalEntries, 400); idx++) {
    if (cursor + 46 > zipBuffer.length) break;
    if (zipBuffer.readUInt32LE(cursor) !== 0x02014b50) break;

    const method = zipBuffer.readUInt16LE(cursor + 10);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const uncompressedSize = zipBuffer.readUInt32LE(cursor + 24);
    const nameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42);

    const nameEnd = cursor + 46 + nameLen;
    if (nameEnd > zipBuffer.length) break;
    const entryName = zipBuffer.subarray(cursor + 46, nameEnd).toString('utf8');
    cursor = nameEnd + extraLen + commentLen;

    if (!targetExtFilter(entryName)) continue;
    if (results.length >= MAX_ZIP_ENTRIES) break;
    if (uncompressedSize > MAX_ZIP_ENTRY_BYTES) continue;
    if (totalDecompressed + uncompressedSize > MAX_ZIP_TOTAL_BYTES) break;
    if (localHeaderOffset + 30 > zipBuffer.length) continue;
    if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

    const lhNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > zipBuffer.length) continue;

    const rawChunk = zipBuffer.subarray(dataStart, dataEnd);
    try {
      let inflated: Buffer;
      if (method === 0) {
        inflated = Buffer.from(rawChunk);
      } else if (method === 8) {
        inflated = zlib.inflateRawSync(rawChunk, { maxOutputLength: MAX_ZIP_ENTRY_BYTES });
      } else {
        continue;
      }
      totalDecompressed += inflated.length;
      results.push({ name: entryName, data: inflated });
    } catch {
      // Skip unreadable entry safely
    }
  }
  return results;
}

function extractOfficeZipText(zipBuf: Buffer): string {
  const entries = readZipXmlEntries(zipBuf, (name) => {
    const lower = name.toLowerCase();
    return (
      lower === 'word/document.xml' ||
      /^word\/(header|footer)\d*\.xml$/.test(lower) ||
      lower === 'word/footnotes.xml' ||
      lower === 'word/comments.xml' ||
      /^ppt\/slides\/slide\d+\.xml$/.test(lower) ||
      /^ppt\/notesSlides\/notesSlide\d+\.xml$/.test(lower) ||
      lower === 'xl/sharedstrings.xml' ||
      /^xl\/worksheets\/sheet\d+\.xml$/.test(lower) ||
      lower === 'content.xml'
    );
  });

  if (entries.length === 0) {
    // Fallback: inspect any .xml/.txt/.html/.xhtml files inside a generic zip or epub archive
    const genericEntries = readZipXmlEntries(zipBuf, (name) =>
      /\.(txt|md|csv|json|xml|html|xhtml)$/i.test(name)
    );
    if (genericEntries.length === 0) return '';
    return genericEntries
      .map((e) => {
        const isMarkup = /\.(xml|html|xhtml)$/i.test(e.name);
        const body = isMarkup ? xmlToPlainText(e.data.toString('utf8')) : e.data.toString('utf8');
        return `--- ${e.name} ---\n${body}`;
      })
      .join('\n\n')
      .slice(0, MAX_EXTRACTED_CHARS);
  }

  // Handle Excel sharedStrings lookup cleanly if present
  const sharedStringsEntry = entries.find((e) => e.name.toLowerCase() === 'xl/sharedstrings.xml');
  const sharedStrings: string[] = [];
  if (sharedStringsEntry) {
    const ssXml = sharedStringsEntry.data.toString('utf8');
    const siMatches = ssXml.match(/<si[\s>][\s\S]*?<\/si>/gi) || [];
    for (const si of siMatches) {
      sharedStrings.push(xmlToPlainText(si).replace(/\n+/g, ' ').trim());
    }
  }

  const sections: string[] = [];
  // Sort slide/sheet entries numerically
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  for (const entry of entries) {
    const lower = entry.name.toLowerCase();
    if (lower === 'xl/sharedstrings.xml') continue;

    if (/^xl\/worksheets\/sheet\d+\.xml$/.test(lower)) {
      const sheetXml = entry.data.toString('utf8');
      const rows: string[] = [];
      const rowMatches = sheetXml.match(/<row[\s>][\s\S]*?<\/row>/gi) || [];
      for (const rXml of rowMatches.slice(0, 500)) {
        const cellVals: string[] = [];
        const cellMatches = rXml.match(/<c\b[\s\S]*?<\/c>/gi) || [];
        for (const cXml of cellMatches) {
          const isShared = /\bt="s"/.test(cXml);
          const isInlineStr = /\bt="inlineStr"/.test(cXml);
          if (isInlineStr) {
            cellVals.push(xmlToPlainText(cXml).trim());
          } else {
            const vMatch = cXml.match(/<v>([\s\S]*?)<\/v>/i);
            const rawVal = vMatch ? vMatch[1].trim() : '';
            if (isShared) {
              const sIdx = parseInt(rawVal, 10);
              cellVals.push(Number.isFinite(sIdx) && sharedStrings[sIdx] !== undefined ? sharedStrings[sIdx] : rawVal);
            } else {
              cellVals.push(decodeXmlEntities(rawVal));
            }
          }
        }
        if (cellVals.some(Boolean)) {
          rows.push(cellVals.join(' | '));
        }
      }
      if (rows.length > 0) {
        sections.push(`[${entry.name}]\n${rows.join('\n')}`);
      }
      continue;
    }

    const txt = xmlToPlainText(entry.data.toString('utf8'));
    if (txt) {
      if (lower.startsWith('ppt/slides/')) {
        sections.push(`[${entry.name.replace('ppt/slides/', '').replace('.xml', '')}]\n${txt}`);
      } else {
        sections.push(txt);
      }
    }
  }

  return sections.join('\n\n').slice(0, MAX_EXTRACTED_CHARS).trim();
}

function stripRtfToText(rtf: string): string {
  return rtf
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\tab/g, '\t')
    .replace(/\\'[0-9a-fA-F]{2}/g, ' ')
    .replace(/\\u(-?\d+)\??/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n < 0 ? n + 65536 : n) : '';
    })
    .replace(/\{\\\*[^}]*\}/g, '')
    .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractLegacyDocStrings(buf: Buffer): string {
  // Legacy .doc stores runs of either Latin/ASCII text or UTF-16LE characters
  const chunks: string[] = [];
  const asciiMatches = buf.toString('latin1').match(/[\x20-\x7e\r\n\t]{12,}/g) || [];
  for (const m of asciiMatches) {
    const clean = m.trim();
    if (clean && !/^(Root Entry|WordDocument|SummaryInformation|DocumentSummaryInformation|1Table|0Table|Data|Microsoft)/i.test(clean)) {
      chunks.push(clean);
    }
  }
  const utf16Matches = buf.toString('utf16le').match(/[\x20-\x7e\u0900-\u097f\u0c00-\u0c7f\r\n\t]{12,}/g) || [];
  for (const m of utf16Matches) {
    const clean = m.trim();
    if (clean && !chunks.includes(clean)) {
      chunks.push(clean);
    }
  }
  return chunks.join('\n').slice(0, MAX_EXTRACTED_CHARS).trim();
}

/**
 * Normalizes any uploaded document/image/screenshot attachment from client into
 * a Gemini-ready representation: image inlineData, PDF inlineData, or clean UTF-8 text.
 */
export function extractAttachmentForGemini(
  doc: RawDocumentAttachment
): ParsedAttachmentResult {
  const fileName = (doc.name || doc.fileName || 'Document').trim() || 'Document';
  const ext = getExt(fileName);
  const declaredMime = (doc.mimeType || '').trim().toLowerCase();

  // Case A: Explicit plain text passed via `doc.text` or `encoding === 'utf8'`
  if (typeof doc.text === 'string' && doc.text.trim()) {
    return {
      kind: 'text',
      fileName,
      mimeType: declaredMime || 'text/plain',
      textContent: doc.text.slice(0, MAX_EXTRACTED_CHARS),
    };
  }
  if (doc.encoding === 'utf8' && typeof doc.content === 'string') {
    return {
      kind: 'text',
      fileName,
      mimeType: declaredMime || 'text/plain',
      textContent: doc.content.slice(0, MAX_EXTRACTED_CHARS),
    };
  }

  // Case B: Resolve raw base64 data (from `data` or `content`)
  let base64Str = typeof doc.data === 'string' ? doc.data.trim() : '';
  let resolvedMime = declaredMime || EXT_TO_MIME[ext] || 'application/octet-stream';

  if (!base64Str && typeof doc.content === 'string') {
    const rawContent = doc.content.trim();
    if (rawContent.startsWith('data:')) {
      const dataMatch = rawContent.match(/^data:([^;]+);base64,([\s\S]+)$/);
      if (dataMatch) {
        if (!declaredMime || declaredMime === 'application/octet-stream') {
          resolvedMime = dataMatch[1].toLowerCase();
        }
        base64Str = dataMatch[2].trim();
      }
    } else if (doc.encoding === 'base64' || looksLikeBase64String(rawContent)) {
      base64Str = rawContent.replace(/\s+/g, '');
    } else {
      // Truly raw plain text string
      return {
        kind: 'text',
        fileName,
        mimeType: resolvedMime || 'text/plain',
        textContent: rawContent.slice(0, MAX_EXTRACTED_CHARS),
      };
    }
  }

  if (!base64Str) {
    return {
      kind: 'unsupported',
      fileName,
      mimeType: resolvedMime,
      reason: `The file "${fileName}" appears empty or unreadable.`,
    };
  }

  const buffer = Buffer.from(base64Str, 'base64');
  if (buffer.length === 0) {
    return {
      kind: 'unsupported',
      fileName,
      mimeType: resolvedMime,
      reason: `Could not decode file contents for "${fileName}".`,
    };
  }

  // Inspect actual file bytes first so extensionless or mislabeled files work seamlessly
  const byteMime = detectMimeFromBytes(buffer);
  if (byteMime && byteMime.startsWith('image/')) {
    return {
      kind: 'image',
      fileName,
      mimeType: byteMime,
      base64Data: base64Str,
    };
  }

  if (byteMime === 'application/pdf' || resolvedMime === 'application/pdf' || ext === 'pdf') {
    return {
      kind: 'pdf',
      fileName,
      mimeType: 'application/pdf',
      base64Data: base64Str,
    };
  }

  // Office OpenXML / OpenDocument / EPUB / ZIP archives
  if (
    byteMime === 'application/zip' ||
    ['docx', 'docm', 'xlsx', 'xlsm', 'pptx', 'pptm', 'odt', 'ods', 'odp', 'epub', 'zip'].includes(ext) ||
    resolvedMime.includes('officedocument') ||
    resolvedMime.includes('opendocument')
  ) {
    const extracted = extractOfficeZipText(buffer);
    if (extracted) {
      return {
        kind: 'text',
        fileName,
        mimeType: resolvedMime,
        textContent: extracted,
      };
    }
    return {
      kind: 'unsupported',
      fileName,
      mimeType: resolvedMime,
      reason: `The document "${fileName}" had no extractable text (it may contain only scanned images or be password-protected).`,
    };
  }

  // RTF files
  if (ext === 'rtf' || resolvedMime.includes('rtf') || buffer.subarray(0, 6).toString('ascii') === '{\\rtf1') {
    const stripped = stripRtfToText(buffer.toString('utf8'));
    if (stripped) {
      return {
        kind: 'text',
        fileName,
        mimeType: 'application/rtf',
        textContent: stripped.slice(0, MAX_EXTRACTED_CHARS),
      };
    }
  }

  // Legacy binary .doc / .xls / .ppt (OLE2)
  if (
    ext === 'doc' ||
    ext === 'xls' ||
    ext === 'ppt' ||
    byteMime === 'application/msword' ||
    resolvedMime.includes('msword') ||
    resolvedMime.includes('ms-excel') ||
    resolvedMime.includes('ms-powerpoint')
  ) {
    const legacyText = extractLegacyDocStrings(buffer);
    if (legacyText) {
      return {
        kind: 'text',
        fileName,
        mimeType: resolvedMime || 'application/msword',
        textContent: legacyText,
      };
    }
  }

  // UTF-16 LE / BE BOM text files (common in Windows CSV/TXT exports)
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    const decodedUtf16 = buffer.subarray(2).toString('utf16le').replace(/\0/g, '').trim();
    if (decodedUtf16) {
      return {
        kind: 'text',
        fileName,
        mimeType: 'text/plain',
        textContent: decodedUtf16.slice(0, MAX_EXTRACTED_CHARS),
      };
    }
  }

  // Plain text, code, Markdown, JSON, CSV, HTML, SVG, logs, or any UTF-8 text file
  if (
    resolvedMime.startsWith('text/') ||
    resolvedMime === 'image/svg+xml' ||
    resolvedMime === 'application/json' ||
    resolvedMime === 'application/xml' ||
    resolvedMime === 'application/javascript' ||
    TEXT_EXTENSIONS.has(ext) ||
    isLikelyUtf8Text(buffer)
  ) {
    const decodedText = buffer.toString('utf8').replace(/^\uFEFF/, '').trim();
    if (decodedText) {
      return {
        kind: 'text',
        fileName,
        mimeType: resolvedMime.startsWith('text/') ? resolvedMime : 'text/plain',
        textContent: decodedText.slice(0, MAX_EXTRACTED_CHARS),
      };
    }
  }

  return {
    kind: 'unsupported',
    fileName,
    mimeType: resolvedMime,
    reason: `Unsupported binary format (${resolvedMime}) for "${fileName}". Try PDF, DOCX/PPTX/XLSX, TXT/CSV/JSON/code, or a PNG/JPG/WebP screenshot.`,
  };
}
