# X.MAX LEADS

**X.MAX LEADS** is a local business lead discovery, official website verification, and agency CRM web application + installable Progressive Web App (PWA) built for **x.max Digital Marketing & Creative Agency**.

---

## Key Architecture & Features

- **Google Maps & Google Search Discovery Stack**: Business discovery uses **Google Maps Platform** (Maps JavaScript API, Places API (New), Geocoding API) alongside **Google Search Grounding** via `@google/genai`.
- **100% Honest Data Integrity**:
  - Never fabricates business names, phone numbers, coordinates, or analytics.
  - Businesses without an official website metadata link are conservatively labeled **`Verification Pending`** rather than falsely assumed to have no website.
  - Target lead counts (25 / 50 / 100 / 250 / 500 / Max) act as desired limits, never guaranteed totals.
- **Single-Location, Multi-Category Search**:
  - Preconfigured with **29 South Bengaluru locations** (default: **Jigani**, **5 km** straight-line Haversine radius) plus Google Geocoding location lookup and interactive Google Maps pin adjustment.
  - Supports **45+ categories across 9 groups** with pause/resume/cancel/retry support.
- **Local IndexedDB Storage (Dexie.js)**:
  - Stores local tables in the browser (`businesses`, `phone_numbers`, `website_verifications`, `sources`, `search_jobs`, `search_batches`, `search_cache`, `locations`, `categories`, `crm_records`, `contact_history`, `follow_ups`, `settings`, `activity_logs`, `do_not_contact`).
  - **Backup Warning**: Use **Settings → Download JSON Backup** regularly or sync via Cloud Firestore.
- **Integrations**:
  - **Google Maps Platform**: Interactive `@vis.gl/react-google-maps` map, Places API (New) text/nearby search, and Google Geocoding API.
  - **Google Search Grounding & Gemini**: Uses server-side `@google/genai` with Google Search grounding on `/api/gemini/*`.
  - **Google Forms Lead Sync**: Client-side OAuth (`forms.body` + `forms.responses.readonly`) creates intake forms and syncs client submissions into the local CRM.

---

## Local Development

```bash
npm install
npm run dev
```

Runs the Express + Vite server on `http://localhost:3000`.

### Automated Tests & Checks

```bash
npm test          # Vitest + React Testing Library unit, normalization, dedupe, export, and UI tests
npm run lint      # TypeScript check
npm run build     # Production Vite + PWA bundle in dist/
```

---

## Environment Variables (`.env.example`)

- `GOOGLE_MAPS_API_KEY` / `VITE_GOOGLE_MAPS_API_KEY`: Configures Google Maps JavaScript API, Places API (New), and Geocoding API.
- `GEMINI_API_KEY`: Enables Google Search Grounding and AI draft generation on `/api/gemini/*`.
- `APP_URL`: Public application URL injected by the hosting environment.
