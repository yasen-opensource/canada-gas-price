import { NextRequest, NextResponse } from "next/server";
import {
  fetchOfficialSeriesByRegion,
  getFallbackPriceByRegion,
  type RegionCode,
} from "@/lib/gas-open-data";

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const ALLOWED_FUELS = new Set(["regular", "midgrade", "premium", "diesel"]);

// 加拿大全部 10 个省 + 3 个地区
const ALLOWED_AREAS = new Set<RegionCode>([
  "BC",
  "AB",
  "SK",
  "MB",
  "ON",
  "QC",
  "NB",
  "NS",
  "PE",
  "NL",
  "YT",
  "NT",
  "NU",
]);

const REGION_ALIASES: Record<string, RegionCode> = {
  PEI: "PE",
  "CA-PEI": "PE",
};

const priceCache = new Map<string, { expiresAt: number; payload: unknown }>();
const inflightPrices = new Map<string, Promise<unknown>>();

function sanitizeArea(raw: string | null): { area: string; region: RegionCode } {
  const value = (raw || "CA-QC").trim().toUpperCase();
  const aliased = REGION_ALIASES[value];
  if (aliased) {
    return { area: `CA-${aliased}`, region: aliased };
  }

  const normalized = value.startsWith("CA-") ? value : `CA-${value}`;
  const regionCode = normalized.replace("CA-", "") as RegionCode;
  if (ALLOWED_AREAS.has(regionCode)) {
    return { area: `CA-${regionCode}`, region: regionCode };
  }
  return { area: "CA-QC", region: "QC" };
}

function sanitizeFuel(raw: string | null): "regular" | "midgrade" | "premium" | "diesel" {
  const value = (raw || "regular").trim().toLowerCase();
  return ALLOWED_FUELS.has(value)
    ? (value as "regular" | "midgrade" | "premium" | "diesel")
    : "regular";
}

function sanitizeDays(raw: string | null): number {
  const parsed = Number.parseInt(raw || "90", 10);
  if (!Number.isFinite(parsed)) return 90;
  return Math.min(365, Math.max(7, parsed));
}

function buildFallbackSeries(region: RegionCode, fuel: string, days: number) {
  const ref = getFallbackPriceByRegion(region);
  const base =
    fuel === "premium"
      ? ref.premium
      : fuel === "midgrade"
        ? ref.midgrade
        : fuel === "diesel"
          ? ref.diesel
          : ref.regular;

  const series = [];
  const today = new Date();
  let cur = base;

  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    cur = Math.max(115, Math.min(230, cur + Math.sin(i / 5) * 1.1));
    series.push({
      date: d.toISOString().slice(0, 10),
      medianCentsPerLitre: Number(cur.toFixed(1)),
      p10CentsPerLitre: Number((cur - 4).toFixed(1)),
      p90CentsPerLitre: Number((cur + 4).toFixed(1)),
      meanCentsPerLitre: Number(cur.toFixed(1)),
      regular: Number(cur.toFixed(1)),
      midgrade: Number((cur + 9).toFixed(1)),
      premium: Number((cur + 18).toFixed(1)),
      diesel: Number((cur + 12).toFixed(1)),
    });
  }
  return series;
}

async function fetchOpenDataSeries(
  area: string,
  region: RegionCode,
  fuel: "regular" | "midgrade" | "premium" | "diesel",
  days: number
) {
  let points: Awaited<ReturnType<typeof fetchOfficialSeriesByRegion>> = [];
  try {
    points = await fetchOfficialSeriesByRegion(region, days);
  } catch (err) {
    console.warn(`Official series lookup failed for ${area}:`, err);
    points = [];
  }

  const series =
    points.length > 0
      ? points.map((p) => {
          const val = p[fuel];
          return {
            date: p.date,
            medianCentsPerLitre: val,
            p10CentsPerLitre: Number((val - 3.5).toFixed(1)),
            p90CentsPerLitre: Number((val + 3.5).toFixed(1)),
            meanCentsPerLitre: val,
            regular: p.regular,
            midgrade: p.midgrade,
            premium: p.premium,
            diesel: p.diesel,
          };
        })
      : buildFallbackSeries(region, fuel, days);

  return {
    area,
    region,
    fuel,
    days,
    series,
    latest: series[series.length - 1] ?? null,
    source: points.length > 0 ? "open-data+regie-qc" : "fallback",
    mock: false,
  };
}

export async function GET(req: NextRequest) {
  const useMock = process.env.USE_MOCK_GAS_API === "true";
  const { searchParams } = new URL(req.url);
  const { area, region } = sanitizeArea(searchParams.get("area"));
  const fuel = sanitizeFuel(searchParams.get("fuel"));
  const days = sanitizeDays(searchParams.get("days"));

  try {
    if (useMock) {
      const series = buildFallbackSeries(region, fuel, days);
      return NextResponse.json({
        area,
        region,
        fuel,
        days,
        series,
        latest: series[series.length - 1] ?? null,
        mock: true,
      });
    }

    const cacheKey = `${area}:${fuel}:${days}`;
    const now = Date.now();
    const cached = priceCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return NextResponse.json(cached.payload, { headers: { "X-Cache": "HIT" } });
    }

    let task = inflightPrices.get(cacheKey);
    if (!task) {
      task = fetchOpenDataSeries(area, region, fuel, days).then((payload) => {
        priceCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
        return payload;
      });
      inflightPrices.set(cacheKey, task);
    }

    try {
      const payload = await task;
      return NextResponse.json(payload, { headers: { "X-Cache": "MISS" } });
    } finally {
      inflightPrices.delete(cacheKey);
    }
  } catch (error: any) {
    console.error("Prices API error:", error);
    const series = buildFallbackSeries(region, fuel, days);
    return NextResponse.json({
      area,
      region,
      fuel,
      days,
      series,
      latest: series[series.length - 1] ?? null,
      fallback: true,
      error: error?.message || "Failed to fetch open price data",
    });
  }
}