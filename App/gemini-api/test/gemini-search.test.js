"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const {
  MAX_CANDIDATES,
  DEFAULT_GEMINI_MODEL,
  parseRankedIndexes,
  rankCandidates,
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
