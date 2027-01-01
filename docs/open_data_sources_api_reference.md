# Canada Gas Price — Open Data Sources & Reference

This document summarizes the open data endpoints, caching behavior, city-to-province mapping rules, and fallback baseline prices implemented in `src/lib/gas-open-data.ts` for all **13 Canadian provinces and territories**.

---

## 1. Upstream Data Endpoints

| Source | Endpoint URL | Format | Scope | Cache TTL | Timeout |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Ontario Open Data (Historical / Regional CSV)** | `https://ontario.ca/v1/files/fuel-prices/canadianpumppricesall.csv` | CSV (UTF-8) | Historical regular pump prices across major Canadian cities (mapped by header keyword). | **10 minutes** (`SERIES_CACHE_TTL_MS`) | `10,000 ms` |
| **Régie de l'énergie du Québec (Live Stations Feed)** | `https://regieessencequebec.ca/stations.geojson.gz` | Gzipped GeoJSON (fallback to plain JSON if uncompressed) | Live station-level prices (`2,500+` stations) across Québec (`QC`), plus real-time provincial median benchmark. | **5 minutes** (`GEOJSON_CACHE_TTL_MS`) | `12,000 ms` |

### Request Headers
* **User-Agent:** `CanadaGasPriceApp/1.0 (https://xiaoqi.com)`
* **Accept (Québec GeoJSON):** `application/gzip, application/octet-stream, application/json, */*`

### API Route Caching (`src/app/api/prices/route.ts`)
* In addition to the in-memory module caches above, `/api/prices` caches assembled API payloads for **6 hours** (`CACHE_TTL_MS = 6 * 60 * 60 * 1000`) keyed by `${area}:${fuel}:${days}` and deduplicates concurrent in-flight requests.

---

## 2. Coverage by Province & Territory

> **Data Availability Note:** The CSV parser matches the first column header containing any of a region's `cityKeywords`. If the upstream Ontario CSV does not contain a matching city column for a given region, `fetchOfficialSeriesByRegion()` returns an empty array and `/api/prices` falls back to `getFallbackPriceByRegion()`.

| Code | Area Param | Province / Territory | Primary Open Data Source | CSV Header Match Keywords (`cityKeywords`) | Station-Level Live Feed |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `QC` | `CA-QC` | Quebec | Ontario CSV + Régie de l'énergie du Québec GeoJSON | `montreal`, `quebec` | **Yes** (`findNearestQuebecStation`, default `0.5 km` radius) |
| `ON` | `CA-ON` | Ontario | Ontario CSV | `toronto`, `ottawa` | No |
| `BC` | `CA-BC` | British Columbia | Ontario CSV | `vancouver` | No |
| `AB` | `CA-AB` | Alberta | Ontario CSV | `calgary`, `edmonton` | No |
| `SK` | `CA-SK` | Saskatchewan | Ontario CSV (fallback if absent) | `saskatoon`, `regina` | No |
| `MB` | `CA-MB` | Manitoba | Ontario CSV (fallback if absent) | `winnipeg` | No |
| `NB` | `CA-NB` | New Brunswick | Ontario CSV (fallback if absent) | `moncton`, `fredericton`, `saint john` | No |
| `NS` | `CA-NS` | Nova Scotia | Ontario CSV (fallback if absent) | `halifax` | No |
| `PE` | `CA-PE` | Prince Edward Island *(aliases: `PEI`, `CA-PEI`)* | Ontario CSV (fallback if absent) | `charlottetown` | No |
| `NL` | `CA-NL` | Newfoundland and Labrador | Ontario CSV (fallback if absent) | `st. john`, `st john`, `corner brook` | No |
| `YT` | `CA-YT` | Yukon | Ontario CSV (fallback if absent) | `whitehorse` | No |
| `NT` | `CA-NT` | Northwest Territories | Ontario CSV (fallback if absent) | `yellowknife` | No |
| `NU` | `CA-NU` | Nunavut | Ontario CSV (fallback if absent) | `iqaluit` | No |

