import fs from "node:fs/promises";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import {
  fetchOfficialSeriesByRegion,
  getFallbackPriceByRegion,
  type DailyPricePoint,
  type RegionCode,
} from "@/lib/gas-open-data";

const CACHE_TTL_MS = 15 * 60 * 1000;
const PRICE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter",
];

type AreaPriceRef = DailyPricePoint;

type CityHub = {
  id: string;
  brand: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  region: RegionCode;
};

type FallbackStation = {
  id: string;
  brand: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  source: string;
};

const stationCache = new Map<string, { expiresAt: number; payload: unknown }>();
const inflightStations = new Map<string, Promise<unknown>>();
const latestAreaPriceCache = new Map<
  RegionCode,
  { expiresAt: number; price: AreaPriceRef }
>();

let cityHubsCache: CityHub[] | null = null;

const REGIONAL_FALLBACK_STATIONS: Partial<Record<RegionCode, FallbackStation[]>> = {
  QC: [
    {
      id: "ref-qc-pointe-claire",
      brand: "Esso",
      name: "Esso Pointe-Claire (Ref)",
      address: "Pointe-Claire, QC",
      lat: 45.4568,
      lng: -73.8215,
      source: "regional-reference",
    },
    {
      id: "ref-qc-dorval",
      brand: "Petro-Canada",
      name: "Petro-Canada Dorval (Ref)",
      address: "Dorval, QC",
      lat: 45.4482,
      lng: -73.7501,
      source: "regional-reference",
    },
    {
      id: "ref-qc-kirkland",
      brand: "Shell",
      name: "Shell Kirkland (Ref)",
      address: "Kirkland, QC",
      lat: 45.4495,
      lng: -73.8685,
      source: "regional-reference",
    },
  ],
  ON: [
    {
      id: "ref-on-toronto",
      brand: "Esso",
      name: "Esso Toronto (Ref)",
      address: "Toronto, ON",
      lat: 43.6532,
      lng: -79.3832,
      source: "regional-reference",
    },
    {
      id: "ref-on-ottawa",
      brand: "Petro-Canada",
      name: "Petro-Canada Ottawa (Ref)",
      address: "Ottawa, ON",
      lat: 45.4215,
      lng: -75.6972,
      source: "regional-reference",
    },
  ],
  AB: [
    {
      id: "ref-ab-calgary",
      brand: "Petro-Canada",
      name: "Petro-Canada Calgary (Ref)",
      address: "Calgary, AB",
      lat: 51.0447,
      lng: -114.0719,
      source: "regional-reference",
    },
    {
      id: "ref-ab-edmonton",
      brand: "Esso",
      name: "Esso Edmonton (Ref)",
      address: "Edmonton, AB",
      lat: 53.5461,
      lng: -113.4938,
      source: "regional-reference",
    },
  ],
  BC: [
    {
      id: "ref-bc-vancouver",
      brand: "Chevron",
      name: "Chevron Vancouver (Ref)",
      address: "Vancouver, BC",
      lat: 49.2827,
      lng: -123.1207,
      source: "regional-reference",
    },
  ],
};

function detectRegionKey(lat: number, lng: number): RegionCode {
  if (lng < -118) return "BC";
  if (lng < -108) return "AB";
  if (lng < -74.6 && lat < 46.5) return "ON";
  return "QC";
}

async function loadCityHubs(): Promise<CityHub[]> {
  if (cityHubsCache) return cityHubsCache;
  try {
    const filePath = path.join(
      process.cwd(),
      "public",
      "data",
      "canada-city-hubs.json"
    );
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      cityHubsCache = parsed.filter(
        (item) =>
          item &&
          Number.isFinite(Number(item.lat)) &&
          Number.isFinite(Number(item.lng))
      );
      return cityHubsCache;
    }
  } catch (err) {
    console.warn("[API] Failed to load canada-city-hubs.json:", err);
  }
  cityHubsCache = [];
  return [];
}

async function getLatestOfficialPriceForRegion(
  region: RegionCode
): Promise<AreaPriceRef> {
  const now = Date.now();
  const cached = latestAreaPriceCache.get(region);
  if (cached && cached.expiresAt > now) {
    return cached.price;
  }

  try {
    const series = await fetchOfficialSeriesByRegion(region, 120);
    const latest = series[series.length - 1];
    if (latest) {
      latestAreaPriceCache.set(region, {
        expiresAt: now + PRICE_CACHE_TTL_MS,
        price: latest,
      });
      return latest;
    }
  } catch (err) {
    console.warn("[API] Official series latest price fallback:", err);
  }

  return getFallbackPriceByRegion(region);
}

function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatOsmAddress(tags: Record<string, string>): string {
  const street = [tags["addr:housenumber"], tags["addr:street"]]
    .filter(Boolean)
    .join(" ");
  const parts = [
    street,
    tags["addr:city"],
    tags["addr:province"] || tags["addr:state"],
    tags["addr:postcode"],
  ].filter(Boolean);
  return parts.join(", ");
}

function normalizeElement(
  el: any,
  originLat: number,
  originLng: number,
  areaRef: AreaPriceRef
) {
  const tags: Record<string, string> = el?.tags ?? {};
  const lat = Number(el?.lat ?? el?.center?.lat ?? NaN);
  const lng = Number(el?.lon ?? el?.center?.lon ?? NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const brand =
    tags.brand ||
    tags["brand:en"] ||
    tags["brand:fr"] ||
    tags.operator ||
    tags.name ||
    "Fuel Station";

  return {
    id: `osm-${el.type}-${el.id}`,
    brand,
    name: tags.name || brand,
    address: formatOsmAddress(tags),
    lat,
    lng,
    prices: {},
    referencePrices: areaRef,
    priceAsOf: areaRef.date,
    distance: Number(haversineKm(originLat, originLng, lat, lng).toFixed(2)),
    source: "osm-overpass",
  };
}

async function queryOverpass(query: string) {
  const attempts = OVERPASS_ENDPOINTS.map(async (endpoint) => {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        "User-Agent": "CanadaGasPriceApp/1.0 (https://xiaoqi.com)",
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: AbortSignal.timeout(4500),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Overpass ${res.status}: ${text.slice(0, 120)}`);
    }

    return await res.json();
  });

  return await Promise.any(attempts);
}

function mergeStationsById<T extends { id: string }>(
  primary: T[],
  secondary: T[]
): T[] {
  const map = new Map<string, T>();
  for (const s of primary) map.set(String(s.id), s);
  for (const s of secondary) {
    if (!map.has(String(s.id))) map.set(String(s.id), s);
  }
  return Array.from(map.values());
}

async function buildHubStations(
  originLat: number,
  originLng: number,
  radiusKm: number,
  includeAllCanada = false
) {
  const hubs = await loadCityHubs();
  if (hubs.length === 0) return [];

  const regions = Array.from(
    new Set(hubs.map((h) => h.region || detectRegionKey(h.lat, h.lng)))
  );
  const priceEntries = await Promise.all(
    regions.map(
      async (r) => [r, await getLatestOfficialPriceForRegion(r)] as const
    )
  );
  const priceByRegion = new Map<RegionCode, AreaPriceRef>(priceEntries);
  const fallbackRef = getFallbackPriceByRegion("QC");
  const searchRadius = Math.max(radiusKm, 250);

  return hubs
    .map((hub) => {
      const dist = haversineKm(originLat, originLng, hub.lat, hub.lng);
      const region = hub.region || detectRegionKey(hub.lat, hub.lng);
      const areaRef = priceByRegion.get(region) ?? fallbackRef;
      return {
        id: hub.id,
        brand: hub.brand,
        name: hub.name,
        address: hub.address,
        lat: hub.lat,
        lng: hub.lng,
        prices: {},
        referencePrices: areaRef,
        priceAsOf: areaRef.date,
        distance: Number(dist.toFixed(2)),
        source: "canada-city-hubs",
      };
    })
    .filter(
      (s) => includeAllCanada || radiusKm >= 150 || s.distance <= searchRadius
    )
    .sort((a, b) => a.distance - b.distance);
}

async function fetchRealStations(lat: number, lng: number, radiusKm: number) {
  const regionKey = detectRegionKey(lat, lng);
  const areaRef = await getLatestOfficialPriceForRegion(regionKey);

  if (radiusKm >= 1000) {
    const hubs = await buildHubStations(lat, lng, radiusKm, true);
    return {
      stations: hubs,
      areaReference: areaRef,
      region: "CA",
      asOf: areaRef.date,
      count: hubs.length,
      effectiveRadiusKm: radiusKm,
      source: "canada-city-hubs",
      mock: false,
    };
  }

  const effectiveRadiusKm = Math.min(radiusKm, 120);
  const limit = effectiveRadiusKm > 60 ? 250 : 120;
  const radiusMeters = Math.round(effectiveRadiusKm * 1000);

  const query = `
[out:json][timeout:4];
(
  node["amenity"="fuel"](around:${radiusMeters},${lat},${lng});
  way["amenity"="fuel"](around:${radiusMeters},${lat},${lng});
);
out center ${limit};
`.trim();

  const raw = await queryOverpass(query);
  const elements = Array.isArray(raw?.elements) ? raw.elements : [];

  const osmStations = elements
    .map((el: any) => normalizeElement(el, lat, lng, areaRef))
    .filter((s: any): s is NonNullable<typeof s> => Boolean(s))
    .sort((a: any, b: any) => a.distance - b.distance)
    .slice(0, limit);

  const hubStations =
    effectiveRadiusKm > 60
      ? await buildHubStations(lat, lng, effectiveRadiusKm, false)
      : [];

  const stations = mergeStationsById(osmStations, hubStations);

  return {
    stations,
    areaReference: areaRef,
    region: regionKey,
    asOf: areaRef.date,
    count: stations.length,
    effectiveRadiusKm,
    source: osmStations.length > 0 ? "osm-overpass+hubs" : "canada-city-hubs",
    mock: false,
  };
}

function findNearestCachedPayload(lat: number, lng: number) {
  const now = Date.now();
  let best: { dist: number; payload: any } | null = null;

  for (const [, entry] of stationCache.entries()) {
    if (entry.expiresAt <= now) continue;
    const payload = entry.payload as any;
    const list = payload?.stations;
    if (!Array.isArray(list) || list.length === 0) continue;
    const first = list[0];
    if (!Number.isFinite(first?.lat) || !Number.isFinite(first?.lng)) continue;
    const dist = haversineKm(lat, lng, first.lat, first.lng);
    if (!best || dist < best.dist) {
      best = { dist, payload };
    }
  }
  return best?.payload ?? null;
}

export async function GET(req: NextRequest) {
  const useMock = process.env.USE_MOCK_GAS_API === "true";
  const { searchParams } = new URL(req.url);

  const scope = searchParams.get("scope");
  const lat = Number(searchParams.get("lat") || "45.5017");
  const lng = Number(searchParams.get("lng") || "-73.5673");
  const rawRadius = Number(searchParams.get("radius") || "15");
  const radius = Math.min(
    3000,
    Math.max(1, Number.isFinite(rawRadius) ? rawRadius : 15)
  );

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ error: "Invalid lat/lng" }, { status: 400 });
  }

  const isNational = scope === "canada" || radius >= 1000;
  const bucketRadius = isNational
    ? 2800
    : radius <= 30
      ? Math.round(radius / 5) * 5
      : Math.round(radius / 25) * 25;
  const cacheKey = isNational
    ? "canada:all:2800"
    : `${lat.toFixed(1)}:${lng.toFixed(1)}:${bucketRadius}`;

  try {
    if (useMock) {
      const mockStations = REGIONAL_FALLBACK_STATIONS.QC ?? [];
      return NextResponse.json({
        stations: mockStations,
        asOf: new Date().toISOString().slice(0, 10),
        count: mockStations.length,
        mock: true,
      });
    }

    const now = Date.now();
    const cached = stationCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return NextResponse.json(cached.payload, { headers: { "X-Cache": "HIT" } });
    }

    let task = inflightStations.get(cacheKey);
    if (!task) {
      task = fetchRealStations(lat, lng, isNational ? 2800 : radius)
        .then((payload) => {
          stationCache.set(cacheKey, {
            expiresAt: Date.now() + CACHE_TTL_MS,
            payload,
          });
          return payload;
        })
        .finally(() => {
          inflightStations.delete(cacheKey);
        });
      inflightStations.set(cacheKey, task);
    }

    const payload = await task;
    return NextResponse.json(payload, { headers: { "X-Cache": "MISS" } });
  } catch (error: any) {
    console.warn("Stations API degraded:", error?.message || error);

    const regionKey = detectRegionKey(lat, lng);
    const areaRef = await getLatestOfficialPriceForRegion(regionKey);
    const hubStations = await buildHubStations(
      lat,
      lng,
      Math.max(radius, 250),
      isNational
    );
    const fallbackPayload = findNearestCachedPayload(lat, lng);

    const regionalRefStations = (
      REGIONAL_FALLBACK_STATIONS[regionKey] ??
      REGIONAL_FALLBACK_STATIONS.QC ??
      []
    ).map((s) => ({
      ...s,
      prices: {},
      referencePrices: areaRef,
      priceAsOf: areaRef.date,
      distance: Number(haversineKm(lat, lng, s.lat, s.lng).toFixed(2)),
    }));

    const mergedFallback = mergeStationsById(
      Array.isArray(fallbackPayload?.stations) ? fallbackPayload.stations : [],
      hubStations.length > 0 ? hubStations : regionalRefStations
    );

    return NextResponse.json(
      {
        stations: mergedFallback,
        areaReference: areaRef,
        region: isNational ? "CA" : regionKey,
        asOf: areaRef.date,
        count: mergedFallback.length,
        degraded: true,
        source: "overpass-504-fallback",
        error: "Overpass upstream timed out (504); showing regional reference stations.",
      },
      { status: 200 }
    );
  }
}