# ⛽ Canada Gas Price

A high-performance, persistent, bilingual (EN / 中文) gas price tracker for Canada covering **Québec (QC)**, **Ontario (ON)**, **British Columbia (BC)**, and **Alberta (AB)**.

Built with **Next.js (App Router)**, **Leaflet**, **Recharts**, and **TanStack React Query**, it combines interactive map exploration with real-time/official price synchronization and smooth navigation state persistence.

---

## ✨ Key Features

- **Cross-Province Coverage**: Supports `CA-QC`, `CA-ON`, `CA-BC`, and `CA-AB` with automatic region inference from station address or coordinates.
- **Interactive Map Exploration**: Built with **Leaflet** and **OpenStreetMap** via Overpass API, featuring address/postal code search, browser geolocation, and instant marker popups.
- **Seamless State Persistence**: Uses `sessionStorage` hydration (`gas_stations_cache_v1` & `gas_map_view_v1`) in both the map view and station detail pages so navigating **Map → Station Details → Back to Map** restores viewport and markers instantly with zero flicker.
- **Synchronized Pricing & Fallbacks**: Map popups (`StationPopup`) and detail pages (`station/[id]`) share the same **React Query** cache (`["prices", area]`) and hierarchical fallback logic:
  1. Direct Station Price (`station.prices`)
  2. Newest Official / Trend Data (`referencePrices` vs. `/api/prices` `latest`)
  3. Regional Baseline Fallback (e.g., `169.1¢` / `178.1¢` / `187.1¢` / `181.1¢` for QC)
- **Multi-Fuel Trend Visualization**: Responsive **Recharts** line charts displaying historical trends across 4 fuel types (**Regular**, **Midgrade**, **Premium**, **Diesel**) with formatted tooltips and legends.
- **Bilingual UI**: Powered by `next-intl` with full English and Simplified Chinese (`EN | 中文`) support.
- **One-Click Navigation**: Direct Google Maps turn-by-turn directions from both map popups and station detail pages.

---

## 🛠️ Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | Next.js (App Router, Turbopack), React, TypeScript |
| **Styling** | Tailwind CSS |
| **Maps & Geo** | Leaflet, React Leaflet, Overpass API (OpenStreetMap) |
| **Charts** | Recharts |
| **State & Caching** | TanStack React Query + `sessionStorage` hydration |
| **i18n** | `next-intl` (`en` / `zh`) |
| **Data Feeds** | Régie de l'énergie (Québec) & Provincial Open Data CSVs |

---

## 📁 Project Structure

```text
src/
├── app/
│   ├── [locale]/
│   │   ├── page.tsx                  # Home page: SearchBar, MapView, mobile station list
│   │   └── station/[id]/page.tsx     # Station detail page: prices, reference date, trend chart
│   └── api/
│       ├── geocode/route.ts          # Address & postal code geocoding
│       ├── prices/route.ts           # Regional price trends & latest official data
│       └── stations/route.ts         # Overpass API / live station lookup
├── components/
│   ├── MapView.tsx                   # Leaflet map with sessionStorage persistence
│   ├── StationPopup.tsx              # Synchronized map popup with Details & Navigate buttons
│   ├── PriceChart.tsx                # 4-fuel-type Recharts trend visualization
│   ├── SearchBar.tsx                 # Search input + geolocation trigger
│   └── NavigationButton.tsx          # Google Maps directions button
└── lib/
    ├── gas-open-data.ts              # Open Data CSV & official price parsing + fallbacks
    ├── quebec-live-api.ts            # Live Québec stations.geojson.gz helper (in progress)
    ├── types.ts                      # Shared TypeScript interfaces
    └── utils.ts                      # Formatting helpers (formatPrice, etc.)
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

### Run Locally

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Troubleshooting Local TLS (`SELF_SIGNED_CERT_IN_CHAIN`)

If you are behind a corporate proxy, VPN, or antivirus SSL inspection and see `SELF_SIGNED_CERT_IN_CHAIN` when fetching Overpass API or Open Data feeds in **local development**:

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

## 📊 Data Sources

- **Station Locations**: [OpenStreetMap](https://www.openstreetmap.org/) via Overpass API.
- **Québec Real-Time Prices**: [Régie essence Québec](https://regieessencequebec.ca/) (`https://regieessencequebec.ca/stations.geojson.gz`, gzipped GeoJSON updated frequently) & [Données Québec](https://www.donneesquebec.ca/recherche/dataset/reqc-prix) (CC-BY 4.0).
- **Historical / Provincial Trends**: Open Data pump price CSV feeds (used as baseline/trend series where live station-level feeds are unavailable).

---

## 🗺️ Roadmap

- [x] Cross-province support (`QC`, `ON`, `BC`, `AB`)
- [x] `sessionStorage` hydration to prevent marker loss on navigation
- [x] Synchronized React Query caching (`["prices", area]`) between Map Popups & Detail Pages
- [x] 4-fuel-type Recharts trend chart with legends and tooltip formatting
- [x] Leaflet popup button styling fix (`!text-white` override)
- [ ] Complete migration from Ontario monthly CSV to live Québec `stations.geojson.gz` feed for real-time pump prices
- [ ] Integrate daily historical CSV from Données Québec for 90-day QC trend charts

---

## 📄 License

This project is open source and available under the [MIT License](LICENSE).