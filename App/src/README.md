# Cenflix app

The Cenflix homepage is served by `cenflix-server.js` and uses `shows_pl.csv`
from the repository root as its catalog source.

Run the app from this directory:

```powershell
node cenflix-server.js
```

Open `http://localhost:3000`. Set the `PORT` environment variable to use a
different port.

The API currently provides:

- `GET /api/health` — server and catalog status;
- `GET /api/filters` — available genres and platforms;
- `GET /api/series?q=...&sort=popular|new&genre=...&platform=...&limit=...` —
  catalog search and filtering;
- `GET /api/series/:id` — series metadata and platform availability;
- `GET /api/plans` — subscription plan data and source metadata;
- `GET /api/series/:id/compare?profile=binging|daily|weekly|custom&episodesPerWeek=...` —
  estimated cost and monthly billing cycles.

The catalog CSV does not contain subscription prices. The app and generated
GitHub Pages site read plan prices from `baza-seriali/plany.json`, transcribed
from `Plany_Streamingowe.xlsx`. The workbook does not include a verification
date, so the UI marks this metadata as missing.

## AI-powered search (Gemini)

Search is powered by the Gemini API (`@google/genai` SDK). Instead of plain
substring matching, the server sends the user query together with a numbered
list of candidate series titles to Gemini, which returns the IDs of the most
semantically relevant entries — so misspellings, Polish/English title mixing
and loose phrasing still surface the right series. Results are always
restricted to the local `shows_pl.csv` catalog (the model only picks and
ranks existing IDs, it never invents new ones).

Configuration (environment variables):

- `GEMINI_API_KEY` — API key from [Google AI Studio](https://aistudio.google.com);
  without it the app silently falls back to local substring search;
- `GEMINI_MODEL` — optional, defaults to `gemini-2.5-flash`.

Fallback behaviour: if Gemini is unavailable (missing key, quota exceeded,
network error) the server logs the reason and serves the classic substring
search, so the app keeps working offline. The `searchProvider` field in the
`/api/series` response tells the frontend which engine answered
(`"gemini"` or `"local"`).
