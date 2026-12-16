import type {
  CricketMatchItem,
  CricketWidgetData,
  MarketQuoteItem,
  MarketWidgetData,
  SourceSummaryItem,
  WeatherForecastDay,
  WeatherWidgetData,
} from '../src/types.ts';
import {
  extractUrlsFromText,
  fetchPublicTextSafe,
  fetchWebOrYouTubeSummarySource,
  unwrapXmlCdata,
  validatePublicHttpUrl,
  type ExtractedWebPage,
  type LiveNewsArticle,
} from './webReader.ts';

export interface NewsDeepDiveResult {
  ok: boolean;
  articleTitle: string;
  publisher: string;
  publishedAt: string;
  articleUrl: string;
  resolvedDirectUrl?: string;
  summaryPoints: string[];
  relatedAngles: string[];
  extractedPage?: ExtractedWebPage;
  sourcesSummary: SourceSummaryItem[];
}

export interface LiveWeatherResult {
  ok: boolean;
  weatherData?: WeatherWidgetData;
  extractedPage?: ExtractedWebPage;
  sourcesSummary: SourceSummaryItem[];
  error?: string;
}

export interface LiveCricketResult {
  ok: boolean;
  cricketData?: CricketWidgetData;
  extractedPage?: ExtractedWebPage;
  sourcesSummary: SourceSummaryItem[];
  error?: string;
}

export interface LiveMarketResult {
  ok: boolean;
  marketData?: MarketWidgetData;
  extractedPage?: ExtractedWebPage;
  sourcesSummary: SourceSummaryItem[];
  error?: string;
}

// ============================================================================
// 1. INTERACTIVE NEWS DEEP-DIVE ENGINE
// ============================================================================

const ORDINAL_MAP: Record<string, number> = {
  '1': 1,
  first: 1,
  '1st': 1,
  one: 1,
  पहली: 1,
  पहला: 1,
  '2': 2,
  second: 2,
  '2nd': 2,
  two: 2,
  दूसरी: 2,
  दूसरा: 2,
  '3': 3,
  third: 3,
  '3rd': 3,
  three: 3,
  तीसरी: 3,
  तीसरा: 3,
  '4': 4,
  fourth: 4,
  '4th': 4,
  four: 4,
  चौथी: 4,
  चौथा: 4,
  '5': 5,
  fifth: 5,
  '5th': 5,
  five: 5,
  पांचवी: 5,
  पाँचवी: 5,
};

function parseRequestedNewsIndex(userMessage: string): number | null {
  const text = (userMessage || '').trim();
  const patterns = [
    /\b(?:headline|story|article|news|item|number|no\.?)\s*#?\s*(1|2|3|4|5|6|first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th|one|two|three|four|five)\b/i,
    /\b(1st|2nd|3rd|4th|5th|first|second|third|fourth|fifth)\s+(?:headline|story|article|news|item|one)\b/i,
    /(पहली|पहला|दूसरी|दूसरा|तीसरी|तीसरा|चौथी|चौथा|पांचवी|पाँचवी)\s*(?:खबर|समाचार|स्टोरी|हेडलाइन)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) {
      const idx = ORDINAL_MAP[m[1].toLowerCase()];
      if (idx) return idx;
    }
  }
  return null;
}

export function detectNewsDeepDiveIntent(
  userMessage: string,
  hasCachedNewsArticles: boolean
): boolean {
  const text = (userMessage || '').trim();
  if (!text) return false;

  // Explicit button click format from SourceSummaryCard ("Give me a deeper breakdown of key takeaways from ...")
  if (/^give me a deeper breakdown of key takeaways from\s+/i.test(text)) {
    return true;
  }

  const hasDeepDiveVerb =
    /\b(deep\s*dive|deeper\s+breakdown|summarize|summary\s+of|explain|tell\s+me\s+more\s+about|more\s+(?:details|info|information)\s+(?:on|about)|read\s+(?:full\s+)?|elaborate\s+on|break\s+down|details?\s+(?:of|on|about))\b|विस्तार\s+से|सारांश|पूरी\s+खबर|और\s+बताएं/i.test(
      text
    );

  const requestedIdx = parseRequestedNewsIndex(text);
  if (hasCachedNewsArticles && requestedIdx !== null) {
    return true;
  }

  if (
    hasCachedNewsArticles &&
    hasDeepDiveVerb &&
    /\b(headline|story|article|that\s+news|this\s+news|this\s+story|last\s+one|first\s+one|second\s+one|third\s+one)\b|खबर|समाचार/i.test(
      text
    )
  ) {
    return true;
  }

  return false;
}

function tokenizeWords(s: string): string[] {
  return (s || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);
}

function resolveTargetNewsArticle(
  userMessage: string,
  articles: Array<LiveNewsArticle & { index?: number }>
): (LiveNewsArticle & { index?: number }) | null {
  if (!articles || articles.length === 0) return null;

  const requestedIdx = parseRequestedNewsIndex(userMessage);
  if (requestedIdx && requestedIdx >= 1 && requestedIdx <= articles.length) {
    return articles[requestedIdx - 1];
  }

  // Strip SourceSummaryCard prefix if present
  const cleanedTarget = userMessage
    .replace(/^give me a deeper breakdown of key takeaways from\s+/i, '')
    .trim();

  const urls = extractUrlsFromText(cleanedTarget);
  if (urls.length > 0) {
    const byUrl = articles.find((a) => a.url === urls[0]);
    if (byUrl) return byUrl;
  }

  // Word overlap match against cached titles
  const queryWords = new Set(tokenizeWords(cleanedTarget));
  let bestMatch: (LiveNewsArticle & { index?: number }) | null = null;
  let bestScore = 0;
  for (const art of articles) {
    const titleWords = tokenizeWords(art.title);
    if (titleWords.length === 0) continue;
    let hits = 0;
    for (const w of titleWords) {
      if (queryWords.has(w)) hits += 1;
    }
    const score = hits / titleWords.length;
    if (hits >= 2 && score > bestScore) {
      bestScore = score;
      bestMatch = art;
    }
  }

  return bestMatch;
}

