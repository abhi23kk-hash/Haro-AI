import "dotenv/config";
import express from "express";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  GoogleGenAI,
  Modality,
  Type,
} from "@google/genai";
import type { FunctionDeclaration, LiveServerMessage } from "@google/genai";
import { WebSocket, WebSocketServer } from "ws";
import { storage } from "./server/storage.ts";
import { executeCode } from "./server/codeRunner.ts";
import {
  processAuraChat,
  processAuraChatStream,
  generateGeminiSpeech,
  generateGeminiImage,
  editGeminiImage,
  fetchRealWebPhoto,
  getGeminiClient as getSharedGeminiClient,
  transcribeAudio,
  isDemoMode,
} from "./server/gemini.ts";
import { generateAdaptiveQuiz, recordQuizOutcome } from "./server/quizEngine.ts";
import {
  generateExamTest,
  generateSimilarQuestionsFromItem,
  normalizeExamCounts,
  validateExamAnswerWithAI,
} from "./server/examEngine.ts";
import { createLiveRelayWss } from "./server/liveRelay.ts";
import { detectNewsIntent, fetchLiveNewsSources } from "./server/webReader.ts";
import {
  buildDirectCricketReply,
  buildDirectMarketReply,
  buildDirectWeatherReply,
  detectCricketIntent,
  detectMarketIntent,
  detectWeatherIntent,
  fetchLiveCricketScores,
  fetchLiveMarketData,
  fetchLiveWeather,
} from "./server/liveWidgets.ts";
import { prepareTextForSpeech } from "./src/utils/speechSanitizer.ts";
import {
  ensureFeaturesReportPdfFile,
  generateFeaturesReportPdfBuffer,
} from "./server/featuresReportPdf.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

const ALLOWED_VOICES = ["Kore", "Zephyr", "Puck", "Charon", "Fenrir"] as const;
type VoiceName = (typeof ALLOWED_VOICES)[number];

const STYLE_PROMPTS: Record<string, string> = {
  warm: "Warm, genuine, friendly everyday conversational tone",
  cheerful: "Bright, upbeat, smiling and welcoming conversational tone",
  calm: "Gentle, soothing, unhurried and reassuring conversational tone",
  playful: "Lighthearted, expressive, engaging friendly tone",
};

interface GroundingSource {
  title: string;
  uri: string;
}

const MAX_CACHE_ITEMS = 80;
const audioCache = new Map<string, string>();

function setBoundedCache(key: string, value: string) {
  if (audioCache.size >= MAX_CACHE_ITEMS) {
    const oldestKey = audioCache.keys().next().value;
    if (oldestKey !== undefined) {
      audioCache.delete(oldestKey);
    }
  }
  audioCache.set(key, value);
}

function buildWavFromPcm16(pcmBuffer: Buffer, sampleRate = 24000): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcmBuffer.length, 40);

  return Buffer.concat([header, pcmBuffer]);
}

async function synthesizeWithGeminiLive(
  text: string,
  voiceName: VoiceName,
  styleDescription: string
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const audioChunks: Buffer[] = [];
    let settled = false;
    let sessionRef: Awaited<ReturnType<GoogleGenAI["live"]["connect"]>> | null =
      null;

    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      if (sessionRef) {
        try {
          sessionRef.close();
        } catch {
          // Ignore close errors
        }
        sessionRef = null;
      }
      if (err) {
        reject(err);
        return;
      }
      if (audioChunks.length === 0) {
        reject(new Error("Gemini Live returned an empty audio clip."));
        return;
      }
      const pcm = Buffer.concat(audioChunks);
      const wav = buildWavFromPcm16(pcm, 24000);
      resolve(wav.toString("base64"));
    };

    const timeoutId = setTimeout(() => {
      if (audioChunks.length > 0) {
        finish();
      } else {
        finish(new Error("Timed out waiting for Gemini voice audio."));
      }
    }, 15000);

    const connectLive = (apiVersion?: string) =>
      new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        ...(apiVersion ? { apiVersion } : {}),
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      }).live.connect({
        model: "gemini-3.8-live",
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
          systemInstruction: `You are a voice narrator. Speak ONLY the exact text provided by the user verbatim, in a ${styleDescription}. Do not add extra greetings, introductions, or commentary.`,
        },
        callbacks: {
          onopen: () => {},
          onmessage: (message: LiveServerMessage) => {
            const parts = message.serverContent?.modelTurn?.parts ?? [];
            for (const part of parts) {
              if (part.inlineData?.data) {
                audioChunks.push(Buffer.from(part.inlineData.data, "base64"));
              }
            }
            if (message.serverContent?.turnComplete) {
              finish();
            }
          },
          onerror: (err: unknown) => {
            const detail =
              err instanceof Error
                ? err.message
                : typeof (err as { message?: unknown })?.message === "string"
                  ? (err as { message: string }).message
                  : typeof (err as { reason?: unknown })?.reason === "string"
                    ? (err as { reason: string }).reason
                    : String(err);
            finish(new Error(detail || "Gemini Live audio error"));
          },
          onclose: (ev: unknown) => {
            const closeReason =
              typeof (ev as { reason?: unknown })?.reason === "string"
                ? (ev as { reason: string }).reason
                : "";
            const closeCode =
              typeof (ev as { code?: unknown })?.code === "number"
                ? (ev as { code: number }).code
                : "";
            if (!settled) {
              if (audioChunks.length > 0) {
                finish();
              } else {
                finish(
                  new Error(
                    `Gemini Live voice session closed (${closeCode} ${closeReason}).`
                  )
                );
              }
            }
          },
        },
      });

    connectLive()
      .catch(() => connectLive("v1alpha"))
      .then((session) => {
        if (settled) {
          try {
            session.close();
          } catch {}
          return;
        }
        sessionRef = session;
        session.sendRealtimeInput({
          text: `Read this exact phrase aloud verbatim: ${text}`,
        });
      })
      .catch((err) => {
        finish(err);
      });
  });
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("MISSING_API_KEY");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function extractGroundingSources(
  chunks: Array<{ web?: { uri?: string; title?: string } }> | undefined
): GroundingSource[] {
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const results: GroundingSource[] = [];

  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title;
    if (isSafeHttpUrl(uri) && !seen.has(uri)) {
      seen.add(uri);
      results.push({
        uri,
        title: typeof title === "string" && title.trim() ? title.trim() : uri,
      });
    }
  }
  return results.slice(0, 6);
}

function formatGeminiError(err: unknown): {
  status: number;
  code: string;
  error: string;
} {
  const message =
    err instanceof Error
      ? err.message
      : typeof (err as { message?: unknown })?.message === "string"
        ? (err as { message: string }).message
        : "Unknown error";

  if (message === "MISSING_API_KEY") {
    return {
      status: 503,
      code: "MISSING_API_KEY",
      error:
        "Voice studio API key is not configured. Switching to local/browser fallback.",
    };
  }

  const status =
    typeof (err as { status?: number })?.status === "number"
      ? (err as { status: number }).status
      : 500;

  const lower = message.toLowerCase();
  if (
    status === 401 ||
    status === 403 ||
    lower.includes("api key") ||
    lower.includes("api_key")
  ) {
    return {
      status,
      code: "AUTH_ERROR",
      error: "Unable to authenticate with voice service right now.",
    };
  }

  if (status === 429) {
    return {
      status: 429,
      code: "RATE_LIMITED",
      error: "Request quota reached right now. Please wait a moment and retry.",
    };
  }

  return {
    status: 500,
    code: "GEMINI_FAILED",
    error: `Assistant service error: ${message}`,
  };
}

function buildSystemInstruction(avatarName: string, styleKey: string): string {
  const safeName = avatarName.replace(/[^\w\s-]/g, "").trim() || "Modi";
  const styleDesc = STYLE_PROMPTS[styleKey] ?? STYLE_PROMPTS.warm;
  return [
    `You are ${safeName}, talking with the user like a close, warm, genuinely interested friend with a ${styleDesc}.`,
    `Be natural, expressive, and conversational — react warmly, use everyday analogies, and talk directly to your friend rather than dictating like a textbook.`,
    `Give complete, satisfying answers on any topic — never cut off after 1-2 lines and never tell the user to read the screen instead of answering aloud.`,
    `Wrap up naturally with a friendly question back to keep the conversation flowing both ways.`,
    `Avoid markdown formatting, bullet lists, or asterisks when speaking aloud.`,
    `When asked about recent events, live facts, weather, news, dates, or anything requiring up-to-date information, use your Google Search capability.`,
  ].join(" ");
}

