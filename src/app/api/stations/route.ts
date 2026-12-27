import { NextRequest, NextResponse } from "next/server";

const CACHE_TTL_MS = 15 * 60 * 1000;
const PRICE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_STATIONS = 80;

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

const CSV_URL = "https://ontario.ca/v1/files/fuel-prices/canadianpumppricesall.csv";

type AreaPriceRef = {
  date: string;
  regular: number;
  midgrade: number;
  premium: number;
  diesel: number;
};

const stationCache = new Map<string, { expiresAt: number; payload: unknown }>();
const inflightStations = new Map<string, Promise<unknown>>();
let latestAreaPriceCache: {
  expiresAt: number;
  byRegion: Record<string, AreaPriceRef>;
} | null = null;

const MOCK_STATIONS = [
  {
    id: "esso-pointe-claire",
    brand: "Esso",
    name: "Esso Pointe-Claire",
    address: "800 Blvd St-Jean, Pointe-Claire, QC",
    lat: 45.4568,
    lng: -73.8215,
    prices: { regular: 154.9, midgrade: 164.9, premium: 174.9, diesel: 168.9 },
    postedAt: new Date().toISOString(),
  },
  {
    id: "petro-canada-dorval",
    brand: "Petro-Canada",
    name: "Petro-Canada Dorval",
    address: "455 Ave Dorval, Dorval, QC",
    lat: 45.4482,
    lng: -73.7501,
    prices: { regular: 152.9, midgrade: 162.9, premium: 172.9, diesel: 166.9 },
    postedAt: new Date().toISOString(),
  },
];

function detectRegionKey(lat: number, lng: number): string {
  if (lng < -118) return "BC";
  if (lng < -108) return "AB";
  if (lng < -74.6 && lat < 46.5) return "ON";
  return "QC";
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

async function getLatestOfficialPrices(): Promise<Record<string, AreaPriceRef>> {
  const now = Date.now();
  if (latestAreaPriceCache && latestAreaPriceCache.expiresAt > now) {
    return latestAreaPriceCache.byRegion;
  }

  try {
    const res = await fetch(CSV_URL, {
      headers: { "User-Agent": "CanadaGasPriceApp/1.0 (https://xiaoqi.com)" },
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 21600 },
    });
    if (!res.ok) throw new Error(`CSV ${res.status}`);

    const text = await res.text();
    const lines = text.split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) throw new Error("Empty CSV");

    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const findCol = (kw: string) => headers.findIndex((h) => h.includes(kw));

    const dateIdx = Math.max(0, findCol("date"));
    const colsMap: Record<string, number> = {
      QC: findCol("montreal"),
      ON: findCol("toronto"),
      BC: findCol("vancouver"),
      AB: findCol("calgary"),
    };

    for (let i = lines.length - 1; i >= 1; i--) {
      const cols = parseCsvLine(lines[i]);
      const date = (cols[dateIdx] || "").slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

      const byRegion: Record<string, AreaPriceRef> = {};

      for (const [region, idx] of Object.entries(colsMap)) {
        const raw = idx >= 0 ? Number(cols[idx]) : NaN;
        if (Number.isFinite(raw) && raw > 0) {
          const reg = Number((raw < 10 ? raw * 100 : raw).toFixed(1));
          byRegion[region] = {
            date,
            regular: reg,
            midgrade: Number((reg + 9).toFixed(1)),
            premium: Number((reg + 18).toFixed(1)),
            diesel: Number((reg + 12).toFixed(1)),
          };
        }
      }

      if (Object.keys(byRegion).length > 0) {
        latestAreaPriceCache = { expiresAt: now + PRICE_CACHE_TTL_MS, byRegion };
        return byRegion;
      }
    }
  } catch (err) {
    console.warn("[API] Official CSV latest price fallback:", err);
  }

  const fallbackDate = new Date().toISOString().slice(0, 10);
  return {
    QC: { date: fallbackDate, regular: 153.9, midgrade: 162.9, premium: 171.9, diesel: 165.9 },
    ON: { date: fallbackDate, regular: 148.9, midgrade: 157.9, premium: 166.9, diesel: 160.9 },
    BC: { date: fallbackDate, regular: 168.9, midgrade: 177.9, premium: 186.9, diesel: 176.9 },
    AB: { date: fallbackDate, regular: 138.9, midgrade: 147.9, premium: 156.9, diesel: 152.9 },
  };
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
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
  const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ");
  const parts = [
    street,
    tags["addr:city"],
    tags["addr:province"] || tags["addr:state"],
    tags["addr:postcode"],
  ].filter(Boolean);
  return parts.join(", ");
}