async function fetchBingNewsSupportingContext(
  headlineOrQuery: string,
  preferIndia: boolean
): Promise<{
  directUrl?: string;
  publisher?: string;
  snippets: string[];
  relatedUrls: Array<{ title: string; url: string; publisher: string; snippet?: string }>;
}> {
  const q = headlineOrQuery.slice(0, 140).trim();
  if (!q) return { snippets: [], relatedUrls: [] };

  const mkt = preferIndia ? 'en-IN' : 'en-US';
  const rssUrl = `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&mkt=${mkt}`;
  const res = await fetchPublicTextSafe(rssUrl, 350_000, 3);
  if (!res.ok) return { snippets: [], relatedUrls: [] };

  const snippets: string[] = [];
  const relatedUrls: Array<{ title: string; url: string; publisher: string; snippet?: string }> = [];

  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRegex.exec(res.text)) !== null && relatedUrls.length < 4) {
    const block = m[1];
    const title = unwrapXmlCdata(block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
    const rawLink = unwrapXmlCdata(block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i)?.[1] || '');
    const desc = unwrapXmlCdata(block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i)?.[1] || '');
    const publisher = unwrapXmlCdata(block.match(/<News:Source\b[^>]*>([\s\S]*?)<\/News:Source>/i)?.[1] || '') || 'News Source';

    let decodedUrl = rawLink;
    try {
      const parsed = new URL(rawLink);
      const nestedUrl = parsed.searchParams.get('url');
      if (nestedUrl && /^https?:\/\//i.test(nestedUrl)) {
        decodedUrl = nestedUrl;
      }
    } catch {}

    if (desc && desc.length > 25 && !snippets.includes(desc)) {
      snippets.push(desc);
    }

    if (decodedUrl && /^https?:\/\//i.test(decodedUrl) && !decodedUrl.includes('bing.com')) {
      const check = await validatePublicHttpUrl(decodedUrl);
      if (check.ok) {
        relatedUrls.push({
          title: title || q,
          url: check.url.toString(),
          publisher,
          snippet: desc || undefined,
        });
      }
    }
  }

  return {
    directUrl: relatedUrls[0]?.url,
    publisher: relatedUrls[0]?.publisher,
    snippets,
    relatedUrls,
  };
}

