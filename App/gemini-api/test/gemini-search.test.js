"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  MAX_CANDIDATES,
  DEFAULT_GEMINI_MODEL,
  parseRankedIndexes,
  parseRequest,
  rankCandidates,
  sanitizeFilters,
  validateParseInput,
  validateSearchInput,
} = require("../gemini-search");

test("validates and trims query and candidate data", () => {
  assert.deepEqual(
    validateSearchInput({
      query: "  the offce ",
      candidates: [{ id: "series-1", text: "The Office | Biuro" }],
    }),
    {
      query: "the offce",
      candidates: [{ id: "series-1", text: "The Office | Biuro" }],
    },
  );
});

test("rejects invalid and oversized candidate lists", () => {
  assert.throws(() => validateSearchInput({ query: "test", candidates: [] }), /between 1 and 500/);
  assert.throws(
    () => validateSearchInput({
      query: "test",
      candidates: Array.from({ length: MAX_CANDIDATES + 1 }, (_, index) => ({
        id: `series-${index}`,
        text: "Series",
      })),
    }),
    /between 1 and 500/,
  );
  assert.throws(
    () => validateSearchInput({
      query: "test",
      candidates: [{ id: "series-1", text: "Series" }, { id: "series-1", text: "Duplicate" }],
    }),
    /unique/,
  );
});

test("parses unique in-range Gemini result indexes", () => {
  assert.deepEqual(parseRankedIndexes("3, 1, 3, 99", 3), [3, 1]);
  assert.throws(() => parseRankedIndexes("no matches", 3), /no valid candidate numbers/);
});

test("maps Gemini rankings back to catalog IDs", async () => {
  let generationRequest;
  const client = {
    models: {
      generateContent: async (request) => {
        generationRequest = request;
        return { text: "2, 1, 2" };
      },
    },
  };
  const candidates = [
    { id: "series-a", text: "First title" },
    { id: "series-b", text: "Second title" },
  ];

  assert.deepEqual(await rankCandidates(client, "second", candidates), ["series-b", "series-a"]);
  assert.equal(generationRequest.model, DEFAULT_GEMINI_MODEL);
});

test("validates parse input", () => {
  assert.deepEqual(validateParseInput({ query: "  coś krótkiego ", genres: ["Dramat", "Dramat", 5] }),
    { query: "coś krótkiego", genres: ["Dramat"] });
  assert.throws(() => validateParseInput({ query: "x".repeat(201) }), /between 1 and 200/);
});

test("sanitizes untrusted filter output", () => {
  const f = sanitizeFilters({
    genres: ["dramat", "Horror wymyślony"], genresMode: "all", animation: "animated",
    maxAge: 14, minRating: 11, maxHours: 10, maxEpisodes: 7.6, status: "ended",
    keywords: ["Czarnobyl", "", 3, "x".repeat(60)], summary: "Krótki dramat.", extra: "ignored",
  }, ["Dramat", "Komedia"]);
  assert.deepEqual(f, {
    genres: ["Dramat"], genresMode: "all", animation: "animated", maxAge: 16, minRating: null,
    maxHours: 10, maxEpisodes: 8, status: "ended", keywords: ["Czarnobyl", "x".repeat(40)], summary: "Krótki dramat.",
  });
  assert.equal(sanitizeFilters(null, []).animation, "any");
});

test("parseRequest asks for JSON and sanitizes it", async () => {
  let req;
  const client = { models: { generateContent: async (r) => { req = r; return { text: '{"genres":["Komedia"],"animation":"any","status":"any","keywords":["biuro"],"summary":"Komedia."}' }; } } };
  const f = await parseRequest(client, "śmieszne o biurze", ["Komedia"]);
  assert.equal(req.config.responseMimeType, "application/json");
  assert.deepEqual(f.genres, ["Komedia"]);
  assert.deepEqual(f.keywords, ["biuro"]);
  const bad = { models: { generateContent: async () => ({ text: "nie json" }) } };
  await assert.rejects(parseRequest(bad, "x", []), /invalid JSON/);
});