---

## 3. Data Normalization & Fuel Calculation Rules

### A. Unit Normalization (`toCentsPerLitre`)
* Strips `¢`, replaces commas with periods, and removes non-numeric characters.
* Values `< 10` are assumed to be in **dollars per litre** and multiplied by `100` to convert to **cents per litre (`¢/L`)**.
* Outlier filtering: rejects any parsed price outside **`70¢/L` – `350¢/L`**.
* Rounded to **1 decimal place**.

### B. Régie Québec French Label Mapping (`parseRegiePrices`)
Accents are stripped via Unicode NFD normalization before matching `GasType`:

| Fuel Key | Matched Keywords |
| :--- | :--- |
| `regular` | `regulier`, `regular`, `ordinaire` |
| `midgrade` | `intermediaire`, `midgrade`, `moyen` |
| `premium` | `super`, `premium` |
| `diesel` | `diesel`, `gasoil` |

Entries with `IsAvailable === false` are skipped.

### C. Derived Fuel Spreads (CSV Series & Missing Benchmarks)
When only the `regular` price is available from the Ontario CSV (or when a Québec live benchmark lacks a specific fuel median), the following fixed offsets are applied:
* **Midgrade:** `regular + 9.0¢/L`
* **Premium:** `regular + 18.0¢/L`
* **Diesel:** `regular + 12.0¢/L`

### D. Date Normalization (`normalizeDate`)
* Supports both ISO (`YYYY-MM-DD` / `YYYY/MM/DD`) and US (`MM/DD/YYYY`) date formats, normalized to `YYYY-MM-DD`.

---

## 4. Fallback Baseline Reference Prices (`¢/L`)

Used by `getFallbackPriceByRegion(region)` when upstream data is unavailable, times out, or has no matching city column:

| Code | Regular | Midgrade | Premium | Diesel |
| :--- | ---: | ---: | ---: | ---: |
| `BC` | 168.9 | 177.9 | 186.9 | 176.9 |
| `AB` | 138.9 | 147.9 | 156.9 | 152.9 |
| `SK` | 142.9 | 151.9 | 160.9 | 156.9 |
| `MB` | 145.9 | 154.9 | 163.9 | 159.9 |
| `ON` | 156.6 | 165.6 | 174.6 | 168.6 |
| `QC` *(default)* | 153.9 | 162.9 | 171.9 | 165.9 |
| `NB` | 158.9 | 167.9 | 176.9 | 172.9 |
| `NS` | 157.9 | 166.9 | 175.9 | 171.9 |
| `PE` | 159.9 | 168.9 | 177.9 | 173.9 |
| `NL` | 163.9 | 172.9 | 181.9 | 177.9 |
| `YT` | 179.9 | 188.9 | 197.9 | 189.9 |
| `NT` | 176.9 | 185.9 | 194.9 | 186.9 |
| `NU` | 184.9 | 193.9 | 202.9 | 194.9 |

---

## 5. Key Exported Functions (`src/lib/gas-open-data.ts`)

| Function | Purpose |
| :--- | :--- |
| `fetchQuebecGeoJsonFeatures()` | Downloads, optionally gunzips, parses, and caches the Québec station GeoJSON feed for 5 minutes. |
| `findNearestQuebecStation(lat, lng, radiusKm = 0.5)` | Finds the closest live Québec station within `radiusKm` using Haversine distance and parses its fuel prices. |
| `fetchOfficialSeriesByRegion(region, days = 90)` | Fetches and caches the Ontario CSV series for `days` days, matches city keywords for `region`, and overlays today's live Québec median benchmark when `region === "QC"`. |
| `getFallbackPriceByRegion(region)` | Returns the baseline `DailyPricePoint` for the given `RegionCode` (defaulting to `QC`). |

---

Last updated at 2026-12-31