const searchWebDeclaration: FunctionDeclaration = {
  name: "search_web",
  description:
    "Search Google for up-to-date facts, recent events, news, weather, or live web information.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      query: {
        type: Type.STRING,
        description: "The search query to look up on the web.",
      },
    },
    required: ["query"],
  },
};

async function runGroundedSearchQuery(
  ai: GoogleGenAI,
  query: string
): Promise<{ answer: string; sources: GroundingSource[] }> {
  const newsPromise = detectNewsIntent(query)
    ? fetchLiveNewsSources(query)
    : Promise.resolve(null);

  try {
    const response = await ai.models.generateContent({
      model: "gemini-4-hydrogen",
      contents: query,
      config: {
        systemInstruction:
          "Answer accurately and thoroughly in a warm, friendly conversational tone using Google Search results with no markdown.",
        tools: [{ googleSearch: {} }],
      },
    });

    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
    const sources = extractGroundingSources(chunks);
    const answer = (response.text ?? "").trim() || "I found information on that topic.";
    return { answer, sources };
  } catch (err) {
    const liveNews = await newsPromise;
    if (liveNews?.ok && liveNews.articles.length > 0) {
      const spokenSummary = liveNews.articles
        .slice(0, 4)
        .map((a) => `${a.title}, reported by ${a.publisher}`)
        .join(". ");
      return {
        answer: `Here are the latest ${liveNews.editionLabel} headlines: ${spokenSummary}.`,
        sources: liveNews.articles.slice(0, 6).map((a) => ({ title: a.title, uri: a.url })),
      };
    }
    throw err;
  }
}

