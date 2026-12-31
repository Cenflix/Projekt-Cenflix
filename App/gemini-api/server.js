"use strict";

const cors = require("cors");
const express = require("express");
const { GoogleGenAI } = require("@google/genai");
const {
  DEFAULT_GEMINI_MODEL,
  parseRequest,
  rankCandidates,
  validateParseInput,
  validateSearchInput,
} = require("./gemini-search");

const port = Number(process.env.PORT) || 3000;
const geminiApiKey = process.env.GEMINI_API_KEY;
const frontendOrigin = process.env.FRONTEND_ORIGIN;
const geminiModel = process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;

if (!geminiApiKey) throw new Error("GEMINI_API_KEY must be configured.");
// Jeden lub kilka adresów stron rozdzielonych przecinkami, np.
// https://cenflix-pages.onrender.com,https://cenflix.github.io
const frontendOrigins = (frontendOrigin || "").split(",").map((o) => o.trim()).filter(Boolean);
if (!frontendOrigins.length || frontendOrigins.some((o) => new URL(o).origin !== o)) {
  throw new Error("FRONTEND_ORIGIN must list exact public website origins (comma-separated).");
}

const geminiClient = new GoogleGenAI({ apiKey: geminiApiKey });
const app = express();
const requestCounts = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 30;

app.set("trust proxy", 1);
app.use(cors({ origin: frontendOrigins }));
app.use(express.json({ limit: "256kb" }));

function rateLimit(req, res, next) {
  const now = Date.now();
  const key = req.ip;
  let entry = requestCounts.get(key);

  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
    requestCounts.set(key, entry);
  }
  entry.count += 1;

  if (entry.count > RATE_LIMIT_MAX_REQUESTS) {
    return res.status(429).json({ error: "Search rate limit exceeded. Try again shortly." });
  }

  if (requestCounts.size > 1000) {
    for (const [ip, value] of requestCounts) {
      if (now >= value.resetAt) requestCounts.delete(ip);
    }
  }
  next();
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", geminiConfigured: true, model: geminiModel });
});

app.post("/api/gemini/search", rateLimit, async (req, res) => {
  let input;
  try {
    input = validateSearchInput(req.body);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }

  try {
    const ids = await rankCandidates(geminiClient, input.query, input.candidates);
    res.json({ ids });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Gemini error.";
    console.error(`Gemini search failed: ${message.replace(geminiApiKey, "[redacted]")}`);
    res.status(502).json({ error: "Gemini search is temporarily unavailable." });
  }
});

// Rekomendacje, krok 1: opis słowami → filtry katalogu (krok 2 to /api/gemini/search).
app.post("/api/gemini/parse", rateLimit, async (req, res) => {
  let input;
  try {
    input = validateParseInput(req.body);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }

  try {
    res.json({ filters: await parseRequest(geminiClient, input.query, input.genres) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown Gemini error.";
    console.error(`Gemini parse failed: ${message.replace(geminiApiKey, "[redacted]")}`);
    res.status(502).json({ error: "Gemini is temporarily unavailable." });
  }
});

app.use((error, _req, res, next) => {
  if (error.type === "entity.too.large") {
    return res.status(413).json({ error: "Search request is too large." });
  }
  if (error instanceof SyntaxError && error.status === 400) {
    return res.status(400).json({ error: "Request body must contain valid JSON." });
  }
  next(error);
});

app.listen(port, "0.0.0.0", () => {
  console.log(`Cenflix Gemini API is listening on port ${port}.`);
});