export async function fetchNewsDeepDive(
  userMessage: string,
  cachedArticles: Array<LiveNewsArticle & { index?: number }> = []
): Promise<NewsDeepDiveResult> {
  const targetArticle = resolveTargetNewsArticle(userMessage, cachedArticles);
  const cleanedSubject = userMessage
    .replace(/^give me a deeper breakdown of key takeaways from\s+/i, '')
    .replace(/\b(?:summarize|deep\s*dive|explain|tell me more about|break down|in hindi|in english)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const articleTitle = targetArticle?.title || cleanedSubject || 'Top Story';
  const publisher = targetArticle?.publisher || 'News Desk';
  const publishedAt = targetArticle?.publishedAt || new Date().toUTCString();
  const initialUrl = targetArticle?.url || extractUrlsFromText(userMessage)[0] || '';
  const relatedAngles = targetArticle?.relatedAngles ? [...targetArticle.relatedAngles] : [];
  if (targetArticle?.snippet && !relatedAngles.includes(targetArticle.snippet)) {
    relatedAngles.unshift(targetArticle.snippet);
  }

  const preferIndia =
    /\b(india|indian|delhi|mumbai|bengaluru|bjp|congress|modi|rbi|isro|ipl|sensex|nifty|rupee)\b/i.test(
      `${articleTitle} ${publisher}`
    );

  // Run Bing News direct publisher resolution + direct URL scrape (if initial URL is non-Google-News)
  const isGoogleNewsWrapper = initialUrl.includes('news.google.com/rss/articles');
  const [bingCtx, directInitialFetch] = await Promise.all([
    fetchBingNewsSupportingContext(articleTitle, preferIndia),
    initialUrl && !isGoogleNewsWrapper
      ? fetchWebOrYouTubeSummarySource(initialUrl)
      : Promise.resolve(null),
  ]);

  let extractedArticlePage: ExtractedWebPage | null =
    directInitialFetch && !directInitialFetch.error && directInitialFetch.textContent.length > 220
      ? directInitialFetch
      : null;

  if (!extractedArticlePage && bingCtx.relatedUrls.length > 0) {
    for (const candidate of bingCtx.relatedUrls.slice(0, 2)) {
      const fetched = await fetchWebOrYouTubeSummarySource(candidate.url);
      if (!fetched.error && fetched.textContent && fetched.textContent.length > 220) {
        extractedArticlePage = fetched;
        break;
      }
    }
  }

  const isBoilerplateTakeaway = (line: string): boolean =>
    /\b(logged\s+in|log\s*out|active\s+subscription|subscribe\s+now|sign\s+in|create\s+an\s+account|accept\s+cookies|privacy\s+policy|advertisement|loading\.\.\.|read\s+more\s+at)\b/i.test(
      line
    ) || line.length < 28;

  const summaryPoints: string[] = [];
  if (extractedArticlePage?.takeaways?.length) {
    for (const t of extractedArticlePage.takeaways) {
      if (t && !isBoilerplateTakeaway(t) && !summaryPoints.includes(t)) {
        summaryPoints.push(t);
      }
    }
  }
  for (const s of bingCtx.snippets) {
    if (s && !isBoilerplateTakeaway(s) && !summaryPoints.some((p) => p.slice(0, 30) === s.slice(0, 30))) {
      summaryPoints.push(s);
    }
  }
  for (const r of relatedAngles) {
    if (r && !isBoilerplateTakeaway(r) && !summaryPoints.some((p) => p.slice(0, 30) === r.slice(0, 30))) {
      summaryPoints.push(r);
    }
  }

  const finalArticleUrl =
    extractedArticlePage?.url || bingCtx.directUrl || initialUrl || `https://news.google.com/search?q=${encodeURIComponent(articleTitle)}`;

  let domain = targetArticle?.domain || 'news.google.com';
  try {
    domain = new URL(finalArticleUrl).hostname.replace(/^www\./, '');
  } catch {}

  const bodyText = extractedArticlePage?.textContent
    ? extractedArticlePage.textContent.slice(0, 8500)
    : summaryPoints.join('\n\n');

  const extractedPage: ExtractedWebPage = {
    url: finalArticleUrl,
    domain,
    title: articleTitle,
    kind: 'article',
    authorOrChannel: publisher,
    description: summaryPoints[0] || articleTitle,
    textContent: [
      `NEWS STORY DEEP-DIVE`,
      `Headline: ${articleTitle}`,
      `Primary Publisher: ${publisher} (${publishedAt})`,
      `Resolved Article URL: ${finalArticleUrl}`,
      summaryPoints.length > 0 ? `\nKey Details & Reporting Angles:\n${summaryPoints.map((p, i) => `${i + 1}. ${p}`).join('\n')}` : '',
      bodyText ? `\nArticle Body Extract:\n${bodyText}` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    takeaways: summaryPoints.slice(0, 4),
  };

  const sourcesSummary: SourceSummaryItem[] = [
    {
      title: extractedArticlePage?.title || articleTitle,
      url: finalArticleUrl,
      domain,
      authorOrChannel: publisher,
      kind: 'article',
      takeaways: summaryPoints.slice(0, 3),
      snippet: bingCtx.snippets[0] || relatedAngles[0],
    },
    ...bingCtx.relatedUrls
      .filter((r) => r.url !== finalArticleUrl)
      .slice(0, 2)
      .map((r) => ({
        title: r.title,
        url: r.url,
        domain: (() => {
          try {
            return new URL(r.url).hostname.replace(/^www\./, '');
          } catch {
            return 'news';
          }
        })(),
        authorOrChannel: r.publisher,
        kind: 'article' as const,
        takeaways: [],
        snippet: r.snippet,
      })),
  ];

  return {
    ok: summaryPoints.length > 0 || Boolean(extractedArticlePage?.textContent),
    articleTitle,
    publisher,
    publishedAt,
    articleUrl: finalArticleUrl,
    resolvedDirectUrl: extractedArticlePage?.url || bingCtx.directUrl,
    summaryPoints: summaryPoints.slice(0, 5),
    relatedAngles: relatedAngles.slice(0, 4),
    extractedPage,
    sourcesSummary,
  };
}

export function buildDirectDeepDiveReply(
  deepDive: NewsDeepDiveResult,
  userMessage: string
): string {
  const hasDevanagari = /[\u0900-\u097F]/.test(userMessage || '') || /\bin\s+hindi\b/i.test(userMessage || '');
  const points = deepDive.summaryPoints.slice(0, 4);

  if (hasDevanagari) {
    const bulletBlock =
      points.length > 0
        ? points.map((p) => `- ${p}`).join('\n')
        : `- मुख्य रिपोर्ट **${deepDive.publisher}** द्वारा प्रकाशित की गई है।`;
    return `**" ${deepDive.articleTitle} "** का पूरा विवरण:\n\n${bulletBlock}\n\nस्रोत: **${deepDive.publisher}**। आप नीचे दिए गए कार्ड पर क्लिक करके पूरा लेख भी पढ़ सकते हैं।`;
  }

  const bulletBlock =
    points.length > 0
      ? points.map((p) => `- ${p}`).join('\n')
      : `- Reported by **${deepDive.publisher}** (${deepDive.publishedAt}).`;
  return `Here is a closer look at **"${deepDive.articleTitle}"** (${deepDive.publisher}):\n\n${bulletBlock}\n\nYou can open the full report directly from the source card below, or ask me about another headline!`;
}

// ============================================================================
// 2. LIVE WEATHER WIDGET (OPEN-METEO PUBLIC API)
// ============================================================================

const weatherCache = new Map<string, { expiresAt: number; result: LiveWeatherResult }>();
const WEATHER_CACHE_TTL_MS = 5 * 60 * 1000;

export function detectWeatherIntent(userMessage: string): boolean {
  const text = (userMessage || '').trim();
  if (!text) return false;
  if (
    /\b(write\s+(?:python|code|script)|diagram|flowchart|quiz\s+me|cricket|sensex|nifty|stock\s+price)\b/i.test(
      text
    )
  ) {
    return false;
  }
  return /\b(weather|forecast|temperature|temp\s+in|humidity|rain(?:ing|y)?\s+(?:in|today|tomorrow)|climate\s+in|how\s+(?:hot|cold|warm)\s+is\s+it)\b|मौसम|तापमान|बारिश/i.test(
    text
  );
}

function extractCityFromWeatherQuery(userMessage: string): string {
  const raw = (userMessage || '').trim();
  const prepMatch = raw.match(
    /(?:weather|forecast|temperature|temp|climate|humidity|rain(?:ing)?|मौसम|तापमान|बारिश)\s+(?:in|at|for|of|mein|में|का|की)?\s*([A-Za-z\u0900-\u097F][A-Za-z\u0900-\u097F\s.-]{1,40})/i
  );
  let candidate = prepMatch?.[1] || '';
  if (!candidate) {
    const prefixMatch = raw.match(
      /^([A-Za-z\u0900-\u097F][A-Za-z\u0900-\u097F\s.-]{1,35}?)\s+(?:weather|forecast|temperature|temp|mausam|मौसम|तापमान)\b/i
    );
    candidate = prefixMatch?.[1] || '';
  }

  candidate = candidate
    .replace(/\b(today|tomorrow|tonight|right\s+now|currently|now|please|update|updates|report|condition|this\s+week|for\s+5\s+days|in|at|ka|ki|ke|mein|आज|कल|अभी|का|की|में)\b/gi, ' ')
    .replace(/[?!.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!candidate || candidate.length < 2) {
    return 'Bengaluru';
  }
  if (/^bangalore$/i.test(candidate)) return 'Bengaluru';
  if (/^delhi$/i.test(candidate)) return 'New Delhi';
  if (/^bombay$/i.test(candidate)) return 'Mumbai';
  if (/^madras$/i.test(candidate)) return 'Chennai';
  if (/^calcutta$/i.test(candidate)) return 'Kolkata';
  return candidate;
}

function wmoCodeToCondition(code: number): string {
  if (code === 0) return 'Clear sky';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Foggy';
  if (code >= 51 && code <= 55) return 'Drizzle';
  if (code === 56 || code === 57) return 'Freezing drizzle';
  if (code === 61) return 'Light rain';
  if (code === 63) return 'Moderate rain';
  if (code === 65) return 'Heavy rain';
  if (code === 66 || code === 67) return 'Freezing rain';
  if (code >= 71 && code <= 77) return 'Snowfall';
  if (code >= 80 && code <= 82) return 'Rain showers';
  if (code === 85 || code === 86) return 'Snow showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Mixed clouds';
}

export async function fetchLiveWeather(userMessage: string): Promise<LiveWeatherResult> {
  const city = extractCityFromWeatherQuery(userMessage);
  const cacheKey = city.toLowerCase();
  const cached = weatherCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() && cached.result.ok) {
    return cached.result;
  }

  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`;
  const geoRes = await fetchPublicTextSafe(geoUrl, 100_000, 2);
  if (!geoRes.ok) {
    return { ok: false, sourcesSummary: [], error: `Could not resolve weather location "${city}".` };
  }

  let place: any = null;
  try {
    const geoJson = JSON.parse(geoRes.text);
    place = geoJson?.results?.[0] || null;
  } catch {
    place = null;
  }

  if (!place || typeof place.latitude !== 'number' || typeof place.longitude !== 'number') {
    return { ok: false, sourcesSummary: [], error: `Could not find coordinates for "${city}".` };
  }

  const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=5`;
  const wxRes = await fetchPublicTextSafe(wxUrl, 150_000, 2);
  if (!wxRes.ok) {
    return { ok: false, sourcesSummary: [], error: 'Weather service is temporarily unreachable.' };
  }

  try {
    const wx = JSON.parse(wxRes.text);
    const cur = wx.current;
    if (!cur || typeof cur.temperature_2m !== 'number') {
      return { ok: false, sourcesSummary: [], error: 'Weather data was incomplete.' };
    }

    const dailyArr: WeatherForecastDay[] = [];
    const dates: string[] = Array.isArray(wx.daily?.time) ? wx.daily.time : [];
    const maxs: number[] = Array.isArray(wx.daily?.temperature_2m_max) ? wx.daily.temperature_2m_max : [];
    const mins: number[] = Array.isArray(wx.daily?.temperature_2m_min) ? wx.daily.temperature_2m_min : [];
    const codes: number[] = Array.isArray(wx.daily?.weather_code) ? wx.daily.weather_code : [];

    for (let i = 0; i < Math.min(dates.length, 5); i++) {
      const dStr = dates[i];
      const dt = new Date(`${dStr}T12:00:00Z`);
      const dayLabel =
        i === 0
          ? 'Today'
          : Number.isNaN(dt.getTime())
            ? dStr
            : dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' });
      const code = Number(codes[i] ?? 0);
      dailyArr.push({
        date: dStr,
        dayLabel,
        weatherCode: code,
        condition: wmoCodeToCondition(code),
        tempMaxC: Math.round(Number(maxs[i] ?? cur.temperature_2m)),
        tempMinC: Math.round(Number(mins[i] ?? cur.temperature_2m)),
      });
    }

    const weatherCode = Number(cur.weather_code ?? 0);
    const condition = wmoCodeToCondition(weatherCode);
    const weatherData: WeatherWidgetData = {
      locationName: String(place.name || city),
      region: place.admin1 ? String(place.admin1) : undefined,
      country: place.country ? String(place.country) : undefined,
      timezone: wx.timezone ? String(wx.timezone) : undefined,
      observedAt: String(cur.time || new Date().toISOString()),
      tempC: Math.round(Number(cur.temperature_2m) * 10) / 10,
      feelsLikeC: Math.round(Number(cur.apparent_temperature ?? cur.temperature_2m) * 10) / 10,
      humidity: Math.round(Number(cur.relative_humidity_2m ?? 0)),
      windKmh: Math.round(Number(cur.wind_speed_10m ?? 0) * 10) / 10,
      weatherCode,
      condition,
      daily: dailyArr,
      sourceName: 'Open-Meteo Live Weather',
      sourceUrl: 'https://open-meteo.com/',
    };

    const fullPlace = [weatherData.locationName, weatherData.region, weatherData.country].filter(Boolean).join(', ');
    const forecastSummary = dailyArr
      .map((d) => `${d.dayLabel}: ${d.condition} (${d.tempMinC}°C–${d.tempMaxC}°C)`)
      .join(' | ');

    const extractedPage: ExtractedWebPage = {
      url: 'https://open-meteo.com/',
      domain: 'open-meteo.com',
      title: `Live Weather: ${fullPlace}`,
      kind: 'web',
      textContent: `LIVE WEATHER OBSERVATION (${fullPlace}, ${weatherData.observedAt}):\nCondition: ${condition}\nTemperature: ${weatherData.tempC}°C (Feels like ${weatherData.feelsLikeC}°C)\nHumidity: ${weatherData.humidity}%\nWind: ${weatherData.windKmh} km/h\n5-Day Forecast: ${forecastSummary}`,
      takeaways: [
        `${weatherData.tempC}°C · ${condition} in ${weatherData.locationName}`,
        `Feels like ${weatherData.feelsLikeC}°C, Humidity ${weatherData.humidity}%, Wind ${weatherData.windKmh} km/h`,
      ],
    };

    const sourcesSummary: SourceSummaryItem[] = [
      {
        title: `Live Weather Forecast for ${fullPlace}`,
        url: 'https://open-meteo.com/',
        domain: 'open-meteo.com',
        authorOrChannel: 'Open-Meteo Meteorological Data',
        kind: 'web',
        takeaways: extractedPage.takeaways,
      },
    ];

    const result: LiveWeatherResult = {
      ok: true,
      weatherData,
      extractedPage,
      sourcesSummary,
    };

    if (weatherCache.size >= 30) {
      const oldest = weatherCache.keys().next().value;
      if (oldest !== undefined) weatherCache.delete(oldest);
    }
    weatherCache.set(cacheKey, { expiresAt: Date.now() + WEATHER_CACHE_TTL_MS, result });
    return result;
  } catch {
    return { ok: false, sourcesSummary: [], error: 'Failed to parse live weather data.' };
  }
}

export function buildDirectWeatherReply(weatherData: WeatherWidgetData, userMessage: string): string {
  const hasDevanagari = /[\u0900-\u097F]/.test(userMessage || '');
  const fullPlace = [weatherData.locationName, weatherData.country].filter(Boolean).join(', ');
  const today = weatherData.daily[0];
  if (hasDevanagari) {
    return `**${fullPlace}** का ताज़ा मौसम अभी **${weatherData.tempC}°C** (${weatherData.condition}) है। हवा की गति **${weatherData.windKmh} km/h** और नमी **${weatherData.humidity}%** है।${today ? ` आज अधिकतम तापमान **${today.tempMaxC}°C** और न्यूनतम **${today.tempMinC}°C** रहने का अनुमान है।` : ''}`;
  }
  return `Right now in **${fullPlace}**, it's **${weatherData.tempC}°C** with **${weatherData.condition.toLowerCase()}** (feels like **${weatherData.feelsLikeC}°C**). Humidity is **${weatherData.humidity}%** and wind is **${weatherData.windKmh} km/h**.${today ? ` Today's range is **${today.tempMinC}°C to ${today.tempMaxC}°C**.` : ''}`;
}

// ============================================================================
// 3. LIVE CRICKET SCORE WIDGET (CRICINFO LIVE RSS)
// ============================================================================

const cricketCache = new Map<string, { expiresAt: number; result: LiveCricketResult }>();
const CRICKET_CACHE_TTL_MS = 60 * 1000;

export function detectCricketIntent(userMessage: string): boolean {
  const text = (userMessage || '').trim();
  if (!text) return false;
  return /\b(cricket|live\s+score|match\s+score|ipl|bcci|wpl|t20\s+(?:world\s+cup|match|series|score)|odi\s+(?:match|series|score)|test\s+(?:match|series|score)|india\s+vs?\s+\w+|ind\s+vs?\s+\w+|rcb|csk|mi\s+vs|kkr|srh|scorecard)\b|क्रिकेट|स्कोर|आईपीएल|मैच\s+का\s+स्कोर/i.test(
    text
  );
}

function parseCricketTitleToMatch(title: string, link: string, idx: number): CricketMatchItem {
  const cleanTitle = title.replace(/\s+/g, ' ').trim();
  const hasScoreNumber = /\d+\/\d+/.test(cleanTitle);
  const hasBattingStar = cleanTitle.includes('*');
  const status: CricketMatchItem['status'] = hasBattingStar
    ? 'live'
    : hasScoreNumber
      ? 'result'
      : 'upcoming';

  const vsSplit = cleanTitle.split(/\s+v(?:s\.?)?\s+/i);
  const teams = vsSplit.slice(0, 2).map((side) => {
    const scoreMatch = side.match(/^(.*?)\s+(\d+\/\d+(?:\s*\([^)]+\))?(?:\s*\*)?(?:\s*&\s*\d+\/\d+(?:\s*\*)?)?)$/);
    if (scoreMatch) {
      return {
        name: scoreMatch[1].trim(),
        score: scoreMatch[2].trim(),
      };
    }
    return { name: side.trim() };
  });

  const statusText =
    status === 'live'
      ? 'Live in progress'
      : status === 'result'
        ? 'Completed / Latest score'
        : 'Upcoming / Scheduled fixture';

  return {
    id: `cric_${idx}_${cleanTitle.slice(0, 20).replace(/\W+/g, '')}`,
    title: cleanTitle,
    status,
    statusText,
    teams: teams.length > 0 ? teams : [{ name: cleanTitle }],
    link: link || undefined,
  };
}

export async function fetchLiveCricketScores(userMessage: string): Promise<LiveCricketResult> {
  const query = (userMessage || '').trim();
  const cacheKey = query.toLowerCase().slice(0, 60) || 'all';
  const cached = cricketCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() && cached.result.ok) {
    return cached.result;
  }

  const rssUrl = 'https://static.cricinfo.com/rss/livescores.xml';
  const rssRes = await fetchPublicTextSafe(rssUrl, 300_000, 3);
  if (!rssRes.ok) {
    return { ok: false, sourcesSummary: [], error: 'Live cricket score feed is temporarily unavailable.' };
  }

  const rawMatches: CricketMatchItem[] = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = itemRegex.exec(rssRes.text)) !== null && rawMatches.length < 25) {
    const block = m[1];
    const title = unwrapXmlCdata(block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
    const link = unwrapXmlCdata(block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i)?.[1] || '').trim();
    if (!title) continue;
    rawMatches.push(parseCricketTitleToMatch(title, link, idx++));
  }

  if (rawMatches.length === 0) {
    return { ok: false, sourcesSummary: [], error: 'No cricket matches returned right now.' };
  }

  // Filter / rank by query tokens (e.g., "india", "england", "ipl", "rcb", "women")
  const filterTokens = tokenizeWords(query).filter(
    (w) => !['cricket', 'live', 'score', 'match', 'today', 'latest', 'what', 'current', 'scorecard'].includes(w)
  );

  const scoredMatches = rawMatches.map((match) => {
    const tLower = match.title.toLowerCase();
    let priority = match.status === 'live' ? 2 : match.status === 'result' ? 1 : 0;
    if (/\bindia\b/i.test(tLower)) priority += 2;
    for (const tok of filterTokens) {
      if (tLower.includes(tok)) priority += 5;
    }
    return { match, priority };
  });

  scoredMatches.sort((a, b) => b.priority - a.priority);
  const topMatches = scoredMatches.slice(0, 6).map((x) => x.match);

  const cricketData: CricketWidgetData = {
    title: filterTokens.length > 0 ? `Cricket Scores · ${filterTokens.join(' ')}` : 'Live Cricket Scoreboard',
    updatedAt: new Date().toISOString(),
    focusQuery: filterTokens.length > 0 ? filterTokens.join(' ') : undefined,
    matches: topMatches,
    sourceName: 'ESPNcricinfo Live Feed',
    sourceUrl: 'https://www.espncricinfo.com/live-cricket-score',
  };

  const lines = topMatches.map((mt, i) => `${i + 1}. [${mt.status.toUpperCase()}] ${mt.title}`);
  const extractedPage: ExtractedWebPage = {
    url: cricketData.sourceUrl,
    domain: 'espncricinfo.com',
    title: cricketData.title,
    kind: 'web',
    textContent: `LIVE CRICKET SCORES (Fetched ${new Date().toUTCString()}):\n${lines.join('\n')}`,
    takeaways: topMatches.slice(0, 4).map((mt) => mt.title),
  };

  const sourcesSummary: SourceSummaryItem[] = topMatches.slice(0, 3).map((mt) => ({
    title: mt.title,
    url: mt.link && /^https?:\/\//i.test(mt.link) ? mt.link : cricketData.sourceUrl,
    domain: 'espncricinfo.com',
    authorOrChannel: mt.statusText,
    kind: 'web',
    takeaways: [],
  }));

  const result: LiveCricketResult = {
    ok: true,
    cricketData,
    extractedPage,
    sourcesSummary,
  };
  if (cricketCache.size >= 20) {
    const oldest = cricketCache.keys().next().value;
    if (oldest !== undefined) cricketCache.delete(oldest);
  }
  cricketCache.set(cacheKey, { expiresAt: Date.now() + CRICKET_CACHE_TTL_MS, result });
  return result;
}

