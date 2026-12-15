"use strict";

const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const { GoogleGenAI } = require("@google/genai");

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const GEMINI_SOURCE_ID = "gemini";
const FALLBACK_SOURCE_ID = "local";
const MAX_GEMINI_CANDIDATES = 500;

const GEMINI_SYSTEM_PROMPT =
  "You are the ranking engine for Cenflix, a Polish TV-series streaming guide. " +
  "You receive a user query and a numbered catalog of series titles. " +
  "You return only catalog entries that match the query semantically — a user may type a Polish or English title, " +
  "an abbreviation, a slightly misspelled or reordered title. Rank the best matches first. " +
  "Never invent titles that are not in the numbered list.";

const app = express();
const port = Number(process.env.PORT) || 3000;
const publicDir = path.join(__dirname, "public");
const catalogPath = path.resolve(__dirname, "..", "..", "shows_pl.csv");
const plansPath = path.resolve(__dirname, "..", "..", "baza-seriali", "plany.json");
const planData = JSON.parse(fs.readFileSync(plansPath, "utf8"));
const plans = planData.items;

const geminiApiKey = process.env.GEMINI_API_KEY ?? "";
const geminiClient = geminiApiKey ? new GoogleGenAI({ apiKey: geminiApiKey }) : null;

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];

    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field);
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.some((value) => value !== "")) rows.push(row);
  }

  return rows;
}

function splitList(value) {
  return value ? value.split(",").map((item) => item.trim()).filter(Boolean) : [];
}

function parseOptionalBoolean(value) {
  if (value.toLowerCase() === "yes") return true;
  if (value.toLowerCase() === "no") return false;
  return null;
}

function parseOptionalNumber(value) {
  if (value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function loadCatalog() {
  const csv = fs.readFileSync(catalogPath, "utf8").replace(/^\uFEFF/, "");
  const [header, ...records] = parseCsv(csv);
  const columns = new Map(header.map((name, index) => [name, index]));
  const requiredColumns = ["Service", "Title", "Years", "Seasons", "Episodes", "Type"];

  for (const name of requiredColumns) {
    if (!columns.has(name)) throw new Error(`Missing "${name}" column in ${catalogPath}`);
  }

  const value = (record, name) => record[columns.get(name)] || "";
  const seriesById = new Map();

  for (const record of records) {
    if (value(record, "Type").toLowerCase() !== "series") continue;

    const title = value(record, "Title").trim();
    if (!title) continue;

    const imdbId = value(record, "IMDb id").trim();
    const tmdbId = value(record, "TMDB id").trim();
    const years = value(record, "Years").trim();
    const key = imdbId || tmdbId || `${title.toLowerCase()}-${years}`;
    let series = seriesById.get(key);

    if (!series) {
      const premiereYear = Number((years.match(/\d{4}/) || [])[0]) || null;
      series = {
        id: imdbId || tmdbId || key,
        title,
        originalTitle: value(record, "Original title").trim() || null,
        years,
        premiereYear,
        seasons: parseOptionalNumber(value(record, "Seasons")),
        episodes: parseOptionalNumber(value(record, "Episodes")),
        genres: splitList(value(record, "Genres")),
        rating: parseOptionalNumber(value(record, "Rating (0-100)")),
        availabilities: [],
        platforms: [],
      };
      seriesById.set(key, series);
    }

    const service = value(record, "Service").trim();
    if (!service || series.availabilities.some((item) => item.service === service)) continue;

    series.availabilities.push({
      service,
      polishAudio: parseOptionalBoolean(value(record, "Polish audio")),
      polishSubtitles: parseOptionalBoolean(value(record, "Polish subtitles")),
      audioLanguages: splitList(value(record, "Audio languages")),
      subtitleLanguages: splitList(value(record, "Subtitle languages")),
      maxQuality: value(record, "Max quality").trim() || null,
      access: value(record, "Access").trim() || null,
      leavingOn: value(record, "Leaving on").trim() || null,
      url: value(record, "Link").trim() || null,
    });
    series.platforms.push(service);
  }

  return Array.from(seriesById.values());
}

const catalog = loadCatalog();

function compareText(left, right) {
  return left.localeCompare(right, "pl", { sensitivity: "base" });
}

function filteredCatalog({ query, sort, genre, platform }) {
  const normalizedQuery = query.toLocaleLowerCase("pl");
  let results = catalog.filter((series) => {
    const matchesQuery =
      !normalizedQuery ||
      series.title.toLocaleLowerCase("pl").includes(normalizedQuery) ||
      (series.originalTitle &&
        series.originalTitle.toLocaleLowerCase("pl").includes(normalizedQuery));
    const matchesGenre = !genre || series.genres.includes(genre);
    const matchesPlatform = !platform || series.platforms.includes(platform);
    return matchesQuery && matchesGenre && matchesPlatform;
  });

  if (sort === "new") {
    results = results.sort((a, b) => (b.premiereYear || 0) - (a.premiereYear || 0) || compareText(a.title, b.title));
  } else {
    results = results.sort((a, b) => (b.rating || 0) - (a.rating || 0) || compareText(a.title, b.title));
  }
  return results;
}

async function rankWithGemini(query, candidates) {
  if (!geminiClient) throw new Error("GEMINI_API_KEY is not set.");

  const list = candidates
    .map((series, index) => `${index + 1}. ${series.title}`)
    .join("\n");
  const prompt = `User query: "${query}"\n\nCatalog:\n${list}\n\nReturn only the numbers, comma-separated, best match first.`;

  const response = await geminiClient.models.generateContent({
    model: GEMINI_MODEL,
    contents: prompt,
    config: {
      systemInstruction: GEMINI_SYSTEM_PROMPT,
      temperature: 0,
    },
  });

  const text = (response.text || "").trim();
  if (!text) throw new Error("Gemini returned an empty response.");
  const picked = new Set(
    text
      .split(/[,\s]+/)
      .map((token) => Number.parseInt(token, 10))
      .filter((number) => Number.isInteger(number) && number >= 1 && number <= candidates.length)
  );
  if (!picked.size) throw new Error("Gemini returned no recognizable catalog numbers.");

  return Array.from(picked).map((number) => candidates[number - 1]);
}

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", catalogCount: catalog.length, dataSource: "shows_pl.csv" });
});

