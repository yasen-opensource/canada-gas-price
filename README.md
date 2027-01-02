# ⛽ Canada Gas Price

A high-performance, resilient, multilingual gas price tracker for Canada covering all **10 provinces and 3 territories** (`CA-BC`, `CA-AB`, `CA-SK`, `CA-MB`, `CA-ON`, `CA-QC`, `CA-NB`, `CA-NS`, `CA-PE`, `CA-NL`, `CA-YT`, `CA-NT`, and `CA-NU`).

Built with **Next.js 16.5 (App Router & Turbopack)**, **MapLibre GL JS v6**, **Recharts**, and **TanStack React Query**, it combines a borderless interactive map experience with regional/official price synchronization, multi-provider navigation, mobile WebView optimizations, and smooth state persistence.

---

## ✨ Key Features

- **Nationwide Canadian Coverage**: Supports all 10 provinces and 3 territories with address-first region inference, regional reference hubs (`REF` markers at national zoom $\le 4.8$), and coordinate-based fallback.
- **Resilient Interactive Map (`v1.1.0`)**:
  - **MapLibre GL JS v6** powered by a server-side **`/api/map-worker` proxy** (`application/javascript; charset=utf-8` + `X-Content-Type-Options: nosniff`) to prevent MIME-type (`text/html`) blocking on PaaS gateways such as Azure Web App.
  - **Pre-load Style Sanitization & Noise Suppression**: `loadSanitizedStyle()` and `stripMapStyleNoise()` remove upstream style filter warnings (e.g., `highway-shield-non-us`, `road_shield_us`), strip political boundary layers, and register transparent $1 \times 1$ `ImageData` fallbacks for missing POI sprites (`swimming_pool`, `office`, `gate`).
  - **Mobile WebView Cluster Badges**: Renders cluster pie slices in SVG with **DOM `<span>` center badges** (`position: absolute`, high contrast) so counts remain crisp on mobile WebViews (verified on Huawei Mate 70 / HarmonyOS).
  - **Manual Recovery Escape Hatch**: Non-extensible ESM namespace safeguards (`trySetMapLibreWorkerUrl`) with an explicit **Retry Map** banner if worker loading ever fails—zero crash or remount loops.
- **Seamless State Persistence**: Uses `sessionStorage` hydration (`gas_stations_cache_v1` & `gas_map_view_v1`) across map and detail views so navigating **Map → Station Details → Back to Map** restores viewport and markers cleanly.
- **Synchronized Pricing & Fallbacks**: Map popups (`StationPopup`) and detail pages (`station/[id]`) share React Query caching (`["prices", area]`) and hierarchical fallbacks:
  1. Direct Station Price (`station.prices`)
  2. Newest Official / Trend Data (`referencePrices` vs. `/api/prices` `latest`)
  3. Regional Baseline Fallback (per-province/territory reference baselines)
- **Multi-Fuel Trend Visualization**: Responsive **Recharts** line charts displaying historical trends across fuel types (**Regular**, **Midgrade**, **Premium**, **Diesel**) with formatted tooltips and legends.
- **Multilingual UI (`next-intl`)**: Built for easy localization with **English (`en`)** and **Simplified Chinese (`zh`)** out of the box, and structured message catalogs ready to add additional languages (e.g., **French `fr`** for Québec/national bilingualism, **Spanish `es`**, **Arabic `ar`**, **Punjabi `pa`**, etc.).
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
| **i18n** | `next-intl` (`en` / `zh`, extensible to `fr` and more locales) |
| **Hosting** | Azure Web App (`canada-gas-price.xiaoqi.com`) |

---

## 📁 Project Structure

