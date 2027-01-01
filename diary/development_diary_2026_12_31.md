# Development Diary — 2026/12/31 (Complete Attempt Log)

**Project:** Canada Gas Price (`canada-gas-price@1.0.0`)  
**Stack:** Next.js 16.5.3 (App Router, Turbopack), React, TypeScript, MapLibre GL JS v6, TanStack React Query, Recharts, `next-intl`  
**Target Platform:** Azure Web App  
**Date:** December 31, 2026  

---

## Executive Summary

This diary records every build, rendering, state-sync, routing, analytics, and documentation issue encountered on **December 31, 2026**, along with the exact **before** and **after** code blocks for every attempt leading up to the **v1.0.0** code freeze.

---

## Attempt 1 — Turbopack Export Mismatch & `LayerSpecification` Union Narrowing

### Context & Error
- `npm run build` initially failed in `src/components/StationMap.tsx` because `resolveMapStyle` and `stripPoliticalLayers` were missing from `@/lib/maplibre-style`.
- After export resolution, TypeScript failed type-checking with `TS2339`: `Property 'filter' does not exist on type 'LayerSpecification'` / `BackgroundLayerSpecification`.

### Before (`src/components/StationMap.tsx` & `src/lib/maplibre-style.ts`)
```tsx
// src/components/StationMap.tsx (before)
import { resolveMapStyle, stripPoliticalLayers } from "@/lib/maplibre-style";

function sanitizeStyleSpec(spec: StyleSpecification): StyleSpecification {
  const layers: LayerSpecification[] = (spec.layers ?? [])
    .filter((layer) => {
      const id = layer.id.toLowerCase();
      if (id.includes("shield") && hasNullComparison(layer.filter)) {
        return false;
      }
      return true;
    })
```

### After (`src/lib/maplibre-style.ts` & `src/components/StationMap.tsx`)
```ts
// src/lib/maplibre-style.ts (after)
const layers: LayerSpecification[] = (spec.layers ?? [])
  .filter((layer) => {
    const id = layer.id.toLowerCase();
    const filter = "filter" in layer ? layer.filter : undefined;
    if (id.includes("shield") && hasNullComparison(filter)) {
      return false;
    }
    return true;
  });
```
```tsx
// src/components/StationMap.tsx (after)
import {
  resolveMapStyle,
  sanitizeStyleSpec,
  stripPoliticalLayers,
} from "@/lib/maplibre-style";

// Removed duplicate local hasNullComparison & sanitizeStyleSpec; re-synced on style.load
map.on("load", syncLayers);
map.on("style.load", syncLayers);
```

---

## Attempt 2 — Persistent User Location Layer Across Style Reloads (Initial Map Fix)

### Context & Error
- Clicking "Use my location" did not render a user-location indicator on the map, especially after `map.setStyle(sanitizeStyleSpec(spec))` replaced style layers.

### Before (`src/components/StationMap.tsx`)
```tsx
// Before
export type StationMapProps = {
  stations: Station[];
  center?: [number, number]; // [lng, lat]
  zoom?: number;
  selectedStationId?: string | null;
  onSelectStation?: (station: Station) => void;
  className?: string;
};

map.addControl(
  new maplibregl.GeolocateControl({
    positionOptions: { enableHighAccuracy: true },
    trackUserLocation: false,
  }),
  "top-left"
);
```

### After (`src/components/StationMap.tsx`)
```tsx
// After
export type StationMapProps = {
  stations: Station[];
  center?: [number, number]; // [lng, lat]
  zoom?: number;
  selectedStationId?: string | null;
  onSelectStation?: (station: Station) => void;
  userLocation?: [number, number] | null; // [lng, lat]
  className?: string;
};

const geolocate = new maplibregl.GeolocateControl({
  positionOptions: { enableHighAccuracy: true },
  trackUserLocation: true,
  showUserLocation: true,
  showAccuracyCircle: true,
});

geolocate.on("geolocate", (e) => {
  const coords: [number, number] = [e.coords.longitude, e.coords.latitude];
  userLocationRef.current = coords;
  if (loadedRef.current) {
    syncUserLocationLayer(map, coords);
  }
});
```

---

## Attempt 3 — Detached Popup Crash (`NextIntl` Context Missing in `createRoot`)

