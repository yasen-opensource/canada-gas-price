// src/lib/gas-open-data.ts
import { gunzipSync } from "node:zlib";

export type RegionCode = "QC" | "ON" | "BC" | "AB";

export type DailyPricePoint = {
  date: string; // YYYY-MM-DD
  regular: number;
  midgrade: number;
  premium: number;
  diesel: number;
};

export type LiveQuebecStationMatch = {
  name?: string;
  address?: string;
  lat: number;
  lng: number;
  distanceKm: number;
  prices: {
    regular?: number | null;
    midgrade?: number | null;
    premium?: number | null;
    diesel?: number | null;
  };
  updatedAt?: string;
  rawProperties: Record<string, unknown>;
};

type GeoJsonFeature = {
  type?: string;
  geometry?: {
    type?: string;
    coordinates?: unknown;
  };
  properties?: Record<string, unknown>;
};

const ONTARIO_CSV_URL =
  "https://ontario.ca/v1/files/fuel-prices/canadianpumppricesall.csv";

const QUEBEC_GEOJSON_URL = "https://regieessencequebec.ca/stations.geojson.gz";
const SERIES_CACHE_TTL_MS = 10 * 60 * 1000;
const GEOJSON_CACHE_TTL_MS = 5 * 60 * 1000;

const seriesCache = new Map<string, { expiresAt: number; data: DailyPricePoint[] }>();
let geojsonCache: { expiresAt: number; features: GeoJsonFeature[] } | null = null;

