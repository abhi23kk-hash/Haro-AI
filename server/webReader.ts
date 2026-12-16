import dns from 'node:dns/promises';
import net from 'node:net';
import type { GoogleGenAI } from '@google/genai';
import { storage } from './storage.ts';
import type { SourceSummaryItem } from '../src/types.ts';

export interface ExtractedWebPage {
  url: string;
  domain: string;
  title: string;
  kind: 'youtube' | 'article' | 'web';
  authorOrChannel?: string;
  description?: string;
  textContent: string;
  takeaways: string[];
  error?: string;
}

const MAX_FETCH_BYTES = 1_500_000;
const FETCH_TIMEOUT_MS = 8500;

export function extractUrlsFromText(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/https?:\/\/[^\s<>"'`)\]]+/gi) || [];
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of matches) {
    const trimmed = raw.replace(/[.,;:!?)]+$/, '');
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      cleaned.push(trimmed);
    }
  }
  return cleaned.slice(0, 4);
}

export function isYouTubeUrl(rawUrl: string): { isYouTube: boolean; videoId?: string } {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0];
      if (id && /^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
        return { isYouTube: true, videoId: id };
      }
      return { isYouTube: true };
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{6,20}$/.test(v)) {
        return { isYouTube: true, videoId: v };
      }
      const parts = u.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1]) {
        return { isYouTube: true, videoId: parts[1] };
      }
      return { isYouTube: true };
    }
  } catch {
    return { isYouTube: false };
  }
  return { isYouTube: false };
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // Loopback 127.0.0.0/8
  if (a === 169 && b === 254) return true; // Link-local / Cloud metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // Private 172.16.0.0/12
  if (a === 192 && b === 168) return true; // Private 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking 198.18.0.0/15
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const clean = (ip || '').trim().toLowerCase().split('%')[0];
  const ipVer = net.isIP(clean);
  if (ipVer === 4) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (ipVer === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA fc00::/7
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // Link-local fe80::/10
    }
    if (clean.startsWith('ff')) return true; // Multicast
    if (clean.startsWith('::ffff:')) {
      const mapped = clean.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isPrivateOrReservedIpv4(mapped);
      }
      return true;
    }
    return false;
  }
  return true;
}

function isBlockedHostname(hostname: string): boolean {
  const host = (hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain') ||
    host === 'metadata.google.internal'
  ) {
    return true;
  }
  if (net.isIP(host)) {
    return isPrivateOrReservedIp(host);
  }
  if (!host.includes('.')) {
    return true;
  }
  return false;
}

export async function validatePublicHttpUrl(
  rawUrl: string
): Promise<{ ok: true; url: URL } | { ok: false; reason: string }> {
  let parsed: URL;
  try {
    parsed = new URL((rawUrl || '').trim());
  } catch {
    return { ok: false, reason: 'Please provide a valid web URL starting with https:// or http://.' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'Only public http and https links can be read.' };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Links with embedded credentials are not supported.' };
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (isBlockedHostname(hostname)) {
    return { ok: false, reason: 'This web address cannot be accessed directly.' };
  }

  if (!net.isIP(hostname)) {
    try {
      const records = await dns.lookup(hostname, { all: true });
      if (!records || records.length === 0) {
        return { ok: false, reason: 'Could not reach that website address.' };
      }
      for (const rec of records) {
        if (isPrivateOrReservedIp(rec.address)) {
          return { ok: false, reason: 'This web address cannot be accessed directly.' };
        }
      }
    } catch {
      return { ok: false, reason: 'Could not resolve that website address.' };
    }
  }

  return { ok: true, url: parsed };
}

function getUserAgentForHost(hostname: string): string {
  const lower = (hostname || '').toLowerCase();
  if (lower.endsWith('wikipedia.org') || lower.endsWith('wikimedia.org')) {
    return 'ModiTutorApp/1.0 (educational-tutor; contact@localhost)';
  }
  return 'Mozilla/5.0 (compatible; ModiStudyReader/1.0)';
}

export async function fetchPublicTextSafe(
  rawUrl: string,
  maxBytes = MAX_FETCH_BYTES,
  redirectsLeft = 4
): Promise<{ ok: true; finalUrl: string; contentType: string; text: string } | { ok: false; reason: string }> {
  const check = await validatePublicHttpUrl(rawUrl);
  if (!check.ok) return check;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(check.url.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': getUserAgentForHost(check.url.hostname),
        Accept: 'text/html,application/json,text/plain,application/xml;q=0.9,*/*;q=0.8',
      },
      signal: controller.signal,
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location || redirectsLeft <= 0) {
        return { ok: false, reason: 'Too many redirects while loading the page.' };
      }
      const nextUrl = new URL(location, check.url).toString();
      return fetchPublicTextSafe(nextUrl, maxBytes, redirectsLeft - 1);
    }

    if (!res.ok) {
      return { ok: false, reason: `The page returned status ${res.status}.` };
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const reader = res.body?.getReader();
    if (!reader) {
      const txt = await res.text();
      return {
        ok: true,
        finalUrl: check.url.toString(),
        contentType,
        text: txt.slice(0, maxBytes),
      };
    }

    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          chunks.push(value.subarray(0, value.byteLength - (total - maxBytes)));
          try {
            await reader.cancel();
          } catch {}
          break;
        }
        chunks.push(value);
      }
    }

    const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    return {
      ok: true,
      finalUrl: check.url.toString(),
      contentType,
      text: merged.toString('utf8'),
    };
  } catch (err: any) {
    return {
      ok: false,
      reason: err?.name === 'AbortError' ? 'Timed out while loading the link.' : 'Could not fetch that link cleanly.',
    };
  } finally {
    clearTimeout(timer);
  }
}

function detectSafeRasterImageMime(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | null {
  if (!buf || buf.length < 1500) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'image/png';
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf.length >= 12 &&
    buf.slice(0, 4).toString('ascii') === 'RIFF' &&
    buf.slice(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (
    buf.length >= 6 &&
    (buf.slice(0, 6).toString('ascii') === 'GIF87a' || buf.slice(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return 'image/gif';
  }
  return null;
}

export async function fetchPublicImageSafe(
  rawUrl: string,
  refererUrl?: string,
  maxBytes = 6_000_000,
  redirectsLeft = 5
): Promise<
  | { ok: true; imageUrl: string; finalUrl: string; mimeType: string; byteLength: number }
  | { ok: false; reason: string }
> {
  const check = await validatePublicHttpUrl(rawUrl);
  if (!check.ok) return check;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9500);

  let safeReferer: string | undefined;
  if (refererUrl) {
    try {
      const r = new URL(refererUrl);
      if (r.protocol === 'http:' || r.protocol === 'https:') {
        safeReferer = r.toString();
      }
    } catch {}
  }

  try {
    const res = await fetch(check.url.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': getUserAgentForHost(check.url.hostname),
        Accept: 'image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5',
        ...(safeReferer ? { Referer: safeReferer } : {}),
      },
      signal: controller.signal,
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location || redirectsLeft <= 0) {
        return { ok: false, reason: 'Too many redirects while loading the photo.' };
      }
      const nextUrl = new URL(location, check.url).toString();
      return fetchPublicImageSafe(nextUrl, safeReferer, maxBytes, redirectsLeft - 1);
    }

    if (!res.ok) {
      return { ok: false, reason: `Image server returned status ${res.status}.` };
    }

    const declaredContentType = (res.headers.get('content-type') || '').toLowerCase();
    if (declaredContentType.includes('svg') || declaredContentType.includes('text/html')) {
      return { ok: false, reason: 'Source returned non-raster or HTML content instead of a photo.' };
    }

    const reader = res.body?.getReader();
    let buffer: Buffer;
    if (!reader) {
      const arr = await res.arrayBuffer();
      if (arr.byteLength > maxBytes) {
        return { ok: false, reason: 'Photo exceeds maximum allowed size.' };
      }
      buffer = Buffer.from(arr);
    } else {
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            try {
              await reader.cancel();
            } catch {}
            return { ok: false, reason: 'Photo exceeds maximum allowed size.' };
          }
          chunks.push(value);
        }
      }
      buffer = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    }

    const detectedMime = detectSafeRasterImageMime(buffer);
    if (!detectedMime) {
      return { ok: false, reason: 'Downloaded asset was not a valid raster photo.' };
    }

    const dataUrl = `data:${detectedMime};base64,${buffer.toString('base64')}`;
    const persistedPath = storage.saveImageDataUrl(dataUrl, 'real');
    return {
      ok: true,
      imageUrl: persistedPath,
      finalUrl: check.url.toString(),
      mimeType: detectedMime,
      byteLength: buffer.length,
    };
  } catch (err: any) {
    return {
      ok: false,
      reason: err?.name === 'AbortError' ? 'Timed out while downloading photo.' : 'Could not download photo cleanly.',
    };
  } finally {
    clearTimeout(timer);
  }
}