app.get("/api/filters", (req, res) => {
  const genres = new Set();
  const platforms = new Set();
  for (const series of catalog) {
    series.genres.forEach((genre) => genres.add(genre));
    series.platforms.forEach((platform) => platforms.add(platform));
  }
  res.json({
    genres: Array.from(genres).sort(compareText),
    platforms: Array.from(platforms).sort(compareText),
  });
});

app.get("/api/series", async (req, res) => {
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const sort = typeof req.query.sort === "string" ? req.query.sort : "popular";
  const genre = typeof req.query.genre === "string" ? req.query.genre : "";
  const platform = typeof req.query.platform === "string" ? req.query.platform : "";
  const limitValue = req.query.limit === undefined ? "12" : req.query.limit;
  const limit = Number(limitValue);

  if (query.length > 100) {
    return res.status(400).json({ error: "Search query must be 100 characters or fewer." });
  }
  if (sort !== "popular" && sort !== "new") {
    return res.status(400).json({ error: 'Sort must be "popular" or "new".' });
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    return res.status(400).json({ error: "Limit must be an integer between 1 and 50." });
  }

  if (query) {
    try {
      // Semantic search: pre-filter to a manageable candidate pool, then let
      // Gemini rank the titles by meaning (misspellings, PL/EN titles, etc.).
      const candidates = catalog
        .filter((series) => !genre || series.genres.includes(genre))
        .filter((series) => !platform || series.platforms.includes(platform))
        .slice(0, MAX_GEMINI_CANDIDATES);
      const ranked = await rankWithGemini(query, candidates);

      return res.json({
        items: ranked.slice(0, limit),
        total: ranked.length,
        searchProvider: GEMINI_SOURCE_ID,
      });
    } catch (error) {
      // If Gemini is unavailable (no API key, quota, network), fall back to
      // the classic substring search so the app keeps working offline.
      console.error(`Gemini search failed, falling back to local search: ${error.message}`);
    }
  }

  const results = filteredCatalog({ query, sort, genre, platform });
  res.json({
    items: results.slice(0, limit),
    total: results.length,
    searchProvider: query ? FALLBACK_SOURCE_ID : null,
  });
});