export function buildDirectCricketReply(cricketData: CricketWidgetData, userMessage: string): string {
  const hasDevanagari = /[\u0900-\u097F]/.test(userMessage || '');
  const highlights = cricketData.matches
    .slice(0, 4)
    .map((m, i) => `${i + 1}. **${m.title}** (*${m.statusText}*)`)
    .join('\n');

  if (hasDevanagari) {
    return `यहाँ **ताज़ा क्रिकेट स्कोर और मैच अपडेट्स** हैं:\n\n${highlights}`;
  }
  return `Here are the **latest live cricket scores and fixtures**:\n\n${highlights}`;
}

// ============================================================================
// 4. LIVE STOCK & MARKET QUOTES WIDGET (YAHOO FINANCE + ER-API)
// ============================================================================

const marketCache = new Map<string, { expiresAt: number; result: LiveMarketResult }>();
const MARKET_CACHE_TTL_MS = 60 * 1000;

export function detectMarketIntent(userMessage: string): boolean {
  const text = (userMessage || '').trim();
  if (!text) return false;
  return /\b(sensex|nifty|bank\s*nifty|stock\s+market|share\s+price|stock\s+price|dow\s+jones|nasdaq|s&p\s*500|usd\s*(?:to|\/)\s*inr|dollar\s+(?:rate|price)|rupee\s+(?:rate|value)|exchange\s+rate|bitcoin|btc\s+price|gold\s+price|tcs\s+(?:stock|share)|reliance\s+(?:stock|share)|infosys\s+(?:stock|share)|hdfc\s+(?:stock|share)|aapl|nvda|tsla|msft|googl|amzn)\b|शेयर\s+बाजार|सेंसेक्स|निफ्टी|रुपया/i.test(
    text
  );
}

