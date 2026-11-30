# X.MAX LEADS

**X.MAX LEADS** is a standalone, zero-budget (₹0 operating cost) local business lead discovery, official website verification, and agency CRM web application + installable Progressive Web App (PWA) built for **x.max Digital Marketing & Creative Agency**.

---

## Key Architecture & Zero-Budget Guarantees

- **Strict ₹0 Discovery Stack**: Primary business discovery uses **OpenStreetMap / Overpass API** (`nwr` union queries) and **Nominatim** geocoding. No mandatory paid APIs, subscriptions, billing accounts, or credit cards are required.
- **100% Honest Data Integrity**:
  - Never fabricates business names, phone numbers, coordinates, or analytics.
  - Businesses with an empty OpenStreetMap `website` tag are conservatively labeled **`Verification Pending`** rather than falsely assumed to have no website.
  - Target lead counts (25 / 50 / 100 / 250 / 500 / Max) act as desired limits, never guaranteed totals.
- **Single-Location, Multi-Category Search**:
  - Preconfigured with **29 South Bengaluru locations** (default: **Jigani**, **2 km** straight-line Haversine radius) plus custom Indian location lookup and interactive map pin adjustment.
  - Supports **50+ categories across 9 groups** (defaults: Dental clinics, Beauty salons, Restaurants, Gyms, Interior designers) in batched Overpass queries with pause/resume/cancel/retry support.
- **Local IndexedDB Storage (Dexie.js)**:
  - Stores all 15 tables locally in the browser (`businesses`, `phone_numbers`, `website_verifications`, `sources`, `search_jobs`, `search_batches`, `search_cache`, `locations`, `categories`, `crm_records`, `contact_history`, `follow_ups`, `settings`, `activity_logs`, `do_not_contact`).
  - **Backup Warning**: Because data resides locally in your browser's IndexedDB, clearing browser site data removes saved leads and data does not automatically sync across devices. Use **Settings → Download JSON Backup** regularly.
- **Optional Integrations**:
  - **Optional Gemini AI (Free-Tier)**: Uses server-side `@google/genai` (`gemini-4-hydrogen` with Search Grounding / Maps Grounding / High Thinking and `gemini-3.1-flash-lite`) when `GEMINI_API_KEY` is configured. All outreach templates work without AI via editable English, Kannada, and Hindi templates.
  - **Optional Google Maps View**: Interactive Leaflet/OpenStreetMap map is primary; an optional Google Maps Platform view (`@vis.gl/react-google-maps`) activates when `VITE_GOOGLE_MAPS_API_KEY` is configured.
  - **Optional Google Forms Lead Sync**: Client-side OAuth (`forms.body` + `forms.responses.readonly`) creates intake forms and syncs client submissions into the local CRM.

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

## Free Deployment: Cloudflare Pages + Cloudflare Workers

### 1. Frontend PWA on Cloudflare Pages (Free)

- **Build command**: `npm run build`
- **Build output directory**: `dist`
- SPA fallback routing is configured via `public/_redirects` (`/* /index.html 200`).

### 2. Optional Backend Proxy on Cloudflare Workers (Free)

For production deployments where CORS or rate-limit protection is needed for Overpass, Nominatim, or website reachability checks without running the Node server:

```bash
npx wrangler deploy
```

Configuration is provided in `wrangler.toml` and `cloudflare/worker.ts`. Optional secrets (such as `GEMINI_API_KEY`) can be attached via:

```bash
npx wrangler secret put GEMINI_API_KEY
```

---

## Environment Variables (`.env.example`)

- `GEMINI_API_KEY` *(Optional)*: Enables Gemini Search/Maps Grounding and AI draft generation on `/api/gemini/*`.
- `VITE_GOOGLE_MAPS_API_KEY` *(Optional)*: Enables the secondary Google Maps toggle alongside OpenStreetMap/Leaflet.
- `APP_URL`: Public application URL injected by the hosting environment.