function decodeHtmlEntities(str: string): string {
  return (str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function stripHtmlToReadableText(html: string): {
  title: string;
  description: string;
  author: string;
  bodyText: string;
} {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const ogTitleMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
  const authorMatch = html.match(/<meta[^>]+name=["']author["'][^>]+content=["']([^"']+)["']/i);

  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const bodyText = decodeHtmlEntities(withoutScripts)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 16000);

  return {
    title: decodeHtmlEntities(ogTitleMatch?.[1] || titleMatch?.[1] || '').trim(),
    description: decodeHtmlEntities(descMatch?.[1] || '').trim(),
    author: decodeHtmlEntities(authorMatch?.[1] || '').trim(),
    bodyText,
  };
}

function buildQuickTakeaways(title: string, textContent: string, description?: string): string[] {
  const pool = `${description ? `${description}. ` : ''}${textContent || ''}`
    .replace(/\s+/g, ' ')
    .trim();
  if (!pool) return title ? [`Source referenced: ${title}`] : [];
  const sentences = pool
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 28 && s.length <= 210);
  if (sentences.length > 0) {
    return sentences.slice(0, 3);
  }
  return [pool.slice(0, 180)];
}

export async function fetchWebOrYouTubeSummarySource(rawUrl: string): Promise<ExtractedWebPage> {
  let domain = 'web';
  try {
    domain = new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {}

  const yt = isYouTubeUrl(rawUrl);
  const check = await validatePublicHttpUrl(rawUrl);
  if (!check.ok) {
    return {
      url: rawUrl,
      domain,
      title: yt.isYouTube ? 'YouTube Video' : domain,
      kind: yt.isYouTube ? 'youtube' : 'web',
      textContent: '',
      takeaways: [],
      error: check.reason,
    };
  }

  if (yt.isYouTube && yt.videoId) {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(yt.videoId)}`;
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;
    let title = 'YouTube Video';
    let author = '';

    const oembedRes = await fetchPublicTextSafe(oembedUrl, 120_000);
    if (oembedRes.ok) {
      try {
        const meta = JSON.parse(oembedRes.text);
        if (typeof meta?.title === 'string' && meta.title.trim()) title = meta.title.trim();
        if (typeof meta?.author_name === 'string' && meta.author_name.trim()) {
          author = meta.author_name.trim();
        }
      } catch {}
    }

    let description = '';
    let transcriptText = '';
    const pageRes = await fetchPublicTextSafe(watchUrl, MAX_FETCH_BYTES);
    if (pageRes.ok) {
      const stripped = stripHtmlToReadableText(pageRes.text);
      if (title === 'YouTube Video' && stripped.title) {
        title = stripped.title.replace(/\s*-\s*YouTube$/i, '').trim();
      }
      description = stripped.description;

      const capMatch = pageRes.text.match(/"captionTracks"\s*:\s*(\[[\s\S]*?\])/);
      if (capMatch) {
        try {
          const tracks = JSON.parse(capMatch[1]);
          const chosen =
            tracks.find((t: any) => String(t?.languageCode || '').startsWith('en')) || tracks[0];
          if (chosen?.baseUrl && typeof chosen.baseUrl === 'string') {
            const capRes = await fetchPublicTextSafe(chosen.baseUrl, 450_000);
            if (capRes.ok) {
              const cleanedTranscript = decodeHtmlEntities(
                capRes.text
                  .replace(/<[^>]+>/g, ' ')
                  .replace(/\s+/g, ' ')
                  .trim()
              ).slice(0, 14000);
              if (cleanedTranscript.length > 40) {
                transcriptText = cleanedTranscript;
              }
            }
          }
        } catch {}
      }
    }

    const combinedText = [
      title ? `Video Title: ${title}` : '',
      author ? `Channel: ${author}` : '',
      description ? `Description: ${description}` : '',
      transcriptText ? `Transcript Excerpt:\n${transcriptText}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    return {
      url: check.url.toString(),
      domain: 'youtube.com',
      title,
      kind: 'youtube',
      authorOrChannel: author || undefined,
      description: description || undefined,
      textContent: combinedText,
      takeaways: buildQuickTakeaways(title, transcriptText || description, description),
    };
  }

  const pageRes = await fetchPublicTextSafe(check.url.toString(), MAX_FETCH_BYTES);
  if (!pageRes.ok) {
    return {
      url: check.url.toString(),
      domain,
      title: domain,
      kind: 'web',
      textContent: '',
      takeaways: [],
      error: pageRes.reason,
    };
  }

  if (pageRes.contentType.includes('application/json') || pageRes.contentType.includes('text/plain')) {
    const cleanText = pageRes.text.slice(0, 16000);
    return {
      url: pageRes.finalUrl,
      domain,
      title: domain,
      kind: 'article',
      textContent: cleanText,
      takeaways: buildQuickTakeaways(domain, cleanText),
    };
  }

  const parsed = stripHtmlToReadableText(pageRes.text);
  const title = parsed.title || domain;
  return {
    url: pageRes.finalUrl,
    domain,
    title,
    kind: 'article',
    authorOrChannel: parsed.author || undefined,
    description: parsed.description || undefined,
    textContent: parsed.bodyText,
    takeaways: buildQuickTakeaways(title, parsed.bodyText, parsed.description),
  };
}

export function detectWebOrUrlIntent(userMessage: string): boolean {
  if (extractUrlsFromText(userMessage).length > 0) return true;
  return /\b(search|browse|look up|google|today|current|weather|stock|price|news|recent|latest|score|president|prime minister|live news|tech news|ai news|what happened|happening\s+in|going\s+on\s+in|breaking|headlines|current\s+affairs|situation\s+in|updates?\s+(?:from|in|on)|ipl|sensex|nifty|summarize link|summarize article|youtube|official\s+(?:site|website|portal|link|page)|portal|website|web\s*link|clickable\s+link|where\s+(?:can|to|do)\s+i|how\s+to\s+(?:update|apply|register|download|renew|check)|aadhaar|aadhar|uidai|myaadhaar|pan\s+card|passport|ration\s+card|voter\s+id|digilocker|parivahan)\b|ताज़ा|खबर|खबरें|समाचार|न्यूज़/i.test(
    userMessage || ''
  );
}

export function buildSourceCardsFromCitations({
  citations = [],
  fetchedSources = [],
  summaryText = '',
}: {
  citations?: Array<{ title: string; url: string }>;
  fetchedSources?: ExtractedWebPage[];
  summaryText?: string;
}): SourceSummaryItem[] {
  const byUrl = new Map<string, SourceSummaryItem>();

  for (const src of fetchedSources) {
    if (!src.url || src.error) continue;
    try {
      const u = new URL(src.url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      byUrl.set(src.url, {
        title: src.title || src.domain,
        url: src.url,
        domain: src.domain,
        kind: src.kind,
        authorOrChannel: src.authorOrChannel,
        takeaways:
          src.takeaways.length > 0
            ? src.takeaways
            : summaryText
              ? [summaryText.split(/(?<=[.!?])\s+/)[0]?.slice(0, 180) || src.title]
              : [],
        snippet: src.description || (src.textContent ? src.textContent.slice(0, 220) : undefined),
      });
    } catch {}
  }

  for (const cite of citations) {
    if (!cite?.url) continue;
    try {
      const u = new URL(cite.url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      const normalized = u.toString();
      if (byUrl.has(normalized)) continue;
      const yt = isYouTubeUrl(normalized);
      const domain = u.hostname.replace(/^www\./, '');
      byUrl.set(normalized, {
        title: (cite.title || domain).trim(),
        url: normalized,
        domain,
        kind: yt.isYouTube ? 'youtube' : 'web',
        takeaways: [],
      });
    } catch {}
  }

  return Array.from(byUrl.values()).slice(0, 6);
}

interface ExtractedImageCandidate {
  imageUrl: string;
  pageUrl: string;
  domain: string;
  alt?: string;
  score: number;
}

function getQueryKeywords(query: string): string[] {
  return (query || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !['the', 'and', 'for', 'from', 'with', 'photo', 'image', 'picture', 'real', 'actual'].includes(w));
}

function isLikelyIconOrJunkUrl(rawUrl: string, asksLogo: boolean): boolean {
  const lower = (rawUrl || '').toLowerCase();
  if (!lower || lower.startsWith('data:') || lower.startsWith('javascript:')) return true;
  if (/\.(svg|ico)(\?|$|#)/i.test(lower)) return true;
  if (
    /(favicon|sprite|spacer|1x1|pixel|doubleclick|googlesyndication|adsense|tracking|analytics|gravatar|badge-?icon|social-?icon|whatsapp-icon|facebook-icon|twitter-icon|instagram-icon|linkedin-icon|youtube-icon)/i.test(
      lower
    )
  ) {
    return true;
  }
  if (!asksLogo && /(?:^|\/|[-_])(favicon|site-icon|small-logo)(?:[-_.]|$)/i.test(lower)) {
    return true;
  }
  return false;
}

export function extractCandidateImagesFromHtml(
  html: string,
  pageUrl: string,
  query = ''
): ExtractedImageCandidate[] {
  if (!html || !pageUrl) return [];
  const keywords = getQueryKeywords(query);
  const asksLogo = /\blogo\b/i.test(query);
  let domain = 'web';
  try {
    domain = new URL(pageUrl).hostname.replace(/^www\./, '');
  } catch {}

  const candidates = new Map<string, ExtractedImageCandidate>();
  const addCandidate = (rawSrc: string, baseScore: number, alt = '') => {
    const decoded = decodeHtmlEntities((rawSrc || '').trim());
    if (!decoded || isLikelyIconOrJunkUrl(decoded, asksLogo)) return;
    let resolved: URL;
    try {
      resolved = new URL(decoded, pageUrl);
    } catch {
      return;
    }
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
    const normalizedUrl = resolved.toString();
    if (isLikelyIconOrJunkUrl(normalizedUrl, asksLogo)) return;

    let score = baseScore;
    const hay = `${normalizedUrl} ${alt}`.toLowerCase();
    for (const kw of keywords) {
      if (hay.includes(kw)) score += 20;
    }
    if (/\.(jpe?g|webp)(\?|$)/i.test(normalizedUrl)) score += 12;
    if (!asksLogo && /\blogo\b/i.test(hay)) score -= 18;
    if (/\b(campus|building|college|temple|shrine|idol|statue|hero|banner|gallery|featured)\b/i.test(hay)) {
      score += 14;
    }

    const existing = candidates.get(normalizedUrl);
    if (!existing || score > existing.score) {
      candidates.set(normalizedUrl, {
        imageUrl: normalizedUrl,
        pageUrl,
        domain,
        alt: alt || undefined,
        score,
      });
    }
  };

  // 1. OpenGraph & Twitter meta images
  const metaRegex = /<meta\b[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = metaRegex.exec(html)) !== null) {
    const tag = m[0];
    const prop =
      tag.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase() || '';
    if (
      prop === 'og:image' ||
      prop === 'og:image:url' ||
      prop === 'og:image:secure_url' ||
      prop === 'twitter:image' ||
      prop === 'twitter:image:src'
    ) {
      const content = tag.match(/content\s*=\s*["']([^"']+)["']/i)?.[1];
      if (content) addCandidate(content, prop.startsWith('og:') ? 68 : 58, prop);
    }
  }

  // 2. Link image_src
  const linkImgRegex = /<link\b[^>]*rel\s*=\s*["']image_src["'][^>]*>/gi;
  while ((m = linkImgRegex.exec(html)) !== null) {
    const href = m[0].match(/href\s*=\s*["']([^"']+)["']/i)?.[1];
    if (href) addCandidate(href, 48, 'image_src');
  }

  // 3. Inline <img> elements
  const imgRegex = /<img\b[^>]*>/gi;
  let imgCount = 0;
  while ((m = imgRegex.exec(html)) !== null && imgCount < 60) {
    imgCount++;
    const tag = m[0];
    const alt = decodeHtmlEntities(tag.match(/alt\s*=\s*["']([^"']*)["']/i)?.[1] || '');
    const widthVal = Number(tag.match(/width\s*=\s*["']?(\d{1,5})/i)?.[1] || 0);
    const heightVal = Number(tag.match(/height\s*=\s*["']?(\d{1,5})/i)?.[1] || 0);
    if ((widthVal > 0 && widthVal < 90) || (heightVal > 0 && heightVal < 90)) {
      continue;
    }

    let imgScore = 25;
    if (widthVal >= 350 || heightVal >= 250) imgScore += 22;

    const directSrc =
      tag.match(/(?:data-src|data-lazy-src|data-original)\s*=\s*["']([^"']+)["']/i)?.[1] ||
      tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
    if (directSrc) {
      addCandidate(directSrc, imgScore, alt);
    }

    const srcset = tag.match(/srcset\s*=\s*["']([^"']+)["']/i)?.[1];
    if (srcset) {
      const firstOrBest = srcset
        .split(',')
        .map((entry) => entry.trim().split(/\s+/)[0])
        .filter(Boolean)
        .pop();
      if (firstOrBest) {
        addCandidate(firstOrBest, imgScore + 6, alt);
      }
    }
  }

  return Array.from(candidates.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
}

function isWithinEditDistanceOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let diffs = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      diffs++;
      if (diffs > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) diffs++;
  return diffs <= 1;
}

const EQUIVALENT_TOKEN_GROUPS: string[][] = [
  ['ganapathi', 'ganapati', 'ganesha', 'ganeshana', 'ganesh', 'vinayaka'],
  ['shiva', 'shiv', 'mahadev', 'shankar'],
  ['dodda', 'doda'],
  ['basavanagudi', 'basvangudi', 'basavana'],
  ['bengaluru', 'bangalore', 'banglore'],
  ['mysuru', 'mysore'],
  ['tirupati', 'tirupathi'],
  ['coimbatore', 'coiambatore'],
];

function getEquivalentTokens(kw: string): string[] {
  const lower = (kw || '').toLowerCase();
  for (const group of EQUIVALENT_TOKEN_GROUPS) {
    if (group.includes(lower)) return group;
  }
  return [lower];
}

function matchesKeywordOrAcronym(text: string, kw: string): boolean {
  const lower = (text || '').toLowerCase();
  if (!kw) return false;
  const variants = getEquivalentTokens(kw);
  for (const v of variants) {
    if (lower.includes(v)) return true;
  }

  const words = lower.split(/[^a-z0-9]+/).filter(Boolean);

  // Prefix / fuzzy matching on word tokens (prefix for >=3 chars, edit-distance 1 for >=5 chars)
  for (const w of words) {
    for (const v of variants) {
      if (v.length >= 3 && w.startsWith(v)) return true;
      if (v.length >= 5 && isWithinEditDistanceOne(w, v)) return true;
    }
  }

  if (kw.length >= 3 && kw.length <= 8 && /^[a-z]+$/.test(kw)) {
    if (words.length >= kw.length) {
      const sigWords = words.filter((w) => !['of', 'the', 'and', 'in', 'for', 'at'].includes(w));
      const checkAcronym = (list: string[]) => {
        for (let i = 0; i <= list.length - kw.length; i++) {
          let ok = true;
          for (let j = 0; j < kw.length; j++) {
            if (!list[i + j].startsWith(kw[j])) {
              ok = false;
              break;
            }
          }
          if (ok) return true;
        }
        return false;
      };
      if (checkAcronym(sigWords) || checkAcronym(words)) return true;
    }
    const compactInitials = words
      .filter((w) => !['of', 'the', 'and', 'in', 'for', 'at'].includes(w))
      .map((w) => (w.length <= 3 && !['institute', 'technology', 'college', 'university'].includes(w) ? w : w[0]))
      .join('');
    if (compactInitials.includes(kw)) return true;
  }

  return false;
}

const GENERIC_QUERY_STOPWORDS = new Set([
  'college',
  'university',
  'institute',
  'school',
  'temple',
  'mandir',
  'photo',
  'image',
  'picture',
  'campus',
]);

async function runWikiAndCommonsQuery(
  searchTerm: string,
  keywords: string[],
  matchKeys: string[],
  wantsStatue: boolean
): Promise<{
  candidates: ExtractedImageCandidate[];
  sources: SourceSummaryItem[];
  officialPageUrls: Array<{ url: string; title: string }>;
  suggestion?: string;
}> {
  const candidates: ExtractedImageCandidate[] = [];
  const sources: SourceSummaryItem[] = [];
  const officialPageUrls: Array<{ url: string; title: string }> = [];
  let suggestion: string | undefined;

  const wikiApiUrl =
    `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(searchTerm)}` +
    `&gsrlimit=8&prop=pageimages|info|extracts|extlinks&exintro=1&explaintext=1&exchars=500&ellimit=10&elprotocol=https&piprop=original|thumbnail&pithumbsize=1200&inprop=url&format=json&origin=*`;

  const commonsApiUrl =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(searchTerm)}` +
    `&gsrlimit=8&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=1200&format=json&origin=*`;

  const [wikiRes, commonsRes] = await Promise.all([
    fetchPublicTextSafe(wikiApiUrl, 300_000),
    fetchPublicTextSafe(commonsApiUrl, 300_000),
  ]);

  if (wikiRes.ok) {
    try {
      const data = JSON.parse(wikiRes.text);
      if (typeof data?.query?.searchinfo?.suggestion === 'string') {
        suggestion = data.query.searchinfo.suggestion;
      }
      const pages = Object.values(data?.query?.pages || {}) as any[];
      for (const p of pages) {
        const pageTitle = String(p?.title || searchTerm);
        if (/^(List of |Category:|Template:|Wikipedia:)/i.test(pageTitle)) continue;
        const pageExtract = String(p?.extract || '');
        const pageUrl = p?.fullurl || `https://en.wikipedia.org/?curid=${p?.pageid}`;

        let titleHits = 0;
        let extractHits = 0;
        for (const kw of matchKeys) {
          if (matchesKeywordOrAcronym(pageTitle, kw)) {
            titleHits++;
          } else if (matchesKeywordOrAcronym(pageExtract, kw)) {
            extractHits++;
          }
        }

        if (matchKeys.length > 0 && titleHits === 0) {
          continue;
        }

        const extlinks = Array.isArray(p?.extlinks) ? p.extlinks : [];
        for (const linkObj of extlinks) {
          const extUrl = String(linkObj?.['*'] || '');
          if (!extUrl.startsWith('https://')) continue;
          if (
            /(archive\.org|web\.archive|facebook\.com|instagram\.com|twitter\.com|x\.com|youtube\.com|linkedin\.com|wikidata\.org|wikimedia\.org|doi\.org|dx\.doi)/i.test(
              extUrl
            )
          ) {
            continue;
          }
          if (
            /(\.ac\.in|\.edu\.in|\.edu|\.gov|official)/i.test(extUrl) ||
            matchKeys.some((kw) => extUrl.toLowerCase().includes(kw))
          ) {
            officialPageUrls.push({ url: extUrl, title: pageTitle });
            break;
          }
        }

        const imgUrl = p?.thumbnail?.source || p?.original?.source;
        if (
          imgUrl &&
          typeof imgUrl === 'string' &&
          !isLikelyIconOrJunkUrl(imgUrl, false) &&
          !/\.svg(\.|\/|\?|$)/i.test(imgUrl)
        ) {
          let score = 35 + titleHits * 32 + extractHits * 24;
          const totalMatched = titleHits + extractHits;
          if (matchKeys.length >= 2 && totalMatched < 2) {
            score -= 40;
          }
          for (const kw of keywords) {
            if (matchesKeywordOrAcronym(pageTitle, kw)) score += 10;
          }
          if (totalMatched >= Math.min(2, matchKeys.length)) {
            score += 18;
          }
          if (wantsStatue && /\b(statue|bust|sculpture|adiyogi|monument|idol)\b/i.test(`${pageTitle} ${pageExtract}`)) {
            score += 28;
          }
          candidates.push({
            imageUrl: imgUrl,
            pageUrl,
            domain: 'en.wikipedia.org',
            alt: pageTitle,
            score,
          });
          sources.push({
            title: `${pageTitle} — Wikipedia`,
            url: pageUrl,
            domain: 'en.wikipedia.org',
            kind: 'article',
            takeaways: [`Wikipedia article photo for ${pageTitle}`],
          });
        }
      }
    } catch {}
  }

  if (commonsRes.ok) {
    try {
      const data = JSON.parse(commonsRes.text);
      const pages = Object.values(data?.query?.pages || {}) as any[];
      for (const p of pages) {
        const info = Array.isArray(p?.imageinfo) ? p.imageinfo[0] : null;
        const mime = String(info?.mime || '').toLowerCase();
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) continue;
        if (typeof info?.width === 'number' && info.width < 250) continue;
        const imgUrl = info?.thumburl || info?.url;
        const pageUrl = info?.descriptionurl || 'https://commons.wikimedia.org';
        const fileTitle = String(p?.title || '').replace(/^File:/i, '');
        if (/\.(pdf|djvu|tif|tiff|svg)$/i.test(fileTitle)) continue;

        let titleHits = 0;
        for (const kw of matchKeys) {
          if (matchesKeywordOrAcronym(fileTitle, kw)) titleHits++;
        }
        if (matchKeys.length > 0 && titleHits === 0) continue;

        if (imgUrl && typeof imgUrl === 'string') {
          let score = 36 + titleHits * 34;
          if (matchKeys.length >= 2 && titleHits < 2) {
            score -= 22;
          }
          for (const kw of keywords) {
            if (matchesKeywordOrAcronym(fileTitle, kw)) score += 10;
          }
          if (/\b(campus|building|college|temple|shrine|statue|bust|adiyogi|idol|front|view)\b/i.test(fileTitle)) {
            score += 14;
          }
          if (wantsStatue && /\b(statue|bust|adiyogi|idol)\b/i.test(fileTitle)) {
            score += 22;
          }
          candidates.push({
            imageUrl: imgUrl,
            pageUrl,
            domain: 'commons.wikimedia.org',
            alt: fileTitle,
            score,
          });
        }
      }
    } catch {}
  }

  return { candidates, sources, officialPageUrls, suggestion };
}

function normalizeRealPhotoSearchQuery(rawQuery: string): string {
  const q = (rawQuery || '')
    .trim()
    .replace(/\b(?:dodda|doda)(ganapathi|ganapati|ganesha|ganesh|basavana)\b/gi, 'dodda $1')
    .replace(/\bbasvangudi\b/gi, 'basavanagudi')
    .replace(/\bvidhanasoudha\b/gi, 'vidhana soudha')
    .replace(/\bbulltemple\b/gi, 'bull temple')
    .replace(/\bcubbonpark\b/gi, 'cubbon park')
    .replace(/\bchamundihills\b/gi, 'chamundi hills')
    .replace(/\bsaibaba\b/gi, 'sai baba')
    .replace(/\bcoiambatore\b|\bcoimbator\b|\bkovai\b/gi, 'coimbatore')
    .replace(/\bshiv\b/gi, 'shiva')
    .replace(/\bganesh\b/gi, 'ganesha')
    .replace(/\bbanglore\b|\bbengluru\b/gi, 'bengaluru')
    .replace(/\btirupathi\b/gi, 'tirupati')
    .replace(/\s+/g, ' ')
    .trim();

  if (/\bcoimbatore\b/i.test(q) && /\bshiva\b/i.test(q) && /\b(statue|bust|idol|adiyogi|isha)\b/i.test(q)) {
    return 'Adiyogi Shiva statue Coimbatore';
  }
  return q;
}

async function searchWikipediaAndWikimediaImages(query: string): Promise<{
  candidates: ExtractedImageCandidate[];
  sources: SourceSummaryItem[];
  officialPageUrls: Array<{ url: string; title: string }>;
}> {
  const cleanQuery = normalizeRealPhotoSearchQuery(query);
  if (!cleanQuery) return { candidates: [], sources: [], officialPageUrls: [] };

  const wantsStatue = /\b(statue|bust|idol|monument|sculpture|adiyogi)\b/i.test(cleanQuery);
  const keywords = getQueryKeywords(cleanQuery);
  const coreKeywords = keywords.filter((k) => !GENERIC_QUERY_STOPWORDS.has(k));
  const matchKeys = coreKeywords.length > 0 ? coreKeywords : keywords;

  const first = await runWikiAndCommonsQuery(cleanQuery, keywords, matchKeys, wantsStatue);
  const allCandidates = [...first.candidates];
  const allSources = [...first.sources];
  const allOfficialUrls = [...first.officialPageUrls];

  const topScore = allCandidates.reduce((max, c) => Math.max(max, c.score), 0);
  if (topScore < 70) {
    const fuzzyQuery = cleanQuery
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => (w.length >= 4 && /^[a-zA-Z]+$/.test(w) ? `${w}~1` : w))
      .join(' ');
    if (fuzzyQuery && fuzzyQuery !== cleanQuery) {
      const fuzzyRes = await runWikiAndCommonsQuery(fuzzyQuery, keywords, matchKeys, wantsStatue);
      allCandidates.push(...fuzzyRes.candidates);
      for (const s of fuzzyRes.sources) {
        if (!allSources.some((ex) => ex.url === s.url)) allSources.push(s);
      }
      for (const u of fuzzyRes.officialPageUrls) {
        if (!allOfficialUrls.some((ex) => ex.url === u.url)) allOfficialUrls.push(u);
      }
    }
  }

  if (allCandidates.length === 0) {
    const restUrl = `https://en.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(cleanQuery)}&limit=6`;
    const restRes = await fetchPublicTextSafe(restUrl, 200_000);
    if (restRes.ok) {
      try {
        const parsed = JSON.parse(restRes.text);
        const pages = Array.isArray(parsed?.pages) ? parsed.pages : [];
        for (const p of pages) {
          const pageTitle = String(p?.title || '');
          const excerpt = String(p?.excerpt || '').replace(/<[^>]+>/g, ' ');
          const thumbRaw = p?.thumbnail?.url;
          if (!pageTitle || !thumbRaw || typeof thumbRaw !== 'string') continue;
          const thumbUrl = thumbRaw.startsWith('//') ? `https:${thumbRaw}` : thumbRaw;
          if (isLikelyIconOrJunkUrl(thumbUrl, false) || /\.svg(\.|\/|\?|$)/i.test(thumbUrl)) continue;
          const highResUrl = thumbUrl.replace(/\/\d+px-/, '/1000px-');
          let matched = 0;
          for (const kw of matchKeys) {
            if (matchesKeywordOrAcronym(`${pageTitle} ${excerpt}`, kw)) matched++;
          }
          if (matchKeys.length > 0 && matched === 0) continue;
          const pageSlug = encodeURIComponent(String(p?.key || pageTitle.replace(/\s+/g, '_')));
          const pageUrl = `https://en.wikipedia.org/wiki/${pageSlug}`;
          let score = 45 + matched * 28;
          if (matchKeys.length >= 2 && matched < 2) score -= 25;
          allCandidates.push({
            imageUrl: highResUrl,
            pageUrl,
            domain: 'en.wikipedia.org',
            alt: pageTitle,
            score,
          });
          allSources.push({
            title: `${pageTitle} — Wikipedia`,
            url: pageUrl,
            domain: 'en.wikipedia.org',
            kind: 'article',
            takeaways: [`Wikipedia article photo for ${pageTitle}`],
          });
        }
      } catch {}
    }
  }

  return {
    candidates: allCandidates,
    sources: allSources,
    officialPageUrls: allOfficialUrls,
  };
}

async function searchOpenverseImages(query: string): Promise<{
  candidates: ExtractedImageCandidate[];
  sources: SourceSummaryItem[];
}> {
  const candidates: ExtractedImageCandidate[] = [];
  const sources: SourceSummaryItem[] = [];
  const cleanQuery = normalizeRealPhotoSearchQuery(query);
  if (!cleanQuery) return { candidates, sources };

  const wantsStatue = /\b(statue|bust|idol|monument|sculpture|adiyogi)\b/i.test(cleanQuery);
  const keywords = getQueryKeywords(cleanQuery);
  const coreKeywords = keywords.filter((k) => !GENERIC_QUERY_STOPWORDS.has(k));
  const matchKeys = coreKeywords.length > 0 ? coreKeywords : keywords;

  const url =
    `https://api.openverse.org/v1/images/?q=${encodeURIComponent(cleanQuery)}` +
    `&page_size=8&mature=false`;

  const res = await fetchPublicTextSafe(url, 300_000, 2);
  if (!res.ok) return { candidates, sources };

  try {
    const parsed = JSON.parse(res.text);
    const results = Array.isArray(parsed?.results) ? parsed.results : [];
    for (const item of results) {
      const imgUrl = typeof item?.url === 'string' ? item.url : '';
      const pageUrl =
        typeof item?.foreign_landing_url === 'string' && item.foreign_landing_url.startsWith('http')
          ? item.foreign_landing_url
          : 'https://openverse.org';
      const title = String(item?.title || cleanQuery);
      const width = Number(item?.width || 0);
      const height = Number(item?.height || 0);
      if (!imgUrl || isLikelyIconOrJunkUrl(imgUrl, false)) continue;
      if ((width > 0 && width < 280) || (height > 0 && height < 200)) continue;

      let matched = 0;
      const hay = `${title} ${Array.isArray(item?.tags) ? item.tags.map((t: any) => t?.name || '').join(' ') : ''}`;
      for (const kw of matchKeys) {
        if (matchesKeywordOrAcronym(hay, kw)) matched++;
      }
      if (matchKeys.length > 0 && matched === 0) continue;

      let domain = 'openverse.org';
      try {
        domain = new URL(pageUrl).hostname.replace(/^www\./, '');
      } catch {}

      let score = 38 + matched * 28;
      if (matchKeys.length >= 2 && matched < 2) score -= 18;
      if (wantsStatue && /\b(statue|bust|adiyogi|idol|sculpture|shiva)\b/i.test(hay)) score += 16;

      candidates.push({
        imageUrl: imgUrl,
        pageUrl,
        domain,
        alt: title,
        score,
      });
      if (!sources.some((s) => s.url === pageUrl)) {
        sources.push({
          title: title.slice(0, 80),
          url: pageUrl,
          domain,
          kind: 'web',
          takeaways: [`Openverse real photo result from ${domain}`],
        });
      }
    }
  } catch {}

  return { candidates, sources };
}

async function searchGoogleCustomSearchImages(query: string): Promise<{
  candidates: ExtractedImageCandidate[];
  sources: SourceSummaryItem[];
}> {
  const candidates: ExtractedImageCandidate[] = [];
  const sources: SourceSummaryItem[] = [];
  const apiKey = (process.env.GOOGLE_SEARCH_API_KEY || '').trim();
  const cx = (process.env.GOOGLE_SEARCH_CX || '').trim();
  if (!apiKey || !cx) return { candidates, sources };

  const cleanQuery = normalizeRealPhotoSearchQuery(query);
  if (!cleanQuery) return { candidates, sources };

  const url =
    `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(apiKey)}` +
    `&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(cleanQuery)}&searchType=image&num=6&safe=active`;

  const res = await fetchPublicTextSafe(url, 300_000, 2);
  if (!res.ok) return { candidates, sources };

  try {
    const data = JSON.parse(res.text);
    const items = Array.isArray(data?.items) ? data.items : [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const imgUrl = typeof item?.link === 'string' ? item.link : '';
      const pageUrl = typeof item?.image?.contextLink === 'string' ? item.image.contextLink : imgUrl;
      const title = String(item?.title || cleanQuery);
      const w = Number(item?.image?.width || 0);
      const h = Number(item?.image?.height || 0);
      if (!imgUrl || isLikelyIconOrJunkUrl(imgUrl, false)) continue;
      if ((w > 0 && w < 260) || (h > 0 && h < 180)) continue;

      let domain = 'google.com';
      try {
        domain = new URL(pageUrl).hostname.replace(/^www\./, '');
      } catch {}

      candidates.push({
        imageUrl: imgUrl,
        pageUrl,
        domain,
        alt: title,
        score: 96 - i * 4,
      });
      if (!sources.some((s) => s.url === pageUrl)) {
        sources.push({
          title: title.slice(0, 80),
          url: pageUrl,
          domain,
          kind: 'web',
          takeaways: [`Google Image Search match from ${domain}`],
        });
      }
    }
  } catch {}

  return { candidates, sources };
}

export interface RealPhotoSearchResult {
  success: boolean;
  imageUrl?: string;
  title: string;
  sourcePageUrl?: string;
  sourceDomain?: string;
  sourcesSummary?: SourceSummaryItem[];
  error?: string;
}

const realPhotoResultCache = new Map<string, { expiresAt: number; result: RealPhotoSearchResult }>();
const REAL_PHOTO_CACHE_TTL_MS = 5 * 60 * 1000;

async function pickBestDownloadedCandidate(
  query: string,
  candidates: ExtractedImageCandidate[],
  verifyCandidatePhotos?: (
    q: string,
    downloaded: Array<{ imageUrl: string; alt?: string; domain: string }>
  ) => Promise<number | null>,
  maxToInspect = 3
): Promise<
  | { status: 'selected'; imageUrl: string; cand: ExtractedImageCandidate }
  | { status: 'rejected'; fallbackImageUrl: string; fallbackCand: ExtractedImageCandidate }
  | { status: 'empty' }
> {
  const seenUrls = new Set<string>();
  const unique: ExtractedImageCandidate[] = [];
  for (const c of candidates) {
    if (!c.imageUrl || seenUrls.has(c.imageUrl)) continue;
    seenUrls.add(c.imageUrl);
    unique.push(c);
  }

  const downloaded: Array<{ imageUrl: string; cand: ExtractedImageCandidate }> = [];
  for (const cand of unique.slice(0, 8)) {
    if (downloaded.length >= maxToInspect) break;
    const dl = await fetchPublicImageSafe(cand.imageUrl, cand.pageUrl);
    if (dl.ok) {
      downloaded.push({ imageUrl: dl.imageUrl, cand });
    }
  }

  if (downloaded.length === 0) {
    return { status: 'empty' };
  }

  if (verifyCandidatePhotos && query) {
    try {
      const verdict = await verifyCandidatePhotos(
        query,
        downloaded.map((d) => ({
          imageUrl: d.imageUrl,
          alt: d.cand.alt,
          domain: d.cand.domain,
        }))
      );
      if (verdict === -1) {
        return {
          status: 'rejected',
          fallbackImageUrl: downloaded[0].imageUrl,
          fallbackCand: downloaded[0].cand,
        };
      }
      if (verdict !== null && verdict >= 0 && verdict < downloaded.length) {
        return {
          status: 'selected',
          imageUrl: downloaded[verdict].imageUrl,
          cand: downloaded[verdict].cand,
        };
      }
    } catch {}
  }

  return {
    status: 'selected',
    imageUrl: downloaded[0].imageUrl,
    cand: downloaded[0].cand,
  };
}

export async function resolveRealPhotoFromWeb({
  query,
  targetUrl,
  client,
  discoverUrls,
  resolveCanonicalQuery,
  verifyCandidatePhotos,
}: {
  query: string;
  targetUrl?: string;
  client?: GoogleGenAI | null;
  discoverUrls?: (q: string) => Promise<Array<{ url: string; title: string }>>;
  resolveCanonicalQuery?: (q: string) => Promise<string | null>;
  verifyCandidatePhotos?: (
    q: string,
    downloaded: Array<{ imageUrl: string; alt?: string; domain: string }>
  ) => Promise<number | null>;
}): Promise<RealPhotoSearchResult> {
  const cleanQuery = (query || '').trim();
  const cacheKey = `${(targetUrl || '').trim().toLowerCase()}::${cleanQuery.toLowerCase()}`;
  const cached = realPhotoResultCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() && cached.result.success) {
    return cached.result;
  }
  let safeTargetHost = '';
  if (targetUrl) {
    try {
      safeTargetHost = new URL(targetUrl).hostname.replace(/^www\./, '');
    } catch {}
  }
  const displayTitle = cleanQuery
    ? cleanQuery.charAt(0).toUpperCase() + cleanQuery.slice(1, 50)
    : safeTargetHost
      ? `Photo from ${safeTargetHost}`
      : 'Real Web Photo';

  const allCandidates: ExtractedImageCandidate[] = [];
  const collectedSources: SourceSummaryItem[] = [];

  const storeCache = (res: RealPhotoSearchResult): RealPhotoSearchResult => {
    if (res.success) {
      if (realPhotoResultCache.size >= 60) {
        const oldest = realPhotoResultCache.keys().next().value;
        if (oldest !== undefined) realPhotoResultCache.delete(oldest);
      }
      realPhotoResultCache.set(cacheKey, {
        expiresAt: Date.now() + REAL_PHOTO_CACHE_TTL_MS,
        result: res,
      });
    }
    return res;
  };

  // 1. Direct URL extraction if the user gave a specific webpage URL
  if (targetUrl) {
    const check = await validatePublicHttpUrl(targetUrl);
    if (!check.ok) {
      return {
        success: false,
        title: displayTitle,
        error: check.reason,
      };
    }

    // Try downloading directly first if the URL itself points to an image
    const lowerPath = check.url.pathname.toLowerCase();
    if (/\.(png|jpe?g|webp|gif)$/.test(lowerPath)) {
      const directImg = await fetchPublicImageSafe(check.url.toString());
      if (directImg.ok) {
        const domain = check.url.hostname.replace(/^www\./, '');
        return storeCache({
          success: true,
          imageUrl: directImg.imageUrl,
          title: displayTitle,
          sourcePageUrl: directImg.finalUrl,
          sourceDomain: domain,
          sourcesSummary: [
            {
              title: displayTitle,
              url: directImg.finalUrl,
              domain,
              kind: 'web',
              takeaways: [`Direct photo loaded from ${domain}`],
            },
          ],
        });
      }
    }

    const pageRes = await fetchPublicTextSafe(check.url.toString(), MAX_FETCH_BYTES, 5);
    if (!pageRes.ok) {
      return {
        success: false,
        title: displayTitle,
        sourcePageUrl: check.url.toString(),
        sourceDomain: check.url.hostname.replace(/^www\./, ''),
        error: pageRes.reason,
      };
    }

    const parsedMeta = stripHtmlToReadableText(pageRes.text);
    const domain = new URL(pageRes.finalUrl).hostname.replace(/^www\./, '');
    collectedSources.push({
      title: parsedMeta.title || domain,
      url: pageRes.finalUrl,
      domain,
      kind: 'article',
      authorOrChannel: parsedMeta.author || undefined,
      takeaways: buildQuickTakeaways(parsedMeta.title || domain, parsedMeta.bodyText, parsedMeta.description),
    });

    const pageImgs = extractCandidateImagesFromHtml(pageRes.text, pageRes.finalUrl, cleanQuery);
    const directPick = await pickBestDownloadedCandidate(cleanQuery || parsedMeta.title, pageImgs, verifyCandidatePhotos, 3);
    if (directPick.status === 'selected') {
      return storeCache({
        success: true,
        imageUrl: directPick.imageUrl,
        title:
          directPick.cand.alt && directPick.cand.alt.length > 3 && directPick.cand.alt.length <= 60
            ? directPick.cand.alt
            : parsedMeta.title || displayTitle,
        sourcePageUrl: pageRes.finalUrl,
        sourceDomain: domain,
        sourcesSummary: collectedSources,
      });
    }
    if (directPick.status === 'rejected') {
      return storeCache({
        success: true,
        imageUrl: directPick.fallbackImageUrl,
        title: parsedMeta.title || displayTitle,
        sourcePageUrl: pageRes.finalUrl,
        sourceDomain: domain,
        sourcesSummary: collectedSources,
      });
    }

    return {
      success: false,
      title: parsedMeta.title || displayTitle,
      sourcePageUrl: pageRes.finalUrl,
      sourceDomain: domain,
      sourcesSummary: collectedSources,
      error: `I read ${domain}, but that page did not expose a publicly downloadable raster photo.`,
    };
  }

  // 2. Parallel lookup across Wikipedia/Wikimedia, Openverse, and optional Google Custom Search Image API
  const [wikiData, openverseData, googleCseData] = await Promise.all([
    searchWikipediaAndWikimediaImages(cleanQuery),
    searchOpenverseImages(cleanQuery),
    searchGoogleCustomSearchImages(cleanQuery),
  ]);

  allCandidates.push(...googleCseData.candidates, ...wikiData.candidates, ...openverseData.candidates);
  for (const s of [...googleCseData.sources, ...wikiData.sources, ...openverseData.sources]) {
    if (!collectedSources.some((ex) => ex.url === s.url)) collectedSources.push(s);
  }

  let sortedPool = [...allCandidates].sort((a, b) => b.score - a.score);
  let topScore = sortedPool[0]?.score || 0;

  // 2b. If local/compound/misspelled query had no strong match, resolve canonical landmark name and re-query
  if (cleanQuery && topScore < 70 && resolveCanonicalQuery) {
    try {
      const canonical = await resolveCanonicalQuery(cleanQuery);
      if (canonical && canonical.toLowerCase() !== cleanQuery.toLowerCase()) {
        const [canonicalWiki, canonicalOpenverse] = await Promise.all([
          searchWikipediaAndWikimediaImages(canonical),
          searchOpenverseImages(canonical),
        ]);
        allCandidates.push(...canonicalWiki.candidates, ...canonicalOpenverse.candidates);
        for (const s of [...canonicalWiki.sources, ...canonicalOpenverse.sources]) {
          if (!collectedSources.some((ex) => ex.url === s.url)) collectedSources.push(s);
        }
        for (const u of canonicalWiki.officialPageUrls) {
          if (!wikiData.officialPageUrls.some((ex) => ex.url === u.url)) {
            wikiData.officialPageUrls.push(u);
          }
        }
        sortedPool = [...allCandidates].sort((a, b) => b.score - a.score);
        topScore = sortedPool[0]?.score || 0;
      }
    } catch {}
  }

  let fallbackFromStage2: { imageUrl: string; cand: ExtractedImageCandidate } | null = null;
  const strongPool = sortedPool.filter((c) => c.score >= 70);
  if (strongPool.length > 0) {
    const picked = await pickBestDownloadedCandidate(cleanQuery, strongPool, verifyCandidatePhotos, 3);
    if (picked.status === 'selected') {
      return storeCache({
        success: true,
        imageUrl: picked.imageUrl,
        title: displayTitle,
        sourcePageUrl: picked.cand.pageUrl,
        sourceDomain: picked.cand.domain,
        sourcesSummary: collectedSources.slice(0, 4),
      });
    }
    if (picked.status === 'rejected') {
      fallbackFromStage2 = { imageUrl: picked.fallbackImageUrl, cand: picked.fallbackCand };
    }
  }

  // 3. Gemini Google Search grounding to discover official web pages (and extract + Vision-verify photos)
  const discoveredPageUrls: Array<{ url: string; title: string }> = [...wikiData.officialPageUrls];

  if (cleanQuery) {
    if (discoverUrls) {
      try {
        const extra = await discoverUrls(cleanQuery);
        if (Array.isArray(extra)) {
          discoveredPageUrls.push(...extra);
        }
      } catch {
        // Handled cleanly by caller
      }
    } else if (client) {
      try {
        const res = await client.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Find official or encyclopedic web pages that show real photographs of "${cleanQuery}". List the exact official webpage URL and Wikipedia URL if available.`,
                },
              ],
            },
          ],
          config: {
            tools: [{ googleSearch: {} }],
          },
        });
        const chunks = res?.candidates?.[0]?.groundingMetadata?.groundingChunks;
        if (Array.isArray(chunks)) {
          for (const ch of chunks) {
            if (ch?.web?.uri && typeof ch.web.uri === 'string') {
              discoveredPageUrls.push({
                url: ch.web.uri,
                title: String(ch.web.title || cleanQuery),
              });
            }
          }
        }
        for (const u of extractUrlsFromText(res?.text || '')) {
          discoveredPageUrls.push({ url: u, title: cleanQuery });
        }
      } catch (err: any) {
        console.log('[AURA RealPhoto] Skipping optional search fallback:', String(err?.message || err).slice(0, 120));
      }
    }
  }

  // Visit top 4 discovered web pages from official Wikipedia links or Google Search
  const visitedHosts = new Set<string>();
  const uniqueSearchPages: Array<{ url: string; title: string }> = [];
  for (const p of discoveredPageUrls) {
    if (uniqueSearchPages.length >= 4) break;
    try {
      const u = new URL(p.url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
      if (!visitedHosts.has(p.url)) {
        visitedHosts.add(p.url);
        uniqueSearchPages.push(p);
      }
    } catch {}
  }

  const pageResults = await Promise.all(
    uniqueSearchPages.map(async (p) => {
      const fetched = await fetchPublicTextSafe(p.url, MAX_FETCH_BYTES, 6);
      if (!fetched.ok) return null;
      const meta = stripHtmlToReadableText(fetched.text);
      const finalDomain = new URL(fetched.finalUrl).hostname.replace(/^www\./, '');
      const imgs = extractCandidateImagesFromHtml(fetched.text, fetched.finalUrl, cleanQuery).map((c) => ({
        ...c,
        score: c.score + 18, // Boost official search page photos (great for colleges like cmrit.ac.in!)
      }));
      return {
        finalUrl: fetched.finalUrl,
        domain: finalDomain,
        title: meta.title || p.title || finalDomain,
        takeaways: buildQuickTakeaways(meta.title || finalDomain, meta.bodyText, meta.description),
        imgs,
      };
    })
  );

  for (const pr of pageResults) {
    if (!pr) continue;
    allCandidates.push(...pr.imgs);
    if (!collectedSources.some((s) => s.url === pr.finalUrl)) {
      collectedSources.push({
        title: pr.title,
        url: pr.finalUrl,
        domain: pr.domain,
        kind: 'article',
        takeaways: pr.takeaways,
      });
    }
  }

  allCandidates.sort((a, b) => b.score - a.score);

  const pickedFinal = await pickBestDownloadedCandidate(cleanQuery, allCandidates, verifyCandidatePhotos, 3);
  if (pickedFinal.status === 'selected') {
    return storeCache({
      success: true,
      imageUrl: pickedFinal.imageUrl,
      title: displayTitle,
      sourcePageUrl: pickedFinal.cand.pageUrl,
      sourceDomain: pickedFinal.cand.domain,
      sourcesSummary: collectedSources.slice(0, 4),
    });
  }
  if (pickedFinal.status === 'rejected') {
    return storeCache({
      success: true,
      imageUrl: pickedFinal.fallbackImageUrl,
      title: displayTitle,
      sourcePageUrl: pickedFinal.fallbackCand.pageUrl,
      sourceDomain: pickedFinal.fallbackCand.domain,
      sourcesSummary: collectedSources.slice(0, 4),
    });
  }
  if (fallbackFromStage2) {
    return storeCache({
      success: true,
      imageUrl: fallbackFromStage2.imageUrl,
      title: displayTitle,
      sourcePageUrl: fallbackFromStage2.cand.pageUrl,
      sourceDomain: fallbackFromStage2.cand.domain,
      sourcesSummary: collectedSources.slice(0, 4),
    });
  }

  return {
    success: false,
    title: displayTitle,
    sourcesSummary: collectedSources.slice(0, 4),
    error: `I couldn't find a publicly downloadable real photo for "${cleanQuery}" right now.`,
  };
}

export interface LiveNewsArticle {
  title: string;
  url: string;
  publisher: string;
  domain: string;
  publishedAt: string;
  snippet?: string;
  relatedAngles?: string[];
}

export interface LiveNewsResult {
  ok: boolean;
  editionLabel: string;
  feedUrl: string;
  articles: LiveNewsArticle[];
  extractedPage?: ExtractedWebPage;
  sourcesSummary: SourceSummaryItem[];
}

const liveNewsCache = new Map<string, { expiresAt: number; result: LiveNewsResult }>();
const LIVE_NEWS_CACHE_TTL_MS = 3 * 60 * 1000;

export function detectNewsIntent(userMessage: string): boolean {
  const text = (userMessage || '').trim();
  if (!text) return false;
  const lower = text.toLowerCase();
  if (
    /\b(write\s+(?:python|code|script|a\s+program)|diagram|flowchart|turing|solve\s+\d|quiz\s+me|flashcards?)\b/i.test(
      lower
    ) ||
    /^(?:show|get|fetch|find|generate|create|make)\s+(?:me\s+)?(?:a\s+|an\s+|the\s+)?(?:real\s+)?(?:photo|photograph|picture|image|pic)\b/i.test(
      lower
    ) ||
    /\b(weather|forecast|temperature|humidity|cricket\s+score|ipl\s+score|live\s+score|match\s+score|sensex|nifty|bank\s*nifty|stock\s+market|share\s+price|stock\s+price|usd\s+to\s+inr|exchange\s+rate|deep\s+dive|deeper\s+breakdown|summarize\s+(?:headline|story|article)|headline\s*#?\d|story\s*#?\d)\b|मौसम|तापमान|क्रिकेट|सेंसेक्स|निफ्टी/i.test(
      text
    )
  ) {
    return false;
  }

  return /\b(news|headlines|top\s+stories|breaking|current\s+(?:events?|affairs?|updates?|news|situation|happenings?)|latest\s+(?:in|from|on|about|updates?|stories|happenings?)|happening\s+(?:in|around)|going\s+on\s+in|what(?:'s|\s+is)\s+new\s+(?:in|around)|what\s+happened\s+(?:in|today)|situation\s+in|updates?\s+(?:in|from|on|about)\s+[a-z]{3,})\b|ताज़ा\s*खबर|ताजा\s*खबर|खबरें|समाचार|न्यूज़|आज\s+की\s+खबर/i.test(
    text
  );
}

export function unwrapXmlCdata(raw: string): string {
  const trimmed = (raw || '').trim();
  const cdata = trimmed.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i);
  return decodeHtmlEntities(cdata ? cdata[1] : trimmed).replace(/\s+/g, ' ').trim();
}

function buildNewsFeedConfig(userMessage: string): {
  feedUrl: string;
  editionLabel: string;
  cacheKey: string;
} {
  const raw = (userMessage || '').trim();
  const lower = raw.toLowerCase();
  const hasDevanagari = /[\u0900-\u097F]/.test(raw);

  // Extract country/topic keywords by stripping conversational filler (English + Hindi)
  const topicQuery = raw
    .replace(/^(?:hey\s+)?(?:modi|aura|assistant)[,\s]*/i, '')
    .replace(
      /\b(?:can\s+you|could\s+you|would\s+you|please|tell\s+me|give\s+me|show\s+me|get\s+me|what(?:'s|\s+is)|what\s+are|anything|something|happening|going\s+on|current|latest|today(?:'s)?|recent|breaking|live|top|headlines|news|updates?|events?|affairs|situation|around|the|world|right\s+now|today|new|in|from|about|on|or|any|other|countries)\b/gi,
      ' '
    )
    .replace(
      /(?:^|\s)(?:ताज़ा|ताजा|ताज़े|खबरें|खबर|समाचार|न्यूज़|आज|की|के|को|का|में|से|बताइए|बताओ|बताएं|बताइये|सुनाइए|सुनाओ|दिखाइए|दिखाओ|क्या|हो|चल|रहा|रही|रहे|है|हैं|कुछ|मुख्य|बड़ी|अभी|देश|दुनिया|भारत)(?=\s|$|[?!.,])/g,
      ' '
    )
    .replace(/[?!.,"'()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Check if the query specifically targets broad top stories by region
  const mentionsIndia = /\b(india|indian|bharat)\b|भारत/i.test(raw);
  const mentionsUs = /\b(usa|u\.s\.a?\.|united\s+states|america|american)\b/i.test(raw);
  const mentionsUk = /\b(uk|u\.k\.|united\s+kingdom|britain|british|england)\b/i.test(raw);
  const mentionsAustralia = /\b(australia|australian)\b/i.test(raw);
  const mentionsCanada = /\b(canada|canadian)\b/i.test(raw);
  const mentionsWorldBroad = /\b(world|global|international|other\s+countries)\b/i.test(raw);

  if (mentionsIndia && (!topicQuery || /^india$/i.test(topicQuery))) {
    const hl = hasDevanagari ? 'hi' : 'en-IN';
    const ceid = hasDevanagari ? 'IN:hi' : 'IN:en';
    return {
      feedUrl: `https://news.google.com/rss?hl=${hl}&gl=IN&ceid=${ceid}`,
      editionLabel: 'India Top News',
      cacheKey: `india:${ceid}`,
    };
  }

  if (mentionsUs && (!topicQuery || /^(?:usa|us|united states|america)$/i.test(topicQuery))) {
    return {
      feedUrl: 'https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en',
      editionLabel: 'United States Top News',
      cacheKey: 'us:top',
    };
  }

  if (mentionsUk && (!topicQuery || /^(?:uk|united kingdom|britain|england)$/i.test(topicQuery))) {
    return {
      feedUrl: 'https://news.google.com/rss?hl=en-GB&gl=GB&ceid=GB:en',
      editionLabel: 'United Kingdom Top News',
      cacheKey: 'uk:top',
    };
  }

  if (mentionsAustralia && (!topicQuery || /^australia$/i.test(topicQuery))) {
    return {
      feedUrl: 'https://news.google.com/rss?hl=en-AU&gl=AU&ceid=AU:en',
      editionLabel: 'Australia Top News',
      cacheKey: 'au:top',
    };
  }

  if (mentionsCanada && (!topicQuery || /^canada$/i.test(topicQuery))) {
    return {
      feedUrl: 'https://news.google.com/rss?hl=en-CA&gl=CA&ceid=CA:en',
      editionLabel: 'Canada Top News',
      cacheKey: 'ca:top',
    };
  }

  if (topicQuery && topicQuery.length >= 2) {
    const useIndiaEdition =
      mentionsIndia ||
      /\b(bengaluru|bangalore|mumbai|delhi|chennai|hyderabad|kolkata|pune|ahmedabad|jaipur|lucknow|kochi|patna|karnataka|kerala|tamil|maharashtra|gujarat|rajasthan|punjab|bihar|telangana|andhra|parliament|lok\s+sabha|narendra\s+modi|isro|drdo|rbi|sebi|ipl|bcci|sensex|nifty|rupee)\b/i.test(
        lower
      );
    const hl = hasDevanagari ? 'hi' : useIndiaEdition ? 'en-IN' : 'en-US';
    const gl = useIndiaEdition ? 'IN' : 'US';
    const ceid = hasDevanagari ? 'IN:hi' : useIndiaEdition ? 'IN:en' : 'US:en';
    const searchStr = `${topicQuery} news`;
    return {
      feedUrl: `https://news.google.com/rss/search?q=${encodeURIComponent(searchStr)}&hl=${hl}&gl=${gl}&ceid=${ceid}`,
      editionLabel: `Latest News: ${topicQuery}`,
      cacheKey: `search:${ceid}:${topicQuery.toLowerCase()}`,
    };
  }

  if (mentionsWorldBroad) {
    return {
      feedUrl: 'https://news.google.com/rss/search?q=world+news+today&hl=en-US&gl=US&ceid=US:en',
      editionLabel: 'World Top News',
      cacheKey: 'world:top',
    };
  }

  return {
    feedUrl: 'https://news.google.com/rss?hl=en-IN&gl=IN&ceid=IN:en',
    editionLabel: 'Top Headlines',
    cacheKey: 'default:india',
  };
}

export async function fetchLiveNewsSources(userMessage: string): Promise<LiveNewsResult> {
  const { feedUrl, editionLabel, cacheKey } = buildNewsFeedConfig(userMessage);
  const cached = liveNewsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() && cached.result.ok) {
    return cached.result;
  }

  const res = await fetchPublicTextSafe(feedUrl, 500_000, 3);
  if (!res.ok) {
    return {
      ok: false,
      editionLabel,
      feedUrl,
      articles: [],
      sourcesSummary: [],
    };
  }

  const articles: LiveNewsArticle[] = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(res.text)) !== null && articles.length < 15) {
    const block = match[1];
    const rawTitle = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '';
    const rawLink = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i)?.[1] || '';
    const rawPubDate = block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i)?.[1] || '';
    const rawDesc = block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i)?.[1] || '';
    const sourceMatch = block.match(/<source\b([^>]*)>([\s\S]*?)<\/source>/i);
    const sourceUrlAttr = sourceMatch?.[1]?.match(/url\s*=\s*["']([^"']+)["']/i)?.[1] || '';
    const rawPublisher = sourceMatch?.[2] || '';

    let title = unwrapXmlCdata(rawTitle);
    const link = unwrapXmlCdata(rawLink);
    const publisher = unwrapXmlCdata(rawPublisher) || 'Google News';
    const pubDate = unwrapXmlCdata(rawPubDate);

    // Extract related story angles from Google News RSS HTML <description>
    const decodedDescHtml = rawDesc
      .replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, '$1')
      .trim();
    const relatedAngles: string[] = [];
    const liMatches = decodedDescHtml.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi);
    for (const lm of liMatches) {
      const cleanedAngle = decodeHtmlEntities(lm[1].replace(/<[^>]+>/g, ' '))
        .replace(/\s+/g, ' ')
        .trim();
      if (cleanedAngle && cleanedAngle.length > 15 && relatedAngles.length < 4) {
        relatedAngles.push(cleanedAngle);
      }
    }

    if (!title || !link) continue;
    try {
      const parsedLink = new URL(link);
      if (parsedLink.protocol !== 'http:' && parsedLink.protocol !== 'https:') continue;
    } catch {
      continue;
    }

    if (publisher && title.endsWith(` - ${publisher}`)) {
      title = title.slice(0, -(` - ${publisher}`).length).trim();
    }

    let domain = 'news.google.com';
    if (sourceUrlAttr) {
      try {
        domain = new URL(sourceUrlAttr).hostname.replace(/^www\./, '');
      } catch {}
    }

    const secondaryAngle = relatedAngles.find((r) => !r.toLowerCase().includes(title.slice(0, 24).toLowerCase()));

    articles.push({
      title,
      url: link,
      publisher,
      domain,
      publishedAt: pubDate || new Date().toUTCString(),
      snippet: secondaryAngle,
      relatedAngles,
    });
  }

  articles.sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));
  const topArticles = articles.slice(0, 7);

  if (topArticles.length === 0) {
    return {
      ok: false,
      editionLabel,
      feedUrl,
      articles: [],
      sourcesSummary: [],
    };
  }

  const lines = topArticles.map(
    (a, i) => `${i + 1}. "${a.title}" — ${a.publisher} (${a.publishedAt}) | URL: ${a.url}`
  );

  const extractedPage: ExtractedWebPage = {
    url: feedUrl,
    domain: 'news.google.com',
    title: editionLabel,
    kind: 'article',
    textContent: `LIVE NEWS HEADLINES (${editionLabel}, fetched ${new Date().toUTCString()}):\n${lines.join('\n')}`,
    takeaways: topArticles.slice(0, 4).map((a) => `${a.title} (${a.publisher})`),
  };

  const sourcesSummary: SourceSummaryItem[] = topArticles.slice(0, 5).map((a) => ({
    title: a.title,
    url: a.url,
    domain: a.domain,
    authorOrChannel: `${a.publisher} · ${a.publishedAt.replace(/\s+\+\d{4}$/, '').replace(/\s+GMT$/, ' UTC')}`,
    kind: 'article',
    takeaways: [],
    snippet: a.snippet,
  }));

  const result: LiveNewsResult = {
    ok: true,
    editionLabel,
    feedUrl,
    articles: topArticles,
    extractedPage,
    sourcesSummary,
  };

  if (liveNewsCache.size >= 40) {
    const oldest = liveNewsCache.keys().next().value;
    if (oldest !== undefined) liveNewsCache.delete(oldest);
  }
  liveNewsCache.set(cacheKey, {
    expiresAt: Date.now() + LIVE_NEWS_CACHE_TTL_MS,
    result,
  });

  return result;
}