const KNOWN_TICKERS: Array<{ pattern: RegExp; symbol: string; label: string }> = [
  { pattern: /\bsensex\b|सेंसेक्स/i, symbol: '^BSESN', label: 'BSE SENSEX' },
  { pattern: /\bbank\s*nifty\b/i, symbol: '^NSEBANK', label: 'NIFTY BANK' },
  { pattern: /\bnifty(?:\s*50)?\b|निफ्टी/i, symbol: '^NSEI', label: 'NIFTY 50' },
  { pattern: /\b(usd\s*(?:to|\/)?\s*inr|dollar\s+(?:rate|price)|rupee\s+(?:rate|value)|exchange\s+rate)\b|रुपया/i, symbol: 'USDINR=X', label: 'USD / INR' },
  { pattern: /\bnasdaq\b/i, symbol: '^IXIC', label: 'NASDAQ Composite' },
  { pattern: /\bs&p\s*500\b/i, symbol: '^GSPC', label: 'S&P 500' },
  { pattern: /\bdow\s+jones\b/i, symbol: '^DJI', label: 'Dow Jones' },
  { pattern: /\breliance\b/i, symbol: 'RELIANCE.NS', label: 'Reliance Industries' },
  { pattern: /\btcs\b/i, symbol: 'TCS.NS', label: 'TCS (Tata Consultancy)' },
  { pattern: /\binfosys\b|\binfy\b/i, symbol: 'INFY.NS', label: 'Infosys' },
  { pattern: /\bhdfc\b/i, symbol: 'HDFCBANK.NS', label: 'HDFC Bank' },
  { pattern: /\bicici\b/i, symbol: 'ICICIBANK.NS', label: 'ICICI Bank' },
  { pattern: /\bsbi\b/i, symbol: 'SBIN.NS', label: 'State Bank of India' },
  { pattern: /\btata\s+motors\b/i, symbol: 'TATAMOTORS.NS', label: 'Tata Motors' },
  { pattern: /\bwipro\b/i, symbol: 'WIPRO.NS', label: 'Wipro' },
  { pattern: /\b(apple|aapl)\b/i, symbol: 'AAPL', label: 'Apple (AAPL)' },
  { pattern: /\b(nvidia|nvda)\b/i, symbol: 'NVDA', label: 'NVIDIA (NVDA)' },
  { pattern: /\b(microsoft|msft)\b/i, symbol: 'MSFT', label: 'Microsoft (MSFT)' },
  { pattern: /\b(google|alphabet|googl)\b/i, symbol: 'GOOGL', label: 'Alphabet (GOOGL)' },
  { pattern: /\b(tesla|tsla)\b/i, symbol: 'TSLA', label: 'Tesla (TSLA)' },
  { pattern: /\b(amazon|amzn)\b/i, symbol: 'AMZN', label: 'Amazon (AMZN)' },
  { pattern: /\b(bitcoin|btc)\b/i, symbol: 'BTC-USD', label: 'Bitcoin (BTC-USD)' },
  { pattern: /\bgold\b/i, symbol: 'GC=F', label: 'Gold Futures' },
];