```text
canada-gas-price/
├── src/
│   ├── app/
│   │   ├── [locale]/
│   │   │   ├── page.tsx                  # Home page: SearchBar, StationMap, station list
│   │   │   └── station/[id]/page.tsx     # Station detail page: prices, reference date, trend chart
│   │   └── api/
│   │       ├── geocode/route.ts          # Address & postal code geocoding
│   │       ├── map-worker/route.ts       # Same-origin JS proxy for MapLibre GL worker (v1.1.0)
│   │       ├── prices/route.ts           # Regional price trends & latest official data
│   │       └── stations/route.ts         # Station lookup & clustering inputs
│   ├── components/
│   │   ├── StationMap.tsx                # MapLibre GL JS v6 map, DOM/SVG clusters & popups
│   │   ├── StationPopup.tsx              # Synchronized map popup with Details & Navigate
│   │   ├── PriceChart.tsx                # Multi-fuel Recharts trend visualization
│   │   ├── SearchBar.tsx                 # Search input + geolocation trigger
│   │   └── NavigationButton.tsx          # Directions launch helper
│   └── lib/
│       ├── maplibre-style.ts             # Style resolution, sanitization & noise stripping
│       ├── map-provider.ts               # Directions URL/scheme builders & platform detection
│       ├── gas-open-data.ts              # Open Data CSV & official price parsing + fallbacks
│       ├── quebec-live-api.ts            # Live Québec stations.geojson.gz helper
│       ├── types.ts                      # Shared TypeScript interfaces
│       └── utils.ts                      # Formatting helpers (formatPrice, etc.)
├── docs/
│   └── open_data_sources_api_reference.md # Open data feeds, schemas & API reference
├── diary/
│   └── dev_diary_2027-01-01.md           # Engineering diary, ADRs & post-v1.0.0 root-cause analysis
├── release-notes/
│   └── RELEASE_NOTES_v1.1.0.md           # Official v1.1.0 release notes & verification checklist
├── archive/
│   └── README.md                         # Retired snapshots, legacy configs & historical references
├── public/
│   └── maplibre-gl-worker.mjs            # Optional offline/standalone fallback for /api/map-worker
├── LICENSE                               # MIT License
└── README.md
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

## 🌐 Adding More Languages

This app uses `next-intl` under `src/app/[locale]/`. To add a new language (for example, French `fr`):
1. Add the locale message catalog (e.g., `messages/fr.json`) matching existing keys in `en.json` / `zh.json`.
2. Register the new locale code in your `next-intl` routing configuration and language switcher dropdown.
3. Verify `/fr` builds cleanly and is excluded from `/api/map-worker` redirects.

---

## 📚 Documentation, Diary & Release Notes

- **API & Data Sources:** [`docs/open_data_sources_api_reference.md`](docs/open_data_sources_api_reference.md)
- **Release Notes (`v1.1.0`):** [`release-notes/RELEASE_NOTES_v1.1.0.md`](release-notes/RELEASE_NOTES_v1.1.0.md)
- **Development Diary:** [`diary/dev_diary_2027-01-01.md`](diary/dev_diary_2027-01-01.md)
- **Archive:** [`archive/`](archive/) for legacy snapshots and superseded artifacts.

---

## 📊 Data Sources

- **Station Locations**: OpenStreetMap via Overpass API.
- **Québec Real-Time & Official Feeds**: Régie essence Québec (`stations.geojson.gz`) and Données Québec.
- **Provincial / Territorial Trends**: Open Data pump price CSV feeds and regional baseline fallbacks.

---

## 🗺️ Roadmap

- [x] Nationwide Canadian coverage (10 provinces + 3 territories)
- [x] Migration to MapLibre GL JS v6 with Turbopack worker serving & style sanitization
- [x] `/api/map-worker` server proxy & manual **Retry Map** escape hatch (`v1.1.0`)
- [x] Mobile WebView cluster marker DOM `<span>` fix for Huawei Mate 70 (`v1.1.0`)
- [x] Pre-load `loadSanitizedStyle()` & transparent POI sprite fallbacks (`v1.1.0`)
- [x] `QueryClientProvider` context isolation and error boundaries for map popups
- [x] `sessionStorage` hydration to prevent marker loss on navigation
- [x] Synchronized React Query caching (`["prices", area]`) between Map Popups & Detail Pages
- [x] Add French (`fr`) and additional community-translated locales
- [ ] Expand live station-level price feeds beyond baseline/regional fallbacks where available
- [ ] Monitor `/api/map-worker` performance and upstream style updates in production

---

## 📦 Publishing to SourceForge

You can mirror and distribute `canada-gas-price` on **SourceForge** alongside GitHub:

1. **Create a SourceForge Account & Project:**
   - Sign in at [sourceforge.net](https://sourceforge.net/) and click **Create** (or go to `https://sourceforge.net/projects/create/`).
   - Set **Project Name** to `Canada Gas Price`, **URL / Short Name** to `canada-gas-price`, and select **MIT License**.
2. **Import or Mirror from GitHub:**
   - In your SourceForge project admin, choose **Git** (or **Import from GitHub**) and link `https://github.com/yasen-opensource/canada-gas-price.git` so SourceForge mirrors your commits and tags (`v1.0.0`, `v1.1.0`).
   - Alternatively, push directly to the SourceForge Git remote:
     ```bash
     git remote add sourceforge ssh://<username>@git.code.sf.net/p/canada-gas-price/code
     git push sourceforge --all
     git push sourceforge --tags
     ```
3. **Upload Release Artifacts (`Files` tab):**
   - Go to **Files → Add Folder** (e.g., `v1.1.0`) and upload:
     - Source archive (`canada-gas-price-v1.1.0.zip` or `.tar.gz` generated from the GitHub tag)
     - `release-notes/RELEASE_NOTES_v1.1.0.md` (SourceForge automatically renders `README.md` or release notes in the folder view)
4. **Update Project Metadata:**
   - Add categories (`Maps`, `Web Applications`, `Open Data`), screenshots (desktop clusters, national `REF` hub view, Huawei Mate 70 mobile view), and link the live demo (`https://canada-gas-price.xiaoqi.com`).
5. **Keep Releases in Sync:**
   - For future tags (`v1.2.0`, etc.), create the matching folder under **Files** on SourceForge and upload the tagged archive + release notes.

---

## 📄 License

This project is open source and available under the [MIT License](LICENSE).

---

Last updated at 2027-01-01