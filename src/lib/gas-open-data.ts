// src/lib/gas-open-data.ts
import { gunzipSync } from "node:zlib";

export type RegionCode =
  | "BC"
  | "AB"
  | "SK"
  | "MB"
  | "ON"
  | "QC"
  | "NB"
  | "NS"
  | "PE"
  | "NL"
  | "YT"
  | "NT"
  | "NU";

export type DailyPricePoint = {
  date: string; // YYYY-MM-DD
  regular: number;
  midgrade: number;
  premium: number;
  diesel: number;
};

export type StationPrices = {
  regular?: number | null;
  midgrade?: number | null;
  premium?: number | null;
  diesel?: number | null;
};

export type LiveQuebecStationMatch = {
  name?: string;
  brand?: string;
  status?: string;
  address?: string;
  postalCode?: string;
  region?: string;
  lat: number;
  lng: number;
  distanceKm: number;
  prices: StationPrices;
  updatedAt?: string;
  rawProperties: Record<string, unknown>;
};

type RegiePriceEntry = {
  GasType?: string;
  Price?: string | number;
  IsAvailable?: boolean;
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
  const cleaned = String(val)
    .replace(/¢/g, "")
    .replace(",", ".")
    .replace(/[^0-9.-]/g, "");
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  const cents = num < 10 ? num * 100 : num;
  if (cents < 70 || cents > 350) return null;
  return Number(cents.toFixed(1));
}

function parseRegiePrices(props: Record<string, unknown>): StationPrices {
  const prices: StationPrices = {
    regular: null,
    midgrade: null,
    premium: null,
    diesel: null,
  };

  const list = Array.isArray(props.Prices)
    ? (props.Prices as RegiePriceEntry[])
    : [];

  for (const entry of list) {
    if (entry?.IsAvailable === false) continue;
    const val = toCentsPerLitre(entry?.Price);
    if (val === null) continue;

    const kind = String(entry?.GasType ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

    if (kind.includes("regulier") || kind.includes("regular") || kind.includes("ordinaire")) {
      prices.regular = val;
    } else if (kind.includes("intermediaire") || kind.includes("midgrade") || kind.includes("moyen")) {
      prices.midgrade = val;
    } else if (kind.includes("super") || kind.includes("premium")) {
      prices.premium = val;
    } else if (kind.includes("diesel") || kind.includes("gasoil")) {
      prices.diesel = val;
    }
  }

  return prices;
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
 * Fetches and caches the live Régie essence Québec GeoJSON feed (2,500+ stations).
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
 * Finds the nearest live Québec station within `radiusKm` (default 0.5 km).
 */
export async function findNearestQuebecStation(
  lat: number,
  lng: number,
  radiusKm = 0.5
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
  const prices = parseRegiePrices(props);
  const today = new Date().toISOString().slice(0, 10);
  const hasAnyPrice =
    prices.regular != null ||
    prices.midgrade != null ||
    prices.premium != null ||
    prices.diesel != null;

  return {
    name: typeof props.Name === "string" ? props.Name : undefined,
    brand: typeof props.brand === "string" ? props.brand : undefined,
    status: typeof props.Status === "string" ? props.Status : undefined,
    address: typeof props.Address === "string" ? props.Address : undefined,
    postalCode: typeof props.PostalCode === "string" ? props.PostalCode : undefined,
    region: typeof props.Region === "string" ? props.Region : undefined,
    lat: best.lat,
    lng: best.lng,
    distanceKm: Number(best.dist.toFixed(3)),
    prices,
    updatedAt: hasAnyPrice ? today : undefined,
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

  for (const f of features) {
    const p = parseRegiePrices(f.properties ?? {});
    if (typeof p.regular === "number") regulars.push(p.regular);
    if (typeof p.midgrade === "number") midgrades.push(p.midgrade);
    if (typeof p.premium === "number") premiums.push(p.premium);
    if (typeof p.diesel === "number") diesels.push(p.diesel);
  }

  const regMed = median(regulars);
  if (regMed === null) return null;

  const date = new Date().toISOString().slice(0, 10);
  return {
    date,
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
          SK: ["saskatoon", "regina"],
          MB: ["winnipeg"],
          NB: ["moncton", "fredericton", "saint john"],
          NS: ["halifax"],
          PE: ["charlottetown"],
          NL: ["st. john", "st john", "corner brook"],
          YT: ["whitehorse"],
          NT: ["yellowknife"],
          NU: ["iqaluit"],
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
    case "SK":
      return { date, regular: 142.9, midgrade: 151.9, premium: 160.9, diesel: 156.9 };
    case "MB":
      return { date, regular: 145.9, midgrade: 154.9, premium: 163.9, diesel: 159.9 };
    case "ON":
      return { date, regular: 156.6, midgrade: 165.6, premium: 174.6, diesel: 168.6 };
    case "NB":
      return { date, regular: 158.9, midgrade: 167.9, premium: 176.9, diesel: 172.9 };
    case "NS":
      return { date, regular: 157.9, midgrade: 166.9, premium: 175.9, diesel: 171.9 };
    case "PE":
      return { date, regular: 159.9, midgrade: 168.9, premium: 177.9, diesel: 173.9 };
    case "NL":
      return { date, regular: 163.9, midgrade: 172.9, premium: 181.9, diesel: 177.9 };
    case "YT":
      return { date, regular: 179.9, midgrade: 188.9, premium: 197.9, diesel: 189.9 };
    case "NT":
      return { date, regular: 176.9, midgrade: 185.9, premium: 194.9, diesel: 186.9 };
    case "NU":
      return { date, regular: 184.9, midgrade: 193.9, premium: 202.9, diesel: 194.9 };
    case "QC":
    default:
      return { date, regular: 153.9, midgrade: 162.9, premium: 171.9, diesel: 165.9 };
  }
}