function selectMarketSymbols(userMessage: string): Array<{ symbol: string; label: string }> {
  const picked: Array<{ symbol: string; label: string }> = [];
  for (const item of KNOWN_TICKERS) {
    if (item.pattern.test(userMessage) && !picked.some((p) => p.symbol === item.symbol)) {
      picked.push({ symbol: item.symbol, label: item.label });
    }
  }

  // Also check explicit uppercase ticker token like "ITC.NS" or "META"
  const rawTickers = userMessage.match(/\b[A-Z]{2,6}(?:\.(?:NS|BO))?\b/g) || [];
  for (const tk of rawTickers) {
    if (
      ['USD', 'INR', 'THE', 'AND', 'HOW', 'IS', 'ARE', 'TODAY', 'NOW', 'FOR', 'PRICE', 'STOCK', 'SHARE'].includes(tk)
    ) {
      continue;
    }
    if (!picked.some((p) => p.symbol === tk)) {
      picked.push({ symbol: tk, label: tk });
    }
  }

  if (picked.length === 0) {
    return [
      { symbol: '^BSESN', label: 'BSE SENSEX' },
      { symbol: '^NSEI', label: 'NIFTY 50' },
      { symbol: 'USDINR=X', label: 'USD / INR' },
    ];
  }

  // If user asked for Indian market (Sensex or Nifty) without USD/INR, append USD/INR if <= 2 items
  if (picked.length <= 2 && picked.some((p) => p.symbol === '^BSESN' || p.symbol === '^NSEI') && !picked.some((p) => p.symbol === 'USDINR=X')) {
    picked.push({ symbol: 'USDINR=X', label: 'USD / INR' });
  }

  return picked.slice(0, 4);
}