app.get("/api/series/:id", (req, res) => {
  const series = catalog.find((item) => item.id === req.params.id);
  if (!series) return res.status(404).json({ error: "Series not found." });
  res.json(series);
});

function platformName(service) {
  if (/hbo/i.test(service) || /^max$/i.test(service)) return "Max";
  if (/disney/i.test(service)) return "Disney+";
  if (/netflix/i.test(service)) return "Netflix";
  return null;
}

app.get("/api/plans", (req, res) => {
  res.json({
    items: plans,
    source: planData.source,
    verificationDate: planData.verificationDate,
  });
});

app.get("/api/series/:id/compare", (req, res) => {
  const series = catalog.find((item) => item.id === req.params.id);
  if (!series) return res.status(404).json({ error: "Series not found." });

  const profile = typeof req.query.profile === "string" ? req.query.profile : "binging";
  const episodes = series.episodes || 0;
  let dailyEpisodes;
  let scheduleUnit;

  if (profile === "daily") {
    dailyEpisodes = 1;
    scheduleUnit = "odcinek dziennie";
  } else if (profile === "weekly") {
    dailyEpisodes = 1 / 7;
    scheduleUnit = "1 odcinek tygodniowo";
  } else if (profile === "custom") {
    const count = Number(req.query.episodesPerWeek);
    if (!Number.isFinite(count) || count < 1 || count > 70) {
      return res.status(400).json({ error: "episodesPerWeek must be a number between 1 and 70." });
    }
    dailyEpisodes = count / 7;
    scheduleUnit = `${count} odc. tygodniowo`;
  } else if (profile === "binging") {
    dailyEpisodes = 4;
    scheduleUnit = "4 odcinki dziennie";
  } else {
    return res.status(400).json({ error: 'Profile must be "binging", "daily", "weekly", or "custom".' });
  }

  if (!episodes) {
    return res.status(422).json({ error: "Episode count is missing for this series." });
  }

  const watchingDays = Math.ceil(episodes / dailyEpisodes);
  const monthlyCycles = Math.max(1, Math.ceil(watchingDays / 30));
  const availablePlatforms = new Set(
    series.availabilities.map((availability) => platformName(availability.service)).filter(Boolean),
  );

  const items = plans
    .filter((plan) => availablePlatforms.has(plan.platform))
    .map((plan) => {
      let billing = "monthly";
      let total = monthlyCycles * plan.monthly;
      let cycles = monthlyCycles;

      if (plan.yearly && watchingDays >= 300) {
        const yearlyCycles = Math.max(1, Math.ceil(watchingDays / 365));
        if (yearlyCycles * plan.yearly < total) {
          billing = "yearly";
          total = yearlyCycles * plan.yearly;
          cycles = yearlyCycles;
        }
      }

      const availability = series.availabilities.find(
        (item) => platformName(item.service) === plan.platform,
      );
      return {
        platform: plan.platform,
        plan: plan.plan,
        monthly: plan.monthly,
        yearly: plan.yearly,
        quality: plan.quality,
        ads: plan.ads,
        screens: plan.screens,
        billing,
        cycles,
        total: Number(total.toFixed(2)),
        url: availability?.url || null,
      };
    })
    .sort((left, right) => left.total - right.total);

  res.json({
    series: {
      id: series.id,
      title: series.title,
      episodes,
      seasons: series.seasons,
    },
    profile,
    scheduleUnit,
    watchingDays,
    items,
  });
});

app.use(express.static(publicDir));
app.get("/", (req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

app.listen(port, () => {
  console.log(`Cenflix is running at http://localhost:${port}`);
});