### Context & Error
- Clicking a station marker rendered `"Failed to render station popup."` via `PopupErrorBoundary` because `StationPopup` used `Link` from `@/i18n/routing` inside a detached `createRoot` tree lacking `NextIntlClientProvider`.

### Before (`src/components/StationPopup.tsx`)
```tsx
// Before
import { Link } from "@/i18n/routing";

// Inside JSX:
<Link
  href={`/station/${encodeURIComponent(station.id)}?lat=${station.lat}&lng=${station.lng}`}
  className="text-center bg-blue-600 !text-white px-2.5 py-1.5 rounded-md text-xs font-medium hover:bg-blue-700 shrink-0"
>
  Details
</Link>
```

### After (`src/components/StationPopup.tsx`)
```tsx
// After
function getCurrentLocalePrefix(): string {
  if (typeof window === "undefined") return "/en";
  const firstSegment = window.location.pathname.split("/")[1];
  if (firstSegment === "zh" || firstSegment === "fr" || firstSegment === "en") {
    return `/${firstSegment}`;
  }
  return "/en";
}

const detailsHref = `${getCurrentLocalePrefix()}/station/${encodeURIComponent(
  String(station.id)
)}?lat=${station.lat}&lng=${station.lng}`;

// Inside JSX:
<a
  href={detailsHref}
  className="text-center bg-blue-600 !text-white px-2.5 py-1.5 rounded-md text-xs font-medium hover:bg-blue-700 shrink-0"
>
  Details
</a>
```

---

## Attempt 4 — Cross-Province Detail Page Fallback to Montréal / `CA-QC`

### Context & Error
- Navigating to `/en/station/osm-node-4685257391?lat=49.9134195&lng=-97.1419637` (Winnipeg) displayed `Montréal, QC` and `Price Trends (CA-QC)`.

### Before (`src/app/[locale]/station/[id]/page.tsx`)
```tsx
// Before (conceptual fallback behavior)
const area = cachedStation?.address ? inferArea(cachedStation.address) : "CA-QC";
const { data: priceData } = useQuery({
  queryKey: ["station-prices", stationId],
  queryFn: () => fetch(`/api/prices?area=CA-QC&days=90`).then((r) => r.json()),
});
```

### After (`src/app/[locale]/station/[id]/page.tsx`)
```tsx
// After
const queryLat = Number(searchParams.get("lat"));
const queryLng = Number(searchParams.get("lng"));

const lat = Number.isFinite(queryLat) ? queryLat : (cachedStation?.lat ?? 45.5017);
const lng = Number.isFinite(queryLng) ? queryLng : (cachedStation?.lng ?? -73.5673);

const coordsChangedFromCache =
  cachedStation != null &&
  (Math.abs(cachedStation.lat - lat) > 1e-4 || Math.abs(cachedStation.lng - lng) > 1e-4);

const effectiveAddress = coordsChangedFromCache ? "" : (cachedStation?.address ?? "");
const area = useMemo(
  () => inferAreaFromCoords(effectiveAddress, lng, lat),
  [effectiveAddress, lng, lat]
);
```

---

## Attempt 5 — Parent Page Location Wiring & `locateRequestKey`

### Context & Error
- `HomePage` stored `userLocation` in `[lat, lng]` order and never passed `userLocation` or `locateRequestKey` to `StationMap`.

### Before (`src/app/[locale]/page.tsx`)
```tsx
// Before
function handleUseLocation() {
  navigator.geolocation.getCurrentPosition((pos) => {
    const coords: [number, number] = [pos.coords.latitude, pos.coords.longitude];
    setUserLocation(coords);
    handleSearch(coords[0], coords[1]);
  });
}

<StationMap
  stations={stations}
  center={mapCenterLngLat}
  zoom={12}
  selectedStationId={selectedStationId}
  onSelectStation={(st) => setSelectedStationId(String(st.id))}
  className="h-full w-full"
/>
```

### After (`src/app/[locale]/page.tsx`)
```tsx
// After
const [locateRequestKey, setLocateRequestKey] = useState(0);

function handleUseLocation() {
  setLocateRequestKey((k) => k + 1);
  navigator.geolocation.getCurrentPosition((pos) => {
    const coords: [number, number] = [pos.coords.latitude, pos.coords.longitude];
    setUserLocation(coords);
    handleSearch(coords[0], coords[1]);
  });
}

const userLocationLngLat = useMemo<[number, number] | null>(
  () => (userLocation ? [userLocation[1], userLocation[0]] : null),
  [userLocation]
);

<StationMap
  stations={stations}
  center={mapCenterLngLat}
  zoom={12}
  userLocation={userLocationLngLat}
  locateRequestKey={locateRequestKey}
  selectedStationId={selectedStationId}
  onSelectStation={(st) => setSelectedStationId(String(st.id))}
  className="h-full w-full"
/>
```