async function fetchYahooQuote(symbol: string, fallbackLabel: string): Promise<MarketQuoteItem | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5d&interval=1d`;
  const res = await fetchPublicTextSafe(url, 180_000, 2);
  if (!res.ok) return null;

  try {
    const json = JSON.parse(res.text);
    const result = json?.chart?.result?.[0];
    if (!result?.meta) return null;
    const meta = result.meta;

    const rawCloses: Array<number | null> = result.indicators?.quote?.[0]?.close || [];
    const rawTimestamps: number[] = result.timestamp || [];
    const validPairs: Array<{ close: number; label: string }> = [];
    for (let i = 0; i < rawCloses.length; i++) {
      const c = rawCloses[i];
      if (typeof c === 'number' && Number.isFinite(c)) {
        const ts = rawTimestamps[i];
        const lbl = ts
          ? new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
          : `D${i + 1}`;
        validPairs.push({ close: c, label: lbl });
      }
    }

    const price =
      typeof meta.regularMarketPrice === 'number'
        ? meta.regularMarketPrice
        : validPairs[validPairs.length - 1]?.close;
    if (typeof price !== 'number' || !Number.isFinite(price)) return null;

    const prevClose =
      validPairs.length >= 2
        ? validPairs[validPairs.length - 2].close
        : typeof meta.chartPreviousClose === 'number'
          ? meta.chartPreviousClose
          : price;

    const change =
      typeof meta.fulldayChange === 'number'
        ? meta.fulldayChange
        : typeof meta.regularMarketChange === 'number'
          ? meta.regularMarketChange
          : price - prevClose;

    const changePercent =
      typeof meta.fulldayChangePercent === 'number'
        ? meta.fulldayChangePercent
        : typeof meta.regularMarketChangePercent === 'number'
          ? meta.regularMarketChangePercent
          : prevClose > 0
            ? (change / prevClose) * 100
            : 0;

    return {
      symbol: String(meta.symbol || symbol),
      displayName: fallbackLabel || String(meta.shortName || meta.longName || symbol),
      exchange: meta.exchangeName ? String(meta.exchangeName) : undefined,
      currency: String(meta.currency || 'USD'),
      price: Math.round(price * 100) / 100,
      change: Math.round(change * 100) / 100,
      changePercent: Math.round(changePercent * 100) / 100,
      previousClose: Math.round(prevClose * 100) / 100,
      dayHigh: typeof meta.regularMarketDayHigh === 'number' ? Math.round(meta.regularMarketDayHigh * 100) / 100 : undefined,
      dayLow: typeof meta.regularMarketDayLow === 'number' ? Math.round(meta.regularMarketDayLow * 100) / 100 : undefined,
      series: validPairs.map((p) => Math.round(p.close * 100) / 100),
      labels: validPairs.map((p) => p.label),
      sourceUrl: `https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}`,
    };
  } catch {
    return null;
  }
}

export async function fetchLiveMarketData(userMessage: string): Promise<LiveMarketResult> {
  const targets = selectMarketSymbols(userMessage);
  const cacheKey = targets.map((t) => t.symbol).join(',');
  const cached = marketCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() && cached.result.ok) {
    return cached.result;
  }

  const [fetchedQuotes, erRes] = await Promise.all([
    Promise.all(targets.map((t) => fetchYahooQuote(t.symbol, t.label))),
    fetchPublicTextSafe('https://open.er-api.com/v6/latest/USD', 80_000, 2),
  ]);

  let quotes = fetchedQuotes.filter((q): q is MarketQuoteItem => Boolean(q));
  let usdToInr: number | undefined;
  if (erRes.ok) {
    try {
      const fx = JSON.parse(erRes.text);
      if (typeof fx?.rates?.INR === 'number') {
        usdToInr = Math.round(fx.rates.INR * 100) / 100;
      }
    } catch {}
  }

  // Ensure USD/INR has a fallback quote if Yahoo was temporarily slow on FX
  if (usdToInr && targets.some((t) => t.symbol === 'USDINR=X') && !quotes.some((q) => q.symbol === 'USDINR=X')) {
    quotes.push({
      symbol: 'USDINR=X',
      displayName: 'USD / INR',
      currency: 'INR',
      price: usdToInr,
      change: 0,
      changePercent: 0,
      series: [usdToInr],
      sourceUrl: 'https://www.exchangerate-api.com/',
    });
  }

  if (quotes.length === 0) {
    return { ok: false, sourcesSummary: [], error: 'Market quote service did not return live figures right now.' };
  }

  const marketData: MarketWidgetData = {
    title:
      quotes.length === 1
        ? `${quotes[0].displayName} Live Quote`
        : 'Live Market & Currency Pulse',
    updatedAt: new Date().toISOString(),
    quotes,
    usdToInr,
    sourceName: 'Yahoo Finance · ExchangeRate API',
    sourceUrl: quotes[0].sourceUrl || 'https://finance.yahoo.com/',
  };

  const lines = quotes.map(
    (q) =>
      `${q.displayName} (${q.symbol}): ${q.price} ${q.currency} (${q.change >= 0 ? '+' : ''}${q.change}, ${q.changePercent >= 0 ? '+' : ''}${q.changePercent}%)`
  );

  const extractedPage: ExtractedWebPage = {
    url: marketData.sourceUrl,
    domain: 'finance.yahoo.com',
    title: marketData.title,
    kind: 'web',
    textContent: `LIVE MARKET QUOTES (Fetched ${new Date().toUTCString()}):\n${lines.join('\n')}${usdToInr ? `\nReference USD/INR spot rate: ₹${usdToInr}` : ''}`,
    takeaways: lines,
  };

  const sourcesSummary: SourceSummaryItem[] = quotes.slice(0, 3).map((q) => ({
    title: `${q.displayName} (${q.symbol}) — ${q.price} ${q.currency}`,
    url: q.sourceUrl || 'https://finance.yahoo.com/',
    domain: 'finance.yahoo.com',
    authorOrChannel: `${q.change >= 0 ? '+' : ''}${q.changePercent}%`,
    kind: 'web',
    takeaways: [],
  }));

  const result: LiveMarketResult = {
    ok: true,
    marketData,
    extractedPage,
    sourcesSummary,
  };
  if (marketCache.size >= 30) {
    const oldest = marketCache.keys().next().value;
    if (oldest !== undefined) marketCache.delete(oldest);
  }
  marketCache.set(cacheKey, { expiresAt: Date.now() + MARKET_CACHE_TTL_MS, result });
  return result;
}

export function buildDirectMarketReply(marketData: MarketWidgetData, userMessage: string): string {
  const hasDevanagari = /[\u0900-\u097F]/.test(userMessage || '');
  const bullets = marketData.quotes
    .map((q) => {
      const sign = q.change >= 0 ? '+' : '';
      return `- **${q.displayName}**: **${q.price.toLocaleString('en-IN')} ${q.currency}** (${sign}${q.change}, ${sign}${q.changePercent}%)`;
    })
    .join('\n');

  if (hasDevanagari) {
    return `यहाँ **ताज़ा बाज़ार और कीमत अपडेट्स** हैं:\n\n${bullets}`;
  }
  return `Here are the **latest live market figures**:\n\n${bullets}`;
}