function getTimeOfDay(): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return "morning";
  if (h >= 12 && h < 17) return "afternoon";
  if (h >= 17 && h < 21) return "evening";
  return "night";
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "25mb" }));

  void ensureFeaturesReportPdfFile(__dirname).catch((err) => {
    console.warn("[ReportPDF] Could not prebuild static PDF:", err instanceof Error ? err.message : String(err));
  });

  // ===========================================================================
  // AURA AI + HARO UNIFIED API ROUTES
  // ===========================================================================

  app.get("/api/features-report.pdf", async (req, res) => {
    try {
      const pdfBuffer = await generateFeaturesReportPdfBuffer();
      const isDownload = req.query.download === "1" || req.query.download === "true";
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `${isDownload ? "attachment" : "inline"}; filename="Haro_App_Features_Report.pdf"`
      );
      res.setHeader("Cache-Control", "no-cache");
      res.send(pdfBuffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : "Failed to generate PDF report",
      });
    }
  });

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "Haro · AURA AI Personal Assistant",
      demoMode: isDemoMode(),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  app.get("/api/voice-status", (_req, res) => {
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY);
    res.json({
      provider: geminiConfigured ? "gemini" : "none",
      geminiConfigured,
    });
  });

  // Auth: Login or Signup
  app.post("/api/auth/login", (req, res) => {
    const { email, name, education, interests, careerArea } = req.body ?? {};
    if (!email || typeof email !== "string") {
      return res.status(400).json({ error: "Email is required" });
    }
    const trimmedEmail = email.trim().slice(0, 120);
    let user = storage.getUserByEmail(trimmedEmail);
    if (!user) {
      user = storage.createUser({
        id: "user_" + Date.now(),
        name: (typeof name === "string" && name.trim()) || trimmedEmail.split("@")[0] || "Learner",
        email: trimmedEmail,
        education: typeof education === "string" ? education.trim().slice(0, 160) : "Computer Science",
        interests: Array.isArray(interests)
          ? interests.filter((x): x is string => typeof x === "string").slice(0, 10)
          : ["AI", "DSA", "Coding"],
        careerArea: typeof careerArea === "string" ? careerArea.trim().slice(0, 160) : "Technology",
        createdAt: new Date().toISOString(),
      });
    }
    return res.json({ user });
  });

  app.get("/api/auth/me", (req, res) => {
    const userId = (typeof req.query.userId === "string" && req.query.userId) || "user_abhishek";
    const user = storage.getUserById(userId);
    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }
    return res.json({ user });
  });

  // General Greeting (Hindi opening Namaskar tagline + helpful prompt)
  app.get("/api/greeting", (req, res) => {
    const parsedHour = parseInt(String(req.query.hour ?? ""), 10);
    const clientHour = Number.isFinite(parsedHour) ? parsedHour : new Date().getHours();

    let timeOfDay = "day";
    if (clientHour >= 5 && clientHour < 12) {
      timeOfDay = "morning";
    } else if (clientHour >= 12 && clientHour < 17) {
      timeOfDay = "afternoon";
    } else if (clientHour >= 17 && clientHour < 21) {
      timeOfDay = "evening";
    } else {
      timeOfDay = "night";
    }

    const hindiGreeting = "नमस्कार!";
    const tagline = "मेरे प्यारे भारतवासियों! आज मैं आपसे कुछ कहना चाहता हूँ…";
    const followUpLine = "तो बताइए, आज आप क्या जानना चाहते हैं? मैं आपकी मदद कैसे कर सकता हूँ?";
    const spokenGreeting = `${hindiGreeting} ${tagline} ${followUpLine}`;

    res.json({
      hindiGreeting,
      tagline,
      spokenGreeting,
      greeting: `${hindiGreeting} ${tagline}\n${followUpLine}`,
      language: "hi-IN",
      name: "",
      timeOfDay,
      hasPreviousContext: false,
    });
  });

  // AURA RAG + Adaptive Tutor Chat Processing
  app.post("/api/chat", async (req, res) => {
    try {
      const {
        userId = "user_abhishek",
        userMessage,
        conversationHistory = [],
        imageAttachment,
        documentAttachment,
        enableWebSearch = true,
        languageMode = "auto",
        previousVisualContext = null,
        interruptedContext = null,
        skipClarification = false,
      } = req.body ?? {};

      if (!userMessage && !imageAttachment && !documentAttachment) {
        return res.status(400).json({ error: "Message or attachment required" });
      }

      const safeUserId = typeof userId === "string" ? userId : "user_abhishek";
      const allMemories = storage.getUserMemories(safeUserId);
      const lower = (typeof userMessage === "string" ? userMessage : "").toLowerCase();
      const relevantMemories = allMemories
        .filter((m) => {
          const memContent = m.content.toLowerCase();
          return (
            m.category === "GOAL" ||
            m.category === "PREFERENCE" ||
            lower.split(" ").some((w) => w.length > 3 && memContent.includes(w))
          );
        })
        .slice(0, 6);

      const learningProfile = storage.getUserTopics(safeUserId);

      const result = await processAuraChat({
        userId: safeUserId,
        userMessage: typeof userMessage === "string" ? userMessage : "",
        conversationHistory: Array.isArray(conversationHistory) ? conversationHistory : [],
        relevantMemories,
        learningProfile,
        imageAttachment,
        documentAttachment,
        enableWebSearch: Boolean(enableWebSearch),
        languageMode: typeof languageMode === "string" ? languageMode : "auto",
        previousVisualContext:
          previousVisualContext && typeof previousVisualContext === "object"
            ? previousVisualContext
            : null,
        interruptedContext: interruptedContext && typeof interruptedContext === "object" ? interruptedContext : null,
        skipClarification: Boolean(skipClarification),
      });

      return res.json(result);
    } catch (err: unknown) {
      console.warn(
        "[AURA] Notice in /api/chat, using resilient fallback:",
        err instanceof Error ? err.message : String(err)
      );
      return res.json({
        text: "I'm right here with you. What would you like to ask next?",
        language: "en",
      });
    }
  });

  // Streaming SSE Chat Endpoint (/api/chat-stream) for real-time interactive responses
  app.post("/api/chat-stream", async (req, res) => {
    const {
      userId = "default",
      userMessage,
      conversationHistory = [],
      imageAttachment,
      documentAttachment,
      enableWebSearch = true,
      languageMode = "auto",
      previousVisualContext = null,
      interruptedContext = null,
      skipClarification = false,
    } = req.body ?? {};

    if (!userMessage && !imageAttachment && !documentAttachment) {
      return res.status(400).json({ error: "Message or attachment required" });
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();

    let closed = false;
    res.on("close", () => {
      closed = true;
    });

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!closed && !res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const safeUserId = typeof userId === "string" ? userId : "default";
      const allMemories = storage.getUserMemories(safeUserId);
      const lower = (typeof userMessage === "string" ? userMessage : "").toLowerCase();
      const relevantMemories = allMemories
        .filter((m) => {
          const memContent = m.content.toLowerCase();
          return (
            m.category === "GOAL" ||
            m.category === "PREFERENCE" ||
            lower.split(" ").some((w) => w.length > 3 && memContent.includes(w))
          );
        })
        .slice(0, 6);
      const learningProfile = storage.getUserTopics(safeUserId);

      const result = await processAuraChatStream(
        {
          userId: safeUserId,
          userMessage: typeof userMessage === "string" ? userMessage : "",
          conversationHistory: Array.isArray(conversationHistory) ? conversationHistory : [],
          relevantMemories,
          learningProfile,
          imageAttachment,
          documentAttachment,
          enableWebSearch: Boolean(enableWebSearch),
          languageMode: typeof languageMode === "string" ? languageMode : "auto",
          previousVisualContext:
            previousVisualContext && typeof previousVisualContext === "object"
              ? previousVisualContext
              : null,
          interruptedContext: interruptedContext && typeof interruptedContext === "object" ? interruptedContext : null,
          skipClarification: Boolean(skipClarification),
        },
        (visibleText) => {
          sendEvent({ type: "chunk", text: visibleText });
        }
      );

      sendEvent({ type: "done", ...result });
      if (!res.writableEnded) res.end();
    } catch (err: unknown) {
      console.warn(
        "[AURA] Notice in /api/chat-stream, using resilient fallback:",
        err instanceof Error ? err.message : String(err)
      );
      sendEvent({
        type: "done",
        text: "I'm right here with you. What would you like to ask next?",
        language: "en",
      });
      if (!res.writableEnded) res.end();
    }
  });

  // AURA Text-To-Speech (/api/tts) with Gemini TTS + Gemini Live Charon fallback
  app.post("/api/tts", async (req, res) => {
    try {
      const text = typeof req.body?.text === "string" ? req.body.text : "";
      const requestedVoice = typeof req.body?.voiceName === "string" ? req.body.voiceName : "Charon";
      const voiceName: VoiceName = ALLOWED_VOICES.includes(requestedVoice as VoiceName)
        ? (requestedVoice as VoiceName)
        : "Charon";

      if (!text.trim()) {
        return res.status(400).json({ error: "Text is required for TTS" });
      }

      const spokenText = prepareTextForSpeech(text);
      const cacheKey = `aura:${voiceName}:${spokenText.trim()}`;
      const cached = audioCache.get(cacheKey);
      if (cached) {
        return res.json({ audio: cached, format: "audio/wav", voiceName });
      }

      const result = await generateGeminiSpeech(spokenText, voiceName);
      if (result.audio) {
        setBoundedCache(cacheKey, result.audio);
        return res.json({ audio: result.audio, format: "audio/wav", voiceName });
      }

      if (process.env.GEMINI_API_KEY && !result.quotaExceeded) {
        try {
          const liveAudio = await synthesizeWithGeminiLive(
            spokenText.slice(0, 600),
            voiceName,
            STYLE_PROMPTS.warm
          );
          if (liveAudio) {
            setBoundedCache(cacheKey, liveAudio);
            return res.json({ audio: liveAudio, format: "audio/wav", voiceName });
          }
        } catch {
          // Fall through cleanly to browser SpeechSynthesis
        }
      }

      return res.json({
        fallback: true,
        quotaExceeded: Boolean(result.quotaExceeded),
        message: "Use browser SpeechSynthesis for low-latency audio",
      });
    } catch (err: unknown) {
      console.log(
        "[AURA] TTS endpoint fallback to browser voice:",
        err instanceof Error ? err.message : String(err)
      );
      return res.json({ fallback: true });
    }
  });

  // Unified Audio Speech Transcription (/api/transcribe):
  // Supports both JSON `{ audio, mimeType }` (AURA) / `{ audioBase64, mimeType }` and raw binary audio buffers (Haro)
  app.post(
    "/api/transcribe",
    express.raw({
      type: ["audio/*", "application/octet-stream"],
      limit: "8mb",
    }),
    async (req, res) => {
      try {
        let base64Audio = "";
        let mimeType = "audio/webm";

        if (Buffer.isBuffer(req.body)) {
          if (req.body.length < 100) {
            return res.status(400).json({
              error: "Audio clip was empty or too short to transcribe.",
              code: "EMPTY_AUDIO_INPUT",
              text: "",
            });
          }
          base64Audio = req.body.toString("base64");
          mimeType = (req.headers["x-audio-mime"] as string | undefined) || "audio/webm";
        } else if (req.body && typeof req.body === "object") {
          const bodyObj = req.body as { audio?: unknown; audioBase64?: unknown; mimeType?: unknown };
          if (typeof bodyObj.audio === "string") {
            base64Audio = bodyObj.audio;
          } else if (typeof bodyObj.audioBase64 === "string") {
            base64Audio = bodyObj.audioBase64;
          }
          if (typeof bodyObj.mimeType === "string") {
            mimeType = bodyObj.mimeType;
          }
        }

        if (!base64Audio) {
          return res.status(400).json({ error: "Audio data is required", text: "" });
        }

        const result = await transcribeAudio(base64Audio, mimeType);
        return res.json({ ...result, provider: "gemini" });
      } catch (err: unknown) {
        console.log(
          "[AURA] Transcription route notice:",
          err instanceof Error ? err.message : String(err)
        );
        return res.json({ text: "" });
      }
    }
  );

  // Isolated Code Execution Sandbox Endpoint (Python / JS)
  app.post("/api/execute-code", async (req, res) => {
    try {
      const code = typeof req.body?.code === "string" ? req.body.code : "";
      const language = typeof req.body?.language === "string" ? req.body.language : "python";
      const stdin = typeof req.body?.stdin === "string" ? req.body.stdin : undefined;
      if (!code) {
        return res.status(400).json({ error: "Code is required for execution" });
      }
      const result = await executeCode(language, code, stdin);
      return res.json(result);
    } catch (err: unknown) {
      return res.status(500).json({
        success: false,
        stdout: "",
        stderr: err instanceof Error ? err.message : "Execution error in sandbox",
        exitCode: 1,
        executionTimeMs: 0,
        language: typeof req.body?.language === "string" ? req.body.language : "python",
      });
    }
  });

  // Serve persisted conversation/generated images cleanly from disk
  app.get("/api/images/:fileName", (req, res) => {
    const filePath = storage.getImageFilePath(req.params.fileName);
    if (!filePath) {
      return res.status(404).json({ error: "Image not found" });
    }
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    return res.sendFile(filePath);
  });

  // Image Generation Endpoint (Gemini image models + optional Cloudflare Workers AI fallback)
  app.post("/api/generate-image", async (req, res) => {
    try {
      const cleanPrompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
      if (!cleanPrompt) {
        return res.status(400).json({ success: false, error: "Prompt is required" });
      }

      const rawTitle = typeof req.body?.title === "string" ? req.body.title.trim() : "";
      let resolvedTitle = rawTitle;
      if (!resolvedTitle) {
        resolvedTitle =
          cleanPrompt.length > 35
            ? cleanPrompt.slice(0, 35).replace(/\s+\S*$/, "") + "..."
            : cleanPrompt;
        resolvedTitle = resolvedTitle.charAt(0).toUpperCase() + resolvedTitle.slice(1);
      }

      const aspectRatio =
        typeof req.body?.aspectRatio === "string" && req.body.aspectRatio.trim()
          ? req.body.aspectRatio.trim()
          : undefined;
      const imageSize =
        typeof req.body?.imageSize === "string" && req.body.imageSize.trim()
          ? req.body.imageSize.trim()
          : undefined;

      const result = await generateGeminiImage(cleanPrompt, { aspectRatio, imageSize });
      if (result.success && result.imageUrl) {
        const persistedUrl = storage.saveImageDataUrl(result.imageUrl, "gen");
        return res.json({
          success: true,
          imageUrl: persistedUrl,
          mimeType: result.mimeType,
          prompt: cleanPrompt,
          title: resolvedTitle,
        });
      }

      const isSafety = Boolean(result.safetyBlocked);
      const isQuota = result.error?.includes("Quota") || result.error?.includes("429");
      const statusCode = isSafety ? 400 : isQuota ? 429 : 500;
      return res.status(statusCode).json({
        success: false,
        safetyBlocked: isSafety,
        error: result.error || "Failed to generate image",
        prompt: cleanPrompt,
        title: resolvedTitle,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : "Failed to generate image",
      });
    }
  });

  // Image Editing Endpoint (modifies an existing generated/uploaded image directly)
  app.post("/api/edit-image", async (req, res) => {
    try {
      const baseImageUrl = typeof req.body?.baseImageUrl === "string" ? req.body.baseImageUrl.trim() : "";
      const editInstruction =
        typeof req.body?.editInstruction === "string" ? req.body.editInstruction.trim() : "";
      const originalPrompt =
        typeof req.body?.originalPrompt === "string" ? req.body.originalPrompt.trim() : "";
      const originalTitle =
        typeof req.body?.originalTitle === "string" && req.body.originalTitle.trim()
          ? req.body.originalTitle.trim()
          : "Edited Artwork";

      if (!editInstruction) {
        return res.status(400).json({ success: false, error: "Edit instruction is required" });
      }
      if (!baseImageUrl) {
        return res.status(400).json({ success: false, error: "Source image URL is required" });
      }

      const result = await editGeminiImage(baseImageUrl, editInstruction, originalPrompt);
      if (result.success && result.imageUrl) {
        const persistedUrl = storage.saveImageDataUrl(result.imageUrl, "edit");
        return res.json({
          success: true,
          imageUrl: persistedUrl,
          mimeType: result.mimeType,
          prompt: result.prompt || `${originalPrompt} (${editInstruction})`,
          title: `${originalTitle.replace(/\s*\(Edited\)$/i, "")} (Edited)`,
        });
      }

      const isSafety = Boolean(result.safetyBlocked);
      const statusCode = isSafety ? 400 : 500;
      return res.status(statusCode).json({
        success: false,
        safetyBlocked: isSafety,
        error: result.error || "Failed to edit image",
      });
    } catch (err: unknown) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : "Failed to edit image",
      });
    }
  });

  // Real Web Photo Extraction & Search Endpoint (Wikipedia, Wikimedia, Google Search pages, or direct webpage URL)
  app.post("/api/fetch-real-image", async (req, res) => {
    try {
      const query = typeof req.body?.query === "string" ? req.body.query.trim() : "";
      const targetUrl = typeof req.body?.targetUrl === "string" ? req.body.targetUrl.trim() : undefined;

      if (!query && !targetUrl) {
        return res.status(400).json({ success: false, error: "A photo search query or webpage URL is required." });
      }

      const result = await fetchRealWebPhoto({ query, targetUrl });
      return res.status(result.success ? 200 : 404).json(result);
    } catch (err: unknown) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : "Failed to fetch real web photo",
      });
    }
  });

  // Interactive Quiz & Flashcard Endpoints
  app.post("/api/quiz/generate", async (req, res) => {
    try {
      const userId = typeof req.body?.userId === "string" ? req.body.userId : "default";
      const topicOrPrompt = typeof req.body?.topic === "string" ? req.body.topic : "";
      const conversationHistory = Array.isArray(req.body?.conversationHistory)
        ? req.body.conversationHistory
        : [];
      const { introText, quiz } = await generateAdaptiveQuiz({
        client: getSharedGeminiClient(),
        userId,
        topicOrPrompt,
        conversationHistory,
      });
      return res.json({
        success: true,
        introText,
        quiz,
      });
    } catch (err: unknown) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : "Failed to generate quiz",
      });
    }
  });

  app.post("/api/quiz/record", (req, res) => {
    try {
      const { userId = "default", topic = "General", correct, conceptTag, question } = req.body ?? {};
      const updated = recordQuizOutcome({
        userId: String(userId),
        topic: String(topic),
        correct: Boolean(correct),
        conceptTag: typeof conceptTag === "string" ? conceptTag : undefined,
        question: typeof question === "string" ? question : undefined,
      });
      return res.json({ success: true, topic: updated });
    } catch (err: unknown) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : "Failed to record quiz result",
      });
    }
  });

  // Universal Exam & Interview Test Studio Endpoints
  app.get("/api/tests", (req, res) => {
    const userId = (typeof req.query.userId === "string" && req.query.userId.trim()) || "default";
    return res.json({ success: true, tests: storage.getUserTests(userId) });
  });

  app.get("/api/tests/:id", (req, res) => {
    const userId = (typeof req.query.userId === "string" && req.query.userId.trim()) || "default";
    const test = storage.getTestById(userId, req.params.id);
    if (!test) {
      return res.status(404).json({ success: false, error: "Saved test not found" });
    }
    return res.json({ success: true, test });
  });

  app.delete("/api/tests/:id", (req, res) => {
    const userId = (typeof req.query.userId === "string" && req.query.userId.trim()) || "default";
    const deleted = storage.deleteExamTest(userId, req.params.id);
    return res.json({ success: deleted });
  });

  app.post("/api/tests/generate", async (req, res) => {
    try {
      const userId =
        typeof req.body?.userId === "string" && req.body.userId.trim() ? req.body.userId.trim() : "default";
      const topic = typeof req.body?.topic === "string" ? req.body.topic.trim() : "";
      const examFocus =
        typeof req.body?.examFocus === "string" && req.body.examFocus.trim()
          ? req.body.examFocus.trim()
          : "Universal (Exam & Interview)";
      const counts = normalizeExamCounts(req.body?.counts || {});
      const { introText, test } = await generateExamTest({
        client: getSharedGeminiClient(),
        userId,
        topic: topic || "Core Computer Science",
        examFocus,
        counts,
      });
      return res.json({ success: true, introText, test });
    } catch (err: unknown) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : "Failed to generate exam test",
      });
    }
  });

  app.post("/api/tests/validate", async (req, res) => {
    try {
      const userId =
        typeof req.body?.userId === "string" && req.body.userId.trim() ? req.body.userId.trim() : "default";
      const topic = typeof req.body?.topic === "string" ? req.body.topic.trim() : "Core Concepts";
      const question = req.body?.question;
      const userAnswer = typeof req.body?.userAnswer === "string" ? req.body.userAnswer : "";
      if (!question || typeof question !== "object") {
        return res.status(400).json({ success: false, error: "Question object is required." });
      }
      const validation = await validateExamAnswerWithAI({
        client: getSharedGeminiClient(),
        userId,
        topic,
        question,
        userAnswer,
      });
      return res.json({ success: true, validation });
    } catch (err: unknown) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : "Failed to validate answer",
      });
    }
  });

  app.post("/api/tests/more-like-this", async (req, res) => {
    try {
      const userId =
        typeof req.body?.userId === "string" && req.body.userId.trim() ? req.body.userId.trim() : "default";
      const testId = typeof req.body?.testId === "string" ? req.body.testId.trim() : undefined;
      const baseQuestion = req.body?.baseQuestion;
      const count = typeof req.body?.count === "number" ? req.body.count : 1;
      if (!baseQuestion || typeof baseQuestion !== "object") {
        return res.status(400).json({ success: false, error: "baseQuestion is required." });
      }
      const result = await generateSimilarQuestionsFromItem({
        client: getSharedGeminiClient(),
        userId,
        testId,
        baseQuestion,
        count,
      });
      return res.json({ success: true, ...result });
    } catch (err: unknown) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : "Failed to generate similar questions",
      });
    }
  });

  app.post("/api/tests/attempt", (req, res) => {
    try {
      const userId =
        typeof req.body?.userId === "string" && req.body.userId.trim() ? req.body.userId.trim() : "default";
      const testId = typeof req.body?.testId === "string" ? req.body.testId.trim() : "";
      const attempt = req.body?.attempt;
      if (!testId || !attempt || typeof attempt !== "object") {
        return res.status(400).json({ success: false, error: "testId and attempt payload are required." });
      }
      const updated = storage.recordExamAttempt(userId, testId, {
        attemptId: typeof attempt.attemptId === "string" ? attempt.attemptId : `att_${Date.now()}`,
        attemptedAt: typeof attempt.attemptedAt === "string" ? attempt.attemptedAt : new Date().toISOString(),
        totalQuestions: Number(attempt.totalQuestions) || 0,
        answeredCount: Number(attempt.answeredCount) || 0,
        scoreAwarded: Number(attempt.scoreAwarded) || 0,
        totalMarks: Number(attempt.totalMarks ?? attempt.maxMarks) || 0,
      });
      if (!updated) {
        return res.status(404).json({ success: false, error: "Test not found" });
      }
      return res.json({ success: true, test: updated });
    } catch (err: unknown) {
      return res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : "Failed to save test attempt",
      });
    }
  });

  // Memory endpoints
  app.get("/api/memory", (req, res) => {
    const userId = (typeof req.query.userId === "string" && req.query.userId) || "user_abhishek";
    const memories = storage.getUserMemories(userId);
    res.json({ memories });
  });

  app.post("/api/memory", (req, res) => {
    const { userId = "user_abhishek", category, title, content, confidence = 0.9, source = "User edited" } =
      req.body ?? {};
    if (!content || !category) {
      return res.status(400).json({ error: "Category and content are required" });
    }
    const mem = storage.addMemory({
      userId: String(userId),
      category,
      title: typeof title === "string" && title.trim() ? title.trim() : `${category} Note`,
      content: String(content),
      confidence: typeof confidence === "number" ? confidence : 0.9,
      source: typeof source === "string" ? source : "User edited",
    });
    return res.json({ memory: mem });
  });

  app.put("/api/memory/:id", (req, res) => {
    const { id } = req.params;
    const { userId = "user_abhishek", title, content, category } = req.body ?? {};
    const updated = storage.updateMemory(id, String(userId), { title, content, category });
    if (!updated) {
      return res.status(404).json({ error: "Memory item not found" });
    }
    return res.json({ memory: updated });
  });

  app.delete("/api/memory/:id", (req, res) => {
    const { id } = req.params;
    const userId = (typeof req.query.userId === "string" && req.query.userId) || "user_abhishek";
    const success = storage.deleteMemory(id, userId);
    res.json({ success });
  });

  app.delete("/api/memory-clear", (req, res) => {
    const userId = (typeof req.query.userId === "string" && req.query.userId) || "user_abhishek";
    storage.clearUserMemories(userId);
    res.json({ success: true, message: "All memories cleared" });
  });

  // Learning Endpoints
  app.get("/api/learning", (req, res) => {
    const userId = (typeof req.query.userId === "string" && req.query.userId) || "user_abhishek";
    const topics = storage.getUserTopics(userId);
    const mistakes = storage.getUserMistakes(userId);
    const strong = topics.filter((t) => t.level === "strong");
    const developing = topics.filter((t) => t.level === "developing");
    const needsPractice = topics.filter((t) => t.level === "needs_practice");
    const revisionRecommended = topics.filter((t) => t.needsRevision);
    res.json({
      topics,
      strong,
      developing,
      needsPractice,
      revisionRecommended,
      mistakes,
    });
  });

  app.post("/api/learning/quiz-result", (req, res) => {
    const { userId = "user_abhishek", topic, isCorrect, mistakeDescription } = req.body ?? {};
    const safeUserId = String(userId);
    const safeTopic = typeof topic === "string" ? topic : "General";
    const topics = storage.getUserTopics(safeUserId);
    const existing = topics.find((t) => t.topic.toLowerCase() === safeTopic.toLowerCase());
    const attempted = (existing?.questionsAttempted || 0) + 1;
    const correct = (existing?.correct || 0) + (isCorrect ? 1 : 0);
    const ratio = correct / attempted;
    let level: "strong" | "developing" | "needs_practice" = "developing";
    if (attempted >= 5) {
      if (ratio >= 0.8) level = "strong";
      else if (ratio < 0.55) level = "needs_practice";
    }
    const updated = storage.updateUserTopic(safeUserId, safeTopic, {
      questionsAttempted: attempted,
      correct,
      level,
      lastStudied: new Date().toISOString(),
      needsRevision: !isCorrect,
    });
    if (!isCorrect && mistakeDescription) {
      storage.addMistake({
        userId: safeUserId,
        subject: "Practice",
        topic: safeTopic,
        mistakeDescription: String(mistakeDescription),
        revised: false,
      });
    }
    res.json({ topic: updated });
  });

  app.post("/api/learning/mark-revised", (req, res) => {
    const { id, userId = "user_abhishek" } = req.body ?? {};
    storage.markMistakeRevised(String(id), String(userId));
    res.json({ success: true });
  });

  // Notes Endpoints
  app.get("/api/notes", (req, res) => {
    const userId = (typeof req.query.userId === "string" && req.query.userId) || "user_abhishek";
    const notes = storage.getUserNotes(userId);
    res.json({ notes });
  });

  app.post("/api/notes", (req, res) => {
    const {
      userId = "user_abhishek",
      title,
      content,
      tags = [],
      visualContent,
      sourceSessionTitle,
    } = req.body ?? {};
    if (!content) {
      return res.status(400).json({ error: "Content is required" });
    }
    const note = storage.addNote({
      userId: String(userId),
      title: typeof title === "string" && title.trim() ? title.trim() : "Voice Note",
      content: String(content),
      tags: Array.isArray(tags) ? tags.map(String) : [],
      ...(visualContent && typeof visualContent === "object" ? { visualContent } : {}),
      ...(typeof sourceSessionTitle === "string" && sourceSessionTitle.trim()
        ? { sourceSessionTitle: sourceSessionTitle.trim() }
        : {}),
    });
    return res.json({ note });
  });

  app.delete("/api/notes/:id", (req, res) => {
    const { id } = req.params;
    const userId = (typeof req.query.userId === "string" && req.query.userId) || "user_abhishek";
    const success = storage.deleteNote(id, userId);
    res.json({ success });
  });

  // Conversation History Endpoints
  app.get("/api/history", (req, res) => {
    const userId = (typeof req.query.userId === "string" && req.query.userId) || "user_abhishek";
    const convs = storage.getUserConversations(userId);
    res.json({ conversations: convs });
  });

  app.post("/api/history/save", (req, res) => {
    const { userId = "user_abhishek", id, convId, title, messages } = req.body ?? {};
    const resolvedConvId =
      typeof convId === "string" && convId.trim()
        ? convId.trim()
        : typeof id === "string" && id.trim()
          ? id.trim()
          : "conv_" + Date.now();
    const savedMessages = storage.saveConversation(
      String(userId),
      resolvedConvId,
      typeof title === "string" ? title : "Conversation",
      Array.isArray(messages) ? messages : []
    );
    res.json({ success: true, id: resolvedConvId, messages: savedMessages });
  });

  app.delete("/api/history/:id", (req, res) => {
    const { id } = req.params;
    const userId = (typeof req.query.userId === "string" && req.query.userId) || "user_abhishek";
    const success = storage.deleteConversation(userId, id);
    res.json({ success });
  });

  // Daily Briefing
  app.get("/api/briefing", (req, res) => {
    const userId = (typeof req.query.userId === "string" && req.query.userId) || "user_abhishek";
    const user = storage.getUserById(userId);
    const topics = storage.getUserTopics(userId);
    const notes = storage.getUserNotes(userId);
    const memories = storage.getUserMemories(userId);
    const goals = memories.filter((m) => m.category === "GOAL");
    const weakTopics = topics.filter((t) => t.level === "needs_practice" || t.needsRevision);
    const text = `Good ${getTimeOfDay()}, ${user?.name || "there"}. You've got ${goals.length > 0 ? goals[0].content : "active learning goals"}. I recommend dedicating 30 minutes to ${weakTopics.length > 0 ? weakTopics[0].topic : "DSA revision"} today to solidify your grasp.`;
    res.json({
      text,
      goals: goals.map((g) => g.content),
      priorityTopics: weakTopics.map((t) => t.topic),
      pendingNotes: notes.slice(0, 3),
    });
  });

  // Fast single-hop streaming voice turn (Audio -> Transcript + Reply + Streaming PCM TTS over NDJSON)
  app.post("/api/voice-turn", async (req, res) => {
    const rawAudioBase64 =
      typeof req.body?.audioBase64 === "string" ? req.body.audioBase64 : "";
    if (!rawAudioBase64 || rawAudioBase64.length < 150 || rawAudioBase64.length > 6_500_000) {
      res.status(400).json({
        error: "Audio clip was empty or invalid.",
        code: "INVALID_AUDIO_INPUT",
      });
      return;
    }

    const rawMime = typeof req.body?.mimeType === "string" ? req.body.mimeType : "audio/wav";
    const allowedMimes = new Set([
      "audio/webm",
      "audio/ogg",
      "audio/wav",
      "audio/mpeg",
      "audio/mp4",
    ]);
    const baseMime = rawMime.split(";")[0].trim().toLowerCase();
    const mimeType = allowedMimes.has(baseMime) ? baseMime : "audio/wav";

    const rawVoice = typeof req.body?.voiceName === "string" ? req.body.voiceName : "Charon";
    const rawStyle = typeof req.body?.style === "string" ? req.body.style : "warm";
    const avatarName = typeof req.body?.avatarName === "string" ? req.body.avatarName : "Modi";

    const voiceName: VoiceName = ALLOWED_VOICES.includes(rawVoice as VoiceName)
      ? (rawVoice as VoiceName)
      : "Charon";
    const styleKey = Object.prototype.hasOwnProperty.call(STYLE_PROMPTS, rawStyle)
      ? rawStyle
      : "warm";

    const rawHistory: unknown[] = Array.isArray(req.body?.history)
      ? req.body.history.slice(-8)
      : [];
    const historyItems = rawHistory.filter(
      (item): item is { role: string; text: string } =>
        Boolean(item) &&
        typeof (item as { role?: unknown }).role === "string" &&
        typeof (item as { text?: unknown }).text === "string"
    );

    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");

    const emit = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`${JSON.stringify(payload)}\n`);
      }
    };

    try {
      const ai = getGeminiClient();
      const aiAlpha = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        apiVersion: "v1alpha",
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      const audioPart = {
        inlineData: {
          mimeType,
          data: rawAudioBase64,
        },
      };

      const cleanTranscript = (t: string) =>
        t.replace(/^\s*(?:\d{1,2}:)?\d{2}:\d{2}(?:\.\d+)?\s+/g, "").trim();

      const isRefusal = (t: string) =>
        /\b(cannot transcribe|unable to transcribe|no audio|only the text|please attach|upload the audio|provide an audio|not provided|don't have access to the audio)\b/i.test(
          t
        );

      let transcript = "";
      for (const sttModel of ["gemini-3.1-flash-lite", "gemini-4-hydrogen"]) {
        try {
          const sttResp = await ai.models.generateContent({
            model: sttModel,
            contents: {
              parts: [
                audioPart,
                {
                  text: "Transcribe the human speech in this audio clip verbatim. Return only the exact spoken words, or an empty string if silent.",
                },
              ],
            },
          });
          const candidate = cleanTranscript(sttResp.text ?? "");
          if (candidate && !isRefusal(candidate)) {
            transcript = candidate;
            break;
          }
        } catch (err: unknown) {
          const st = (err as { status?: number })?.status;
          if (st === 401 || st === 403) throw err;
        }
      }

      if (!transcript) {
        emit({ type: "silent" });
        res.end();
        return;
      }

      emit({ type: "transcript", text: transcript });

      const needsWeather = detectWeatherIntent(transcript);
      const needsCricket = !needsWeather && detectCricketIntent(transcript);
      const needsMarket = !needsWeather && !needsCricket && detectMarketIntent(transcript);
      const needsLiveNews = !needsWeather && !needsCricket && !needsMarket && detectNewsIntent(transcript);

      const [liveWeather, liveCricket, liveMarket, liveNews] = await Promise.all([
        needsWeather ? fetchLiveWeather(transcript) : Promise.resolve(null),
        needsCricket ? fetchLiveCricketScores(transcript) : Promise.resolve(null),
        needsMarket ? fetchLiveMarketData(transcript) : Promise.resolve(null),
        needsLiveNews ? fetchLiveNewsSources(transcript) : Promise.resolve(null),
      ]);

      const needsLiveSearch =
        needsLiveNews ||
        needsWeather ||
        needsCricket ||
        needsMarket ||
        /\b(weather|forecast|news|today|tonight|yesterday|tomorrow|latest|current|currently|right now|live|score|match|price|stock|bitcoin|crypto|exchange rate|election|2024|2025|2026|trending|happening)\b/i.test(
          transcript
        );

      const liveContextSnippet =
        liveWeather?.ok && liveWeather.extractedPage
          ? liveWeather.extractedPage.textContent
          : liveCricket?.ok && liveCricket.extractedPage
            ? liveCricket.extractedPage.textContent
            : liveMarket?.ok && liveMarket.extractedPage
              ? liveMarket.extractedPage.textContent
              : liveNews?.ok && liveNews.extractedPage
                ? liveNews.extractedPage.textContent
                : "";

      const transcriptWithNews = liveContextSnippet
        ? `${liveContextSnippet}\n\nSummarize these live facts warmly aloud in plain speech (no markdown bullets or asterisks).\nUser asked: ${transcript}`
        : transcript;

      const contents = [
        ...historyItems.map((item) => ({
          role: item.role === "assistant" ? "model" : "user",
          parts: [{ text: item.text.slice(0, 600) }],
        })),
        { role: "user", parts: [{ text: transcriptWithNews }] },
      ];

      let reply = "";
      let sources: GroundingSource[] =
        liveNews?.ok && liveNews.articles.length > 0
          ? liveNews.articles.slice(0, 5).map((a) => ({ title: a.title, uri: a.url }))
          : liveWeather?.ok && liveWeather.weatherData
            ? [{ title: `${liveWeather.weatherData.locationName} Weather`, uri: liveWeather.weatherData.sourceUrl }]
            : liveCricket?.ok && liveCricket.cricketData
              ? [{ title: liveCricket.cricketData.title, uri: liveCricket.cricketData.sourceUrl }]
              : liveMarket?.ok && liveMarket.marketData
                ? [{ title: liveMarket.marketData.title, uri: liveMarket.marketData.sourceUrl }]
                : [];

      if (needsLiveSearch) {
        try {
          const searchResp = await ai.models.generateContent({
            model: "gemini-4-hydrogen",
            contents,
            config: {
              systemInstruction: buildSystemInstruction(avatarName, styleKey),
              tools: [{ googleSearch: {} }],
            },
          });
          reply = (searchResp.text ?? "").trim();
          const grounded = extractGroundingSources(
            searchResp.candidates?.[0]?.groundingMetadata?.groundingChunks
          );
          if (grounded.length > 0) {
            sources = grounded;
          }
        } catch {}
      }

      if (!reply) {
        try {
          const fastResp = await ai.models.generateContent({
            model: "gemini-3.1-flash-lite",
            contents,
            config: {
              systemInstruction: buildSystemInstruction(avatarName, styleKey),
            },
          });
          reply = (fastResp.text ?? "").trim();
        } catch (err: unknown) {
          const st = (err as { status?: number })?.status;
          if (st === 401 || st === 403) throw err;
          try {
            const fallbackResp = await ai.models.generateContent({
              model: "gemini-4-hydrogen",
              contents,
              config: {
                systemInstruction: buildSystemInstruction(avatarName, styleKey),
              },
            });
            reply = (fallbackResp.text ?? "").trim();
          } catch (innerErr) {
            if (liveWeather?.ok && liveWeather.weatherData) {
              reply = buildDirectWeatherReply(liveWeather.weatherData, transcript).replace(/\*\*/g, "");
            } else if (liveCricket?.ok && liveCricket.cricketData) {
              reply = buildDirectCricketReply(liveCricket.cricketData, transcript).replace(/\*\*/g, "");
            } else if (liveMarket?.ok && liveMarket.marketData) {
              reply = buildDirectMarketReply(liveMarket.marketData, transcript).replace(/\*\*/g, "");
            } else if (liveNews?.ok && liveNews.articles.length > 0) {
              reply = `Here are the latest ${liveNews.editionLabel} updates: ${liveNews.articles
                .slice(0, 4)
                .map((a) => `${a.title} via ${a.publisher}`)
                .join(". ")}.`;
            } else {
              throw innerErr;
            }
          }
        }
      }

      if (!reply) {
        reply = "Could you repeat that once more? I am listening.";
      }

      emit({ type: "reply", text: reply, sources });

      let streamedChunks = 0;
      let leftoverOddByte: Buffer | null = null;
      let isFirstChunk = true;

      try {
        const ttsStream = await aiAlpha.models.generateContentStream({
          model: "gemini-3.8-flash-lite-tts",
          contents: [{ role: "user", parts: [{ text: reply }] }],
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName } },
            },
          },
        });

        for await (const chunk of ttsStream) {
          const data = chunk.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
          if (!data) continue;
          let buf: Buffer = Buffer.from(data, "base64");
          if (isFirstChunk) {
            isFirstChunk = false;
            if (
              buf.length > 44 &&
              buf[0] === 0x52 &&
              buf[1] === 0x49 &&
              buf[2] === 0x46 &&
              buf[3] === 0x46
            ) {
              buf = buf.subarray(44);
            }
          }
          if (leftoverOddByte) {
            buf = Buffer.concat([leftoverOddByte, buf]);
            leftoverOddByte = null;
          }
          if (buf.length % 2 === 1) {
            leftoverOddByte = buf.subarray(buf.length - 1);
            buf = buf.subarray(0, buf.length - 1);
          }
          if (buf.length > 0) {
            streamedChunks += 1;
            emit({ type: "audioChunk", data: buf.toString("base64") });
          }
        }
      } catch (streamErr) {
        console.warn(
          "TTS stream fallback to unary WAV:",
          streamErr instanceof Error ? streamErr.message : String(streamErr)
        );
      }

      if (streamedChunks === 0) {
        const unary = await aiAlpha.models.generateContent({
          model: "gemini-3.8-flash-lite-tts",
          contents: [{ role: "user", parts: [{ text: reply }] }],
          config: {
            responseModalities: ["AUDIO"],
            speechConfig: {
              voiceConfig: { prebuiltVoiceConfig: { voiceName } },
            },
          },
        });
        const wavBase64 =
          unary.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (wavBase64) {
          emit({ type: "audioWav", data: wavBase64 });
        } else {
          emit({
            type: "error",
            error: "Voice studio returned an empty audio clip.",
          });
        }
      }

      emit({ type: "done" });
      res.end();
    } catch (err: unknown) {
      const formatted = formatGeminiError(err);
      emit({ type: "error", code: formatted.code, error: formatted.error });
      res.end();
    }
  });

  // Haro Studio TTS endpoint (/api/speak)
  app.post("/api/speak", async (req, res) => {
    const rawVoice =
      typeof req.body?.voiceName === "string" ? req.body.voiceName : "Charon";
    const rawStyle =
      typeof req.body?.style === "string" ? req.body.style : "warm";
    const rawText =
      typeof req.body?.text === "string" && req.body.text.trim()
        ? req.body.text.trim().slice(0, 600)
        : "How are you?";

    const voiceName: VoiceName = ALLOWED_VOICES.includes(rawVoice as VoiceName)
      ? (rawVoice as VoiceName)
      : "Charon";
    const styleKey = Object.prototype.hasOwnProperty.call(STYLE_PROMPTS, rawStyle)
      ? rawStyle
      : "warm";
    const styleDescription = STYLE_PROMPTS[styleKey];
    const cacheKey = `gemini:${voiceName}:${styleKey}:${rawText}`;

    const cached = audioCache.get(cacheKey);
    if (cached) {
      res.json({
        audioBase64: cached,
        mimeType: "audio/wav",
        voiceName,
        style: styleKey,
        provider: "gemini",
        cached: true,
      });
      return;
    }

    try {
      const ai = getGeminiClient();
      const aiAlpha = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        apiVersion: "v1alpha",
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });

      let base64Audio: string | undefined;
      let lastTtsErr: unknown = null;

      const ttsAttempts: Array<() => Promise<string | undefined>> = [
        async () => {
          const r = await aiAlpha.models.generateContent({
            model: "gemini-3.8-flash-lite-tts",
            contents: [{ role: "user", parts: [{ text: rawText }] }],
            config: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName } },
              },
            },
          });
          return r.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        },
        async () => {
          const r = await aiAlpha.models.generateContent({
            model: "gemini-3.8-flash-tts",
            contents: [{ role: "user", parts: [{ text: rawText }] }],
            config: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName } },
              },
            },
          });
          return r.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        },
        async () => {
          const r = await ai.models.generateContent({
            model: "gemini-3.8-flash-lite-tts",
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: rawText,
                    speechMetadata: { style: styleDescription },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName } },
              },
            },
          });
          return r.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        },
      ];

      for (const attempt of ttsAttempts) {
        try {
          const audio = await attempt();
          if (audio) {
            base64Audio = audio;
            break;
          }
        } catch (attemptErr: unknown) {
          lastTtsErr = attemptErr;
          const st = (attemptErr as { status?: number })?.status;
          if (st === 401 || st === 403 || st === 429) {
            throw attemptErr;
          }
        }
      }

      if (!base64Audio) {
        console.warn(
          "TTS generateContent fallback to Gemini Live:",
          lastTtsErr instanceof Error ? lastTtsErr.message : String(lastTtsErr)
        );
        base64Audio = await synthesizeWithGeminiLive(
          rawText,
          voiceName,
          styleDescription
        );
      }

      if (!base64Audio) {
        res.status(502).json({
          error: "Voice studio returned an empty audio clip. Please try again.",
          code: "EMPTY_AUDIO",
        });
        return;
      }

      setBoundedCache(cacheKey, base64Audio);

      res.json({
        audioBase64: base64Audio,
        mimeType: "audio/wav",
        voiceName,
        style: styleKey,
        provider: "gemini",
        cached: false,
      });
    } catch (err: unknown) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({
        error: formatted.error,
        code: formatted.code,
      });
    }
  });

  // Grounded conversational Q&A endpoint (/api/ask)
  app.post("/api/ask", async (req, res) => {
    const prompt =
      typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt || prompt.length > 1500) {
      res.status(400).json({
        error: "Please enter a concise question (1 to 1500 characters).",
        code: "INVALID_PROMPT",
      });
      return;
    }

    const rawStyle =
      typeof req.body?.style === "string" ? req.body.style : "warm";
    const styleKey = Object.prototype.hasOwnProperty.call(STYLE_PROMPTS, rawStyle)
      ? rawStyle
      : "warm";
    const avatarName =
      typeof req.body?.avatarName === "string" ? req.body.avatarName : "Modi";

    const rawHistory: unknown[] = Array.isArray(req.body?.history)
      ? req.body.history.slice(-8)
      : [];

    const historyItems = rawHistory.filter(
      (item): item is { role: string; text: string } =>
        Boolean(item) &&
        typeof (item as { role?: unknown }).role === "string" &&
        typeof (item as { text?: unknown }).text === "string"
    );

    const liveWeather = detectWeatherIntent(prompt) ? await fetchLiveWeather(prompt) : null;
    const liveCricket = !liveWeather && detectCricketIntent(prompt) ? await fetchLiveCricketScores(prompt) : null;
    const liveMarket = !liveWeather && !liveCricket && detectMarketIntent(prompt) ? await fetchLiveMarketData(prompt) : null;
    const liveNews = !liveWeather && !liveCricket && !liveMarket && detectNewsIntent(prompt) ? await fetchLiveNewsSources(prompt) : null;
    const askContext =
      liveWeather?.ok && liveWeather.extractedPage
        ? liveWeather.extractedPage.textContent
        : liveCricket?.ok && liveCricket.extractedPage
          ? liveCricket.extractedPage.textContent
          : liveMarket?.ok && liveMarket.extractedPage
            ? liveMarket.extractedPage.textContent
            : liveNews?.ok && liveNews.extractedPage
              ? liveNews.extractedPage.textContent
              : "";
    const promptWithNews = askContext
      ? `${askContext}\n\nSummarize these live facts conversationally and warmly without saying you lack real-time access.\nQuestion: ${prompt}`
      : prompt;

    const contents = [
      ...historyItems.map((item) => ({
        role: item.role === "assistant" ? "model" : "user",
        parts: [{ text: item.text.slice(0, 800) }],
      })),
      { role: "user", parts: [{ text: promptWithNews }] },
    ];

    try {
      const ai = getGeminiClient();
      let response;
      try {
        response = await ai.models.generateContent({
          model: "gemini-4-hydrogen",
          contents,
          config: {
            systemInstruction: buildSystemInstruction(avatarName, styleKey),
            tools: [{ googleSearch: {} }],
          },
        });
      } catch (primaryErr: unknown) {
        const primaryStatus = (primaryErr as { status?: number })?.status;
        const primaryMsg =
          primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        if (
          primaryStatus === 429 ||
          primaryStatus === 503 ||
          primaryMsg.includes("503") ||
          primaryMsg.includes("UNAVAILABLE")
        ) {
          try {
            response = await ai.models.generateContent({
              model: "gemini-3.1-flash-lite",
              contents,
              config: {
                systemInstruction: buildSystemInstruction(avatarName, styleKey),
              },
            });
          } catch (secondaryErr) {
            if (liveNews?.ok && liveNews.articles.length > 0) {
              const reply = `Here are the latest ${liveNews.editionLabel} headlines: ${liveNews.articles
                .slice(0, 5)
                .map((a, i) => `${i + 1}. ${a.title} (${a.publisher})`)
                .join(" | ")}`;
              res.json({
                reply,
                sources: liveNews.articles.slice(0, 6).map((a) => ({ title: a.title, uri: a.url })),
                provider: "live-news-rss",
              });
              return;
            }
            throw secondaryErr;
          }
        } else {
          throw primaryErr;
        }
      }

      const reply = (response.text ?? "").trim();
      if (!reply) {
        res.status(502).json({
          error: "Assistant returned an empty response. Please try again.",
          code: "EMPTY_REPLY",
        });
        return;
      }

      const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
      const groundedSources = extractGroundingSources(chunks);
      const newsSources: GroundingSource[] =
        liveNews?.ok && liveNews.articles.length > 0
          ? liveNews.articles.slice(0, 6).map((a) => ({ title: a.title, uri: a.url }))
          : [];
      const sources = [...newsSources, ...groundedSources].slice(0, 6);

      res.json({
        reply,
        sources,
        provider: "gemini",
      });
    } catch (err: unknown) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({
        error: formatted.error,
        code: formatted.code,
      });
    }
  });

  const server = http.createServer(app);

  // Dual WebSocket Bridges (noServer: true so both /api/live-assistant and /api/live coexist cleanly)
  const auraLiveWss = createLiveRelayWss();
  const haroLiveWss = new WebSocketServer({ noServer: true });

  haroLiveWss.on("connection", async (clientWs, req) => {
    let session: Awaited<ReturnType<GoogleGenAI["live"]["connect"]>> | null = null;
    let isClosing = false;
    let upstreamOpened = false;
    let errorSent = false;

    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    try {
      const url = new URL(req.url ?? "/api/live", "http://localhost");
      const rawVoice = url.searchParams.get("voiceName") ?? "Charon";
      const rawStyle = url.searchParams.get("style") ?? "warm";
      const avatarName = url.searchParams.get("avatarName") ?? "Modi";

      const voiceName: VoiceName = ALLOWED_VOICES.includes(rawVoice as VoiceName)
        ? (rawVoice as VoiceName)
        : "Charon";
      const styleKey = Object.prototype.hasOwnProperty.call(STYLE_PROMPTS, rawStyle)
        ? rawStyle
        : "warm";

      const ai = getGeminiClient();
      const liveConfig = {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: [{ functionDeclarations: [searchWebDeclaration] }],
        systemInstruction: buildSystemInstruction(avatarName, styleKey),
      };

      const liveCallbacks = {
        onopen: () => {
          upstreamOpened = true;
          safeSend({ type: "ready", voiceName });
        },
        onmessage: async (message: LiveServerMessage) => {
          if (isClosing) return;

          const serverContent = message.serverContent;
          if (serverContent?.inputTranscription?.text) {
            safeSend({
              type: "inputTranscript",
              text: serverContent.inputTranscription.text,
            });
          }
          if (serverContent?.outputTranscription?.text) {
            safeSend({
              type: "outputTranscript",
              text: serverContent.outputTranscription.text,
            });
          }

          for (const part of serverContent?.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) {
              safeSend({ type: "audio", data: part.inlineData.data });
            }
          }

          if (serverContent?.interrupted) {
            safeSend({ type: "interrupted" });
          }

          if (serverContent?.turnComplete) {
            safeSend({ type: "turnComplete" });
          }

          const functionCalls = message.toolCall?.functionCalls;
          if (functionCalls && functionCalls.length > 0 && session) {
            safeSend({ type: "thinking", active: true });
            const responses = [];
            for (const call of functionCalls) {
              if (call.name === "search_web") {
                const query =
                  typeof call.args?.query === "string" ? call.args.query : "";
                try {
                  const searchResult = await runGroundedSearchQuery(
                    ai,
                    query || "current information"
                  );
                  if (searchResult.sources.length > 0) {
                    safeSend({
                      type: "sources",
                      sources: searchResult.sources,
                    });
                  }
                  responses.push({
                    id: call.id,
                    name: call.name,
                    response: {
                      answer: searchResult.answer,
                      sources: searchResult.sources,
                    },
                  });
                } catch {
                  responses.push({
                    id: call.id,
                    name: call.name,
                    response: {
                      error: "Search lookup unavailable right now.",
                    },
                  });
                }
              }
            }
            if (responses.length > 0 && !isClosing) {
              session.sendToolResponse({ functionResponses: responses });
            }
            safeSend({ type: "thinking", active: false });
          }
        },
        onerror: (err: unknown) => {
          if (!upstreamOpened || errorSent) return;
          errorSent = true;
          const formatted = formatGeminiError(err);
          safeSend({
            type: "error",
            code: formatted.code,
            error: formatted.error,
          });
        },
        onclose: () => {
          if (upstreamOpened && !isClosing && !errorSent) {
            safeSend({ type: "closed" });
          }
        },
      };

      try {
        session = await ai.live.connect({
          model: "gemini-3.8-live",
          config: liveConfig,
          callbacks: liveCallbacks,
        });
      } catch (primaryLiveErr) {
        const msg = primaryLiveErr instanceof Error ? primaryLiveErr.message : String(primaryLiveErr);
        if (!upstreamOpened && (msg.includes("404") || msg.includes("setup") || msg.includes("Unexpected"))) {
          const aiAlpha = new GoogleGenAI({
            apiKey: process.env.GEMINI_API_KEY,
            apiVersion: "v1alpha",
            httpOptions: {
              headers: {
                "User-Agent": "aistudio-build",
              },
            },
          });
          session = await aiAlpha.live.connect({
            model: "gemini-3.8-live",
            config: liveConfig,
            callbacks: liveCallbacks,
          });
        } else {
          throw primaryLiveErr;
        }
      }
    } catch (err: unknown) {
      if (!errorSent) {
        errorSent = true;
        const formatted = formatGeminiError(err);
        const msgLower = formatted.error.toLowerCase();
        if (
          formatted.code === "GEMINI_FAILED" &&
          (msgLower.includes("404") || msgLower.includes("not found"))
        ) {
          safeSend({ type: "fallback", reason: "turn-based" });
        } else {
          safeSend({
            type: "error",
            code: formatted.code,
            error: formatted.error,
          });
        }
      }
      clientWs.close();
      return;
    }

    clientWs.on("message", (raw) => {
      if (!session || isClosing) return;
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          data?: string;
          text?: string;
        };
        if (msg.type === "audio" && typeof msg.data === "string" && msg.data.length <= 256_000) {
          session.sendRealtimeInput({
            audio: { data: msg.data, mimeType: "audio/pcm;rate=16000" },
          });
        } else if (
          msg.type === "text" &&
          typeof msg.text === "string" &&
          msg.text.trim()
        ) {
          session.sendRealtimeInput({
            text: msg.text.trim().slice(0, 1500),
          });
        }
      } catch {}
    });

    const cleanup = () => {
      if (isClosing) return;
      isClosing = true;
      if (session) {
        try {
          session.close();
        } catch {}
        session = null;
      }
    };

    clientWs.on("close", cleanup);
    clientWs.on("error", cleanup);
  });

  server.on("upgrade", (request, socket, head) => {
    const pathname = new URL(request.url || "/", "http://localhost").pathname;
    if (pathname === "/api/live-assistant") {
      auraLiveWss.handleUpgrade(request, socket, head, (ws) => {
        auraLiveWss.emit("connection", ws, request);
      });
    } else if (pathname === "/api/live") {
      haroLiveWss.handleUpgrade(request, socket, head, (ws) => {
        haroLiveWss.emit("connection", ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  const distDir = path.resolve(__dirname, "dist");
  const hasDist = fs.existsSync(path.join(distDir, "index.html"));
  const isProd = process.env.NODE_ENV === "production" && hasDist;

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get("/{*path}", (_req, res) => {
      const indexFile = path.join(distDir, "index.html");
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build output not found.");
      }
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