---

## Attempt 6 — DOM `Marker` Fallback & Listener Cleanup in `StationMap`

### Context & Error
- Added a persistent `maplibregl.Marker` fallback alongside `syncUserLocationLayer` and named `handleStyleData` so `map.off(...)` properly detaches listeners on unmount.

### Before (`src/components/StationMap.tsx`)
```tsx
// Before
useEffect(() => {
  userLocationRef.current = userLocation ?? null;
  const map = mapRef.current;
  if (!map || !loadedRef.current) return;
  syncUserLocationLayer(map, userLocationRef.current);
}, [userLocation]);

map.on("styledata", () => {
  if (loadedRef.current) stripPoliticalLayers(map);
});
```

### After (`src/components/StationMap.tsx`)
```tsx
// After
const userMarkerRef = useRef<LibreMarker | null>(null);

useEffect(() => {
  const next = isValidCoords(userLocation) ? userLocation : null;
  userLocationRef.current = next;
  syncUserMarker(next);

  const map = mapRef.current;
  if (!map || !loadedRef.current) return;
  syncUserLocationLayer(map, next);
}, [userLocation]);

const handleStyleData = () => {
  if (loadedRef.current) stripPoliticalLayers(map);
};
map.on("styledata", handleStyleData);
```

---

## Attempt 7 — 12-Month (365-Day) Price Trends & Cache Alignment

### Context & Error
- Trend charts only showed ~2 months of history because queries defaulted/requested `days=90` and chart X-axes showed raw daily strings.

### Before
```ts
// src/app/api/prices/route.ts (before)
const DEFAULT_DAYS = 90;
```
```tsx
// src/app/[locale]/station/[id]/page.tsx (before)
queryKey: ["station-prices", area, stationId],
queryFn: () => fetch(`/api/prices?area=${area}&days=90`).then((r) => r.json()),
```
```tsx
// src/components/StationPopup.tsx (before)
queryKey: ["prices", area],
queryFn: () => fetch(`/api/prices?area=${area}&fuel=regular&days=90`).then((r) => r.json()),
```
```tsx
// src/components/PriceChart.tsx (before)
<XAxis dataKey="date" tick={{ fontSize: 12, fill: "#6b7280" }} minTickGap={28} />
```

### After
```ts
// src/app/api/prices/route.ts (after)
const DEFAULT_DAYS = 365;
// Plus UTC cutoff filtering and ascending chronological sort
```
```tsx
// src/app/[locale]/station/[id]/page.tsx (after)
const TREND_DAYS = 365;
queryKey: ["station-prices", area, stationId, TREND_DAYS],
queryFn: () => fetch(`/api/prices?area=${area}&days=${TREND_DAYS}`).then((r) => r.json()),
```
```tsx
// src/components/StationPopup.tsx (after)
const POPUP_TREND_DAYS = 365;
queryKey: ["prices", area, POPUP_TREND_DAYS],
queryFn: () =>
  fetch(`/api/prices?area=${area}&fuel=regular&days=${POPUP_TREND_DAYS}`).then((r) => r.json()),
```
```tsx
// src/components/PriceChart.tsx (after)
<XAxis
  dataKey="date"
  tickFormatter={formatMonthTick}
  tick={{ fontSize: 12, fill: "#6b7280" }}
  minTickGap={36}
/>
```

---

## Attempt 8 — README & Release Documentation

### Before (`README.md`)
- Documented 4 provinces (`QC`, `ON`, `BC`, `AB`), Leaflet, and no link to `docs/open_data_sources_api_reference.md`.

### After (`README.md` + `docs/RELEASE_NOTES_v1.0.0.md`)
- Updated `README.md` for all 10 provinces + 3 territories, MapLibre GL JS v6 + Next.js 16.5/Turbopack, and linked to `docs/open_data_sources_api_reference.md`.
- Froze `v1.0.0` with `docs/RELEASE_NOTES_v1.0.0.md`.