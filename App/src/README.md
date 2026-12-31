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
site read plan prices from `baza-seriali/plany.json`, transcribed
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
  without it this legacy API falls back to local substring search;
- `GEMINI_MODEL` — optional, defaults to `gemini-3.5-flash-lite`.

Fallback behaviour: if Gemini is unavailable (missing key, quota exceeded,
network error) the server logs the reason and serves the classic substring
search, so the app keeps working. The `searchProvider` field in the
`/api/series` response tells the frontend which engine answered
(`"gemini"` or `"local"`).

## Gemini API for the Render site

The generated site at `https://cenflix-pages.onrender.com` is static. Its
Gemini search calls the separate `App/gemini-api/server.js` service, which ranks
up to 500 candidates supplied by the page. If the API is unavailable, the
page keeps using its built-in local search.

To deploy the API as a Render Web Service from the repository's `main` branch:

- **Runtime:** Node.js 22 or newer;
- **Root Directory:** leave empty;
- **Build Command:** `npm install --prefix App/gemini-api`;
- **Start Command:** `node App/gemini-api/server.js`;
- **Environment variables:**
  - `GEMINI_API_KEY` — secret from Google AI Studio;
  - `FRONTEND_ORIGIN` — exact site origin(s), comma-separated, e.g. `https://cenflix-pages.onrender.com,https://cenflix.github.io`;
  - `GEMINI_MODEL` — optional, defaults to `gemini-3.5-flash-lite`.

After creating the service, copy its public `onrender.com` URL into
`gemini_api_url` in `baza-seriali/config.json` (without a trailing slash).
Commit and push that change. GitHub Actions regenerates the page and publishes
it to the `render-site` branch, which triggers the Render Static Site deploy.
Never put `GEMINI_API_KEY` in the repository or the generated page.
