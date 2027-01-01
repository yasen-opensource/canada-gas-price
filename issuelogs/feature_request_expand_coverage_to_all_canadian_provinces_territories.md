# Feature Request: Expand Coverage to All 13 Canadian Provinces & Territories

## Issue Metadata
- **Type:** Feature Request / Enhancement
- **Component:** `canada-gas-price` (`StationPopup.tsx`, `app/api/prices/route.ts`, `lib/gas-open-data.ts`) & `xiaoqi.com/tools` (`app/tools/page.js`)
- **Priority:** Medium
- **Status:** Open / Ready for Implementation
- **Related Gaps:** Missing Manitoba (`CA-MB`) and remaining 8 provinces/territories outside `QC`, `ON`, `BC`, and `AB`.

---

## Summary
Currently, `canada-gas-price` only supports four provinces (`QC`, `ON`, `BC`, and `AB`). Stations located in Manitoba (`MB`) or any other Canadian province/territory are misclassified by geographic bounding-box fallbacks and silently redirected to `CA-QC` by the `/api/prices` route whitelist.

This feature request expands region detection, API validation, fallback reference pricing, and gallery documentation to cover all **10 provinces and 3 territories** in Canada.

---

## Current Behavior
- **`StationPopup.tsx`:** `inferArea()` and `getRegionFallback()` only handle `CA-QC`, `CA-ON`, `CA-BC`, and `CA-AB`. Stations in Manitoba and elsewhere fall back to inaccurate regional reference prices.
- **`app/api/prices/route.ts`:** `ALLOWED_AREAS` only permits `QC`, `ON`, `BC`, and `AB`. Any other `area` query parameter (e.g., `CA-MB`) is silently coerced to `CA-QC`.
- **`app/tools/page.js`:** The Tools Gallery card description only lists `QC, ON, BC, and AB`.

---

## Proposed Solution
Add full support for all 13 Canadian region codes:

| Code | Region | Type |
| :--- | :--- | :--- |
| `CA-BC` | British Columbia | Province |
| `CA-AB` | Alberta | Province |
| `CA-SK` | Saskatchewan | Province |
| `CA-MB` | Manitoba | Province |
| `CA-ON` | Ontario | Province |
| `CA-QC` | Quebec | Province |
| `CA-NB` | New Brunswick | Province |
| `CA-NS` | Nova Scotia | Province |
| `CA-PE` | Prince Edward Island (alias: `PEI`, `CA-PEI`) | Province |
| `CA-NL` | Newfoundland and Labrador | Province |
| `CA-YT` | Yukon | Territory |
| `CA-NT` | Northwest Territories | Territory |
| `CA-NU` | Nunavut | Territory |

### Scope of Changes
1. **Frontend (`StationPopup.tsx`)**
   - Update `inferArea()` to match all 13 province/territory names and abbreviations first, then apply accurate latitude/longitude fallback ranges (including `lat >= 60` for territories and Atlantic province bounds).
   - Expand `getRegionFallback()` with default placeholder reference prices for all 13 `CA-*` codes.
2. **Backend API (`app/api/prices/route.ts`)**
   - Expand `ALLOWED_AREAS` to include all 13 `RegionCode` values.
   - Add `REGION_ALIASES` mapping (`PEI` / `CA-PEI` → `PE`).
   - Wrap `fetchOfficialSeriesByRegion(region, days)` in a `try/catch` block so upstream failures gracefully fall back without breaking cache or response handling.
3. **Open Data Module (`lib/gas-open-data.ts`)**
   - Update the `RegionCode` union type and `getFallbackPriceByRegion()` to include all 13 codes so TypeScript compiles cleanly.
4. **Tools Gallery (`app/tools/page.js`)**
   - Update the **Canada Gas Price** card description to reflect nationwide coverage across all 13 provinces and territories.

---

## Acceptance Criteria
- [ ] Stations in Manitoba (`CA-MB`) and all other 12 provinces/territories resolve to their correct `CA-*` code in `StationPopup.tsx`.
- [ ] `GET /api/prices?area=CA-MB&fuel=regular&days=90` (and every other `CA-*` code) returns data tagged with the requested `area` and `region` instead of falling back to `CA-QC`.
- [ ] `PEI` and `CA-PEI` aliases normalize to `CA-PE`.
- [ ] `npm run build` passes with zero TypeScript errors across `RegionCode` usages.
- [ ] `app/tools/page.js` displays updated coverage text for Canada Gas Price.

---

## Notes & Follow-ups
- Default prices in `getRegionFallback()` are temporary baseline placeholders until live/historical open-data feeds are wired for each additional province/territory.
- Live station feeds remain prioritized whenever available (e.g., Régie de l'énergie du Québec GeoJSON for `CA-QC`).