# ⛽ Canada Gas Price

A high-performance, persistent, bilingual (EN / 中文) gas price tracker for Canada covering all **10 provinces and 3 territories** (`CA-BC`, `CA-AB`, `CA-SK`, `CA-MB`, `CA-ON`, `CA-QC`, `CA-NB`, `CA-NS`, `CA-PE`, `CA-NL`, `CA-YT`, `CA-NT`, and `CA-NU`).

Built with **Next.js 16.5 (App Router & Turbopack)**, **MapLibre GL JS v6**, **Recharts**, and **TanStack React Query**, it combines a borderless interactive map experience with regional/official price synchronization, multi-provider navigation, and smooth state persistence.

---

## ✨ Key Features

- **Nationwide Canadian Coverage**: Supports all 10 provinces and 3 territories with address-first region inference and coordinate-based fallback.
- **Interactive Map Exploration**: Built with **MapLibre GL JS v6** (local worker serving via `/maplibre-gl-worker.mjs`), **OpenFreeMap** tiles (with political layer stripping and style/font sanitization), station clustering, interactive popups with `QueryClientProvider` context isolation, and user-location indicators.
- **Seamless State Persistence**: Uses `sessionStorage` hydration (`gas_stations_cache_v1` & `gas_map_view_v1`) across map and detail views so navigating **Map → Station Details → Back to Map** restores viewport and markers cleanly.
- **Synchronized Pricing & Fallbacks**: Map popups (`StationPopup`) and detail pages (`station/[id]`) share React Query caching (`["prices", area]`) and hierarchical fallbacks:
  1. Direct Station Price (`station.prices`)
  2. Newest Official / Trend Data (`referencePrices` vs. `/api/prices` `latest`)
  3. Regional Baseline Fallback (per-province/territory reference baselines)
- **Multi-Fuel Trend Visualization**: Responsive **Recharts** line charts displaying historical trends across fuel types (**Regular**, **Midgrade**, **Premium**, **Diesel**) with formatted tooltips and legends.
- **Bilingual UI**: Powered by `next-intl` with English and Simplified Chinese (`EN | 中文`) support.
- **Multi-Provider Navigation**: Launch directions in Google Maps, Apple Maps, Waze, Petal Maps, Amap, Baidu Maps, Tencent Maps, or OSM, with coordinate copy fallbacks.

---

## 🛠️ Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | Next.js 16.5 (App Router, Turbopack), React, TypeScript |
| **Styling** | Tailwind CSS |
| **Maps & Geo** | MapLibre GL JS v6, OpenFreeMap tiles, OpenStreetMap / Overpass API |
| **Charts** | Recharts |
| **State & Caching** | TanStack React Query + `sessionStorage` hydration |
| **i18n** | `next-intl` (`en` / `zh`) |
| **Hosting** | Azure Web App |

---

## 📁 Project Structure

```text
src/
├── app/
│   ├── [locale]/
│   │   ├── page.tsx                  # Home page: SearchBar, StationMap, station list
│   │   └── station/[id]/page.tsx     # Station detail page: prices, reference date, trend chart
│   └── api/
│       ├── geocode/route.ts          # Address & postal code geocoding
│       ├── prices/route.ts           # Regional price trends & latest official data
│       └── stations/route.ts         # Station lookup & clustering inputs
├── components/
│   ├── StationMap.tsx                # MapLibre GL JS v6 map, clustering, user location & popups
│   ├── StationPopup.tsx              # Synchronized map popup with Details & multi-provider Navigate
│   ├── PriceChart.tsx                # Multi-fuel Recharts trend visualization
│   ├── SearchBar.tsx                 # Search input + geolocation trigger
│   └── NavigationButton.tsx          # Directions launch helper
└── lib/
    ├── maplibre-style.ts             # Style resolution, political layer removal & sanitization
    ├── map-provider.ts               # Directions URL/scheme builders & platform detection
    ├── gas-open-data.ts              # Open Data CSV & official price parsing + fallbacks
    ├── quebec-live-api.ts            # Live Québec stations.geojson.gz helper
    ├── types.ts                      # Shared TypeScript interfaces
    └── utils.ts                      # Formatting helpers (formatPrice, etc.)
docs/
└── open_data_sources_api_reference.md # Detailed open data feeds, schemas & API reference
```

---

## 🚀 Getting Started

### Prerequisites
- **Node.js** 18+ (20+ recommended)
- **npm**

### Installation

```bash
git clone https://github.com/yasen-opensource/canada-gas-price.git
cd canada-gas-price
npm install
```

### Environment Variables

- `NEXT_PUBLIC_MAPLIBRE_STYLE_URL` (optional): Custom MapLibre style JSON URL for production/Azure Web App builds.

### Run Locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Troubleshooting Local TLS (`SELF_SIGNED_CERT_IN_CHAIN`)

If you are behind a corporate proxy, VPN, or antivirus SSL inspection and see `SELF_SIGNED_CERT_IN_CHAIN` when fetching external feeds in **local development**:

**PowerShell (temporary for current session):**
```powershell
$env:NODE_TLS_REJECT_UNAUTHORIZED="0"
npm run dev
```

> **Note:** Never set `NODE_TLS_REJECT_UNAUTHORIZED=0` in production. For a permanent local fix, export your proxy's root CA certificate and set:
> ```powershell
> $env:NODE_EXTRA_CA_CERTS="C:\path\to\your-root-ca.pem"
> ```

---

## 📊 Data Sources & API Reference

For full endpoint specifications, dataset schemas, licensing notes, and fallback behavior, see [`docs/open_data_sources_api_reference.md`](docs/open_data_sources_api_reference.md).

- **Station Locations**: OpenStreetMap via Overpass API.
- **Québec Real-Time & Official Feeds**: Régie essence Québec (`stations.geojson.gz`) and Données Québec.
- **Provincial / Territorial Trends**: Open Data pump price CSV feeds and regional baseline fallbacks.

---

## 🗺️ Roadmap

- [x] Nationwide Canadian coverage (10 provinces + 3 territories)
- [x] Migration to MapLibre GL JS v6 with Turbopack worker serving & style sanitization
- [x] `QueryClientProvider` context isolation and error boundaries for map popups
- [x] `sessionStorage` hydration to prevent marker loss on navigation
- [x] Synchronized React Query caching (`["prices", area]`) between Map Popups & Detail Pages
- [ ] Expand live station-level price feeds beyond baseline/regional fallbacks where available
- [ ] Harden upstream server fetches against TLS interception in restricted environments

---

## 📄 License

This project is open source and available under the [MIT License](LICENSE).