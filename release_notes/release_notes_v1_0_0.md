# Release Notes — v1.0.0 (Code Freeze)

**Release Date:** December 31, 2026  
**Status:** Formal First Release (Code Frozen)  
**Package:** `canada-gas-price@1.0.0`  
**Target Environment:** Azure Web App (Next.js 16.5.3 App Router & Turbopack)

---

## Release Highlights

`v1.0.0` is the first formal release of **Canada Gas Price**, delivering a bilingual (`EN` / `中文`) nationwide fuel price map and analytics platform covering all **10 Canadian provinces and 3 territories**.

### Core Highlight — 100% Open & Free Data Sources
- **Zero Paid Data Lock-In:** Every map tile, station lookup, geocoding result, and regional/historical price series in `v1.0.0` relies on **open, free public endpoints and community feeds** (OpenFreeMap tiles, OpenStreetMap / Overpass station lookups, and provincial/territorial open data & baseline fallbacks).
- **Community Support & Future Commercial Upgrade Path:** We warmly welcome community contributions, bug reports, sponsorships, and financial support. Once the project secures sufficient funding or sponsorships, we plan to introduce an optional **commercial API tier** (for example, **Cardog**) to unlock verified real-time station-level pricing, higher rate limits, and a smoother end-user experience while preserving a free baseline mode.

---

## What's Included

### 1. Nationwide Coverage & Coordinate-Aware Routing
- Full support for `CA-BC`, `CA-AB`, `CA-SK`, `CA-MB`, `CA-ON`, `CA-QC`, `CA-NB`, `CA-NS`, `CA-PE`, `CA-NL`, `CA-YT`, `CA-NT`, and `CA-NU`.
- Coordinate-first and address-aware region inference across `StationPopup` and `src/app/[locale]/station/[id]/page.tsx` so cross-province links (e.g., Winnipeg / `CA-MB`) never fall back to Montréal / `CA-QC`.

### 2. MapLibre GL JS v6 & Style Hardening
- Local worker serving via `/maplibre-gl-worker.mjs` compatible with Next.js 16.5.3 + Turbopack.
- Style resolution, political layer removal, and spec sanitization in `src/lib/maplibre-style.ts` (`resolveMapStyle`, `stripPoliticalLayers`, `sanitizeStyleSpec`, `loadSanitizedStyle`), with proper `LayerSpecification` union narrowing (`"filter" in layer`).
- GeoJSON station clustering, click-to-expand cluster zoom, and automatic layer re-synchronization on both `load` and `style.load`.

### 3. Context-Isolated Popups & Multi-Provider Navigation
- Detached `StationPopup` mounted via `createRoot` with `QueryClientProvider` isolation, `PopupErrorBoundary`, and locale-safe `<a href>` routing to avoid `NextIntlClientProvider` context crashes.
- Directions launching for Google Maps, Apple Maps, Waze, Petal Maps, Amap, Baidu Maps, Tencent Maps, and OSM, plus clipboard coordinate fallback.

### 4. Geolocation & State Persistence
- Dual user-location rendering (`syncUserLocationLayer` GeoJSON halo/dot + persistent DOM `Marker` fallback) synchronized via `userLocation` (`[lng, lat]`), `locateRequestKey`, and `GeolocateControl`.
- `sessionStorage` hydration (`gas_stations_cache_v1` and `gas_map_view_v1`) for flicker-free **Map → Details → Back to Map** navigation.

### 5. 12-Month Price Trends & API Alignment
- `/api/prices` upgraded to support `days` up to `365` (default `365`), UTC date filtering, ascending chronological sorting, in-flight deduplication, and TTL caching.
- Detail pages and popups aligned on 365-day queries, rendered in `PriceChart` with monthly `YYYY-MM` X-axis ticks and multi-fuel series (**Regular**, **Midgrade**, **Premium**, **Diesel**).

### 6. Documentation & Governance
- Updated `README.md` with nationwide stack details and a link to `docs/open_data_sources_api_reference.md`.
- Added full attempt-by-attempt development log in `docs/dev-diary-2026-12-31.md`.

---

## Upgrade & Support Roadmap

| Phase | Data Strategy | Target Experience |
| :--- | :--- | :--- |
| **v1.0.0 (Current Freeze)** | Open & free public APIs + regional open-data baselines | Free nationwide bilingual map, 12-month trends, multi-provider routing |
| **v1.x (Community & Grants)** | Hardened open-data ingestion + caching | Better coverage freshness, fewer upstream rate-limit hiccups |
| **v2.0+ (Funded Tier)** | Optional commercial provider integration (e.g., **Cardog**) | Real-time pump-level pricing, higher SLA, richer station metadata |

---

## Code Freeze Checklist

- [x] Turbopack compilation and TypeScript checks resolved for core map, popup, detail, chart, and API files.
- [x] Detached popup context crash resolved.
- [x] User location state wiring (`[lng, lat]` + `locateRequestKey`) and marker persistence verified.
- [x] 12-month (`365`-day) trend window wired across `/api/prices`, detail page, popup, and `PriceChart`.
- [ ] Post-freeze backlog: Audit `latest.date` / UTC boundary behavior on `/api/prices` fallback series and evaluate commercial API adapters (e.g., Cardog) once funding is secured.