function normalizeDate(raw: string): string | null {
  const s = raw.replace(/"/g, "").trim();
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  }
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (us) {
    return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  }
  return null;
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

function toCentsPerLitre(val: unknown): number | null {
  if (val === null || val === undefined || val === "") return null;
  const cleaned = String(val).replace(",", ".").replace(/[^0-9.-]/g, "");
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  const cents = num < 10 ? num * 100 : num;
  if (cents < 70 || cents > 320) return null;
  return Number(cents.toFixed(1));
}

function pickFirstNumber(
  props: Record<string, unknown>,
  keys: string[]
): number | null {
  for (const key of keys) {
    if (key in props) {
      const parsed = toCentsPerLitre(props[key]);
      if (parsed !== null) return parsed;
    }
  }
  // Fallback: fuzzy match keys in properties
  for (const [k, v] of Object.entries(props)) {
    const lower = k.toLowerCase();
    if (keys.some((target) => lower.includes(target))) {
      const parsed = toCentsPerLitre(v);
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

function pickTimestamp(props: Record<string, unknown>): string | undefined {
  const keys = [
    "updated_at",
    "updatedAt",
    "date_maj",
    "maj",
    "timestamp",
    "date",
    "last_update",
  ];
  for (const k of keys) {
    const val = props[k];
    if (typeof val === "string" && val.trim()) {
      return val.trim();
    }
  }
  return undefined;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const val =
    sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return Number(val.toFixed(1));
}

function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Fetches and caches the live Régie essence Québec GeoJSON feed.
 */
export async function fetchQuebecGeoJsonFeatures(): Promise<GeoJsonFeature[]> {
  const now = Date.now();
  if (geojsonCache && geojsonCache.expiresAt > now) {
    return geojsonCache.features;
  }

  try {
    const res = await fetch(QUEBEC_GEOJSON_URL, {
      headers: {
        "User-Agent": "CanadaGasPriceApp/1.0 (https://xiaoqi.com)",
        Accept: "application/gzip, application/octet-stream, application/json, */*",
      },
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      console.warn("[RegieGeoJSON] HTTP status:", res.status);
      return geojsonCache?.features ?? [];
    }

    const buf = Buffer.from(await res.arrayBuffer());
    const isGzip = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
    const rawJson = isGzip ? gunzipSync(buf).toString("utf-8") : buf.toString("utf-8");
    const parsed = JSON.parse(rawJson);
    const features = Array.isArray(parsed?.features)
      ? (parsed.features as GeoJsonFeature[])
      : [];

    if (features.length > 0) {
      geojsonCache = { expiresAt: now + GEOJSON_CACHE_TTL_MS, features };
    }
    return features;
  } catch (err) {
    console.warn("[RegieGeoJSON] fetch error:", err);
    return geojsonCache?.features ?? [];
  }
}

/**
 * Finds the nearest live Québec station within `radiusKm` (default 0.35 km).
 */
export async function findNearestQuebecStation(
  lat: number,
  lng: number,
  radiusKm = 0.35
): Promise<LiveQuebecStationMatch | null> {
  const features = await fetchQuebecGeoJsonFeatures();
  let best: { dist: number; lat: number; lng: number; props: Record<string, unknown> } | null =
    null;

  for (const f of features) {
    const coords = f.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const fLng = Number(coords[0]);
    const fLat = Number(coords[1]);
    if (!Number.isFinite(fLat) || !Number.isFinite(fLng)) continue;

    const dist = haversineKm(lat, lng, fLat, fLng);
    if (dist <= radiusKm && (!best || dist < best.dist)) {
      best = { dist, lat: fLat, lng: fLng, props: f.properties ?? {} };
    }
  }

  if (!best) return null;

  const props = best.props;
  const regular = pickFirstNumber(props, [
    "regular",
    "ordinaire",
    "essence_ordinaire",
    "prix_ordinaire",
    "reg",
  ]);
  const midgrade = pickFirstNumber(props, [
    "midgrade",
    "intermediaire",
    "moyen",
    "mid",
  ]);
  const premium = pickFirstNumber(props, [
    "premium",
    "super",
    "essence_super",
    "prix_super",
  ]);
  const diesel = pickFirstNumber(props, ["diesel", "gasoil", "ultra_bas_soufre"]);

  const name =
    typeof props.name === "string"
      ? props.name
      : typeof props.nom === "string"
        ? props.nom
        : typeof props.brand === "string"
          ? props.brand
          : undefined;

  const address =
    typeof props.address === "string"
      ? props.address
      : typeof props.adresse === "string"
        ? props.adresse
        : undefined;

  return {
    name,
    address,
    lat: best.lat,
    lng: best.lng,
    distanceKm: Number(best.dist.toFixed(3)),
    prices: { regular, midgrade, premium, diesel },
    updatedAt: pickTimestamp(props),
    rawProperties: props,
  };
}

/**
 * Computes the current Québec regional benchmark from live GeoJSON features.
 */
async function fetchLatestQuebecLiveBenchmark(): Promise<DailyPricePoint | null> {
  const features = await fetchQuebecGeoJsonFeatures();
  if (features.length === 0) return null;

  const regulars: number[] = [];
  const midgrades: number[] = [];
  const premiums: number[] = [];
  const diesels: number[] = [];
  let latestDate = new Date().toISOString().slice(0, 10);

  for (const f of features) {
    const props = f.properties ?? {};
    const reg = pickFirstNumber(props, [
      "regular",
      "ordinaire",
      "essence_ordinaire",
      "prix_ordinaire",
      "reg",
    ]);
    if (reg !== null) regulars.push(reg);

    const mid = pickFirstNumber(props, ["midgrade", "intermediaire", "moyen", "mid"]);
    if (mid !== null) midgrades.push(mid);

    const pre = pickFirstNumber(props, ["premium", "super", "essence_super", "prix_super"]);
    if (pre !== null) premiums.push(pre);

    const die = pickFirstNumber(props, ["diesel", "gasoil", "ultra_bas_soufre"]);
    if (die !== null) diesels.push(die);

    const ts = pickTimestamp(props);
    const norm = ts ? normalizeDate(ts) : null;
    if (norm && norm > latestDate) {
      latestDate = norm;
    }
  }

  const regMed = median(regulars);
  if (regMed === null) return null;

  return {
    date: latestDate,
    regular: regMed,
    midgrade: median(midgrades) ?? Number((regMed + 9).toFixed(1)),
    premium: median(premiums) ?? Number((regMed + 18).toFixed(1)),
    diesel: median(diesels) ?? Number((regMed + 12).toFixed(1)),
  };
}

/**
 * Parses historical/regional series and overlays live Québec benchmark data when available.
 */
export async function fetchOfficialSeriesByRegion(
  region: RegionCode,
  days = 90
): Promise<DailyPricePoint[]> {
  const cacheKey = `${region}:${days}`;
  const now = Date.now();
  const cached = seriesCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }

  const mapByDate = new Map<string, DailyPricePoint>();

  try {
    const res = await fetch(ONTARIO_CSV_URL, {
      headers: { "User-Agent": "CanadaGasPriceApp/1.0 (https://xiaoqi.com)" },
      signal: AbortSignal.timeout(10000),
    });

    if (res.ok) {
      const text = await res.text();
      const lines = text.split(/\r?\n/).filter(Boolean);
      if (lines.length >= 2) {
        const headers = parseCsvLine(lines[0]).map((h) =>
          h.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
        );
        const dateIdx = Math.max(
          0,
          headers.findIndex((h) => h.includes("date") || h.includes("survey"))
        );

        const cityKeywords: Record<RegionCode, string[]> = {
          QC: ["montreal", "quebec"],
          ON: ["toronto", "ottawa"],
          BC: ["vancouver"],
          AB: ["calgary", "edmonton"],
        };

        const cityIdx = headers.findIndex((h) =>
          cityKeywords[region].some((kw) => h.includes(kw))
        );

        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - days);

        for (let i = 1; i < lines.length; i++) {
          const cols = parseCsvLine(lines[i]);
          const date = normalizeDate(cols[dateIdx] || "");
          if (!date || new Date(date) < cutoff) continue;

          const rawVal = cityIdx >= 0 ? Number(cols[cityIdx]) : NaN;
          if (!Number.isFinite(rawVal) || rawVal <= 0) continue;

          const regular = Number((rawVal < 10 ? rawVal * 100 : rawVal).toFixed(1));
          mapByDate.set(date, {
            date,
            regular,
            midgrade: Number((regular + 9).toFixed(1)),
            premium: Number((regular + 18).toFixed(1)),
            diesel: Number((regular + 12).toFixed(1)),
          });
        }
      }
    }
  } catch (err) {
    console.warn("[OpenData] CSV fetch failed:", err);
  }

  if (region === "QC") {
    const liveQc = await fetchLatestQuebecLiveBenchmark();
    if (liveQc) {
      mapByDate.set(liveQc.date, liveQc);
    }
  }

  const result = Array.from(mapByDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  if (result.length > 0) {
    seriesCache.set(cacheKey, { expiresAt: now + SERIES_CACHE_TTL_MS, data: result });
  }

  return result;
}

export function getFallbackPriceByRegion(region: RegionCode): DailyPricePoint {
  const date = new Date().toISOString().slice(0, 10);
  switch (region) {
    case "BC":
      return { date, regular: 168.9, midgrade: 177.9, premium: 186.9, diesel: 176.9 };
    case "AB":
      return { date, regular: 138.9, midgrade: 147.9, premium: 156.9, diesel: 152.9 };
    case "ON":
      return { date, regular: 156.6, midgrade: 165.6, premium: 174.6, diesel: 168.6 };
    case "QC":
    default:
      return { date, regular: 153.9, midgrade: 162.9, premium: 171.9, diesel: 165.9 };
  }
}