function normalizeElement(el: any, originLat: number, originLng: number, areaRef: AreaPriceRef) {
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
  let lastError: unknown;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          "User-Agent": "CanadaGasPriceApp/1.0 (https://xiaoqi.com)",
        },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(12000),
      });

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Overpass ${res.status}: ${text.slice(0, 120)}`);
      }

      return await res.json();
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Overpass request failed");
}

async function fetchRealStations(lat: number, lng: number, radiusKm: number) {
  const radiusMeters = Math.round(radiusKm * 1000);
  const query = `
[out:json][timeout:12];
(
  node["amenity"="fuel"](around:${radiusMeters},${lat},${lng});
  way["amenity"="fuel"](around:${radiusMeters},${lat},${lng});
);
out center ${MAX_STATIONS};
`.trim();

  const [raw, officialByRegion] = await Promise.all([
    queryOverpass(query),
    getLatestOfficialPrices(),
  ]);

  const regionKey = detectRegionKey(lat, lng);
  const areaRef = officialByRegion[regionKey] ?? officialByRegion.QC;
  const elements = Array.isArray(raw?.elements) ? raw.elements : [];

  const stations = elements
    .map((el: any) => normalizeElement(el, lat, lng, areaRef))
    .filter((s: any): s is NonNullable<typeof s> => Boolean(s))
    .sort((a: any, b: any) => a.distance - b.distance)
    .slice(0, MAX_STATIONS);

  return {
    stations,
    areaReference: areaRef,
    region: regionKey,
    asOf: areaRef.date,
    count: stations.length,
    source: "osm-overpass",
    mock: false,
  };
}

export async function GET(req: NextRequest) {
  const useMock = process.env.USE_MOCK_GAS_API === "true";
  const { searchParams } = new URL(req.url);

  const lat = Number(searchParams.get("lat") || "45.5017");
  const lng = Number(searchParams.get("lng") || "-73.5673");
  const radius = Math.min(25, Math.max(1, Number(searchParams.get("radius") || "10") || 10));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ error: "Invalid lat/lng" }, { status: 400 });
  }

  try {
    if (useMock) {
      return NextResponse.json({
        stations: MOCK_STATIONS,
        asOf: new Date().toISOString().slice(0, 10),
        count: MOCK_STATIONS.length,
        mock: true,
      });
    }

    const cacheKey = `${lat.toFixed(2)}:${lng.toFixed(2)}:${radius}`;
    const now = Date.now();
    const cached = stationCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return NextResponse.json(cached.payload, { headers: { "X-Cache": "HIT" } });
    }

    let task = inflightStations.get(cacheKey);
    if (!task) {
      task = fetchRealStations(lat, lng, radius).then((payload) => {
        stationCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
        return payload;
      });
      inflightStations.set(cacheKey, task);
    }

    try {
      const payload = await task;
      return NextResponse.json(payload, { headers: { "X-Cache": "MISS" } });
    } finally {
      inflightStations.delete(cacheKey);
    }
  } catch (error: any) {
    console.error("Stations API error:", error);
    const isTimeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    return NextResponse.json(
      {
        error: isTimeout ? "Overpass API timeout" : error?.message || "Failed to fetch stations",
        stations: [],
      },
      { status: isTimeout ? 504 : 500 }
    );
  }
}