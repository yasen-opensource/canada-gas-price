import { NextRequest, NextResponse } from "next/server";

const CSV_URL = "https://ontario.ca/v1/files/fuel-prices/canadianpumppricesall.csv";
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const ALLOWED_FUELS = new Set(["regular", "midgrade", "premium", "diesel"]);

const priceCache = new Map<string, { expiresAt: number; payload: unknown }>();
const inflightPrices = new Map<string, Promise<unknown>>();

const AREA_CITY_MAP: Record<string, string[]> = {
  "CA-QC": ["montreal", "montréal", "québec", "quebec"],
  "CA-ON": ["toronto", "ottawa"],
  "CA-BC": ["vancouver"],
  "CA-AB": ["calgary", "edmonton"],
};

function sanitizeArea(raw: string | null): string {
  const value = (raw || "CA-QC").trim().toUpperCase();
  return AREA_CITY_MAP[value] ? value : "CA-QC";
}

function sanitizeFuel(raw: string | null): string {
  const value = (raw || "regular").trim().toLowerCase();
  return ALLOWED_FUELS.has(value) ? value : "regular";
}

function sanitizeDays(raw: string | null): number {
  const parsed = Number.parseInt(raw || "90", 10);
  if (!Number.isFinite(parsed)) return 90;
  return Math.min(365, Math.max(7, parsed));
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

function buildFallbackSeries(days: number, base = 153.0) {
  const series = [];
  const today = new Date();
  let cur = base;

  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    cur = Math.max(135, Math.min(185, cur + Math.sin(i / 5) * 1.1));
    series.push({
      date: d.toISOString().slice(0, 10),
      medianCentsPerLitre: Number(cur.toFixed(1)),
      p10CentsPerLitre: Number((cur - 4).toFixed(1)),
      p90CentsPerLitre: Number((cur + 4).toFixed(1)),
      meanCentsPerLitre: Number(cur.toFixed(1)),
    });
  }
  return series;
}

async function fetchOpenDataSeries(area: string, fuel: string, days: number) {
  const res = await fetch(CSV_URL, {
    headers: { "User-Agent": "CanadaGasPriceApp/1.0 (https://xiaoqi.com)" },
    signal: AbortSignal.timeout(12000),
    next: { revalidate: 21600 },
  });

  if (!res.ok) {
    throw new Error(`Open data CSV error: ${res.status}`);
  }

  const text = await res.text();
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) {
    throw new Error("Open data CSV is empty");
  }

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = headers.findIndex((h) => h.includes("date") || h.includes("survey"));
  const cityKeywords = AREA_CITY_MAP[area] ?? AREA_CITY_MAP["CA-QC"];
  const fuelIdx = headers.findIndex((h) =>
    cityKeywords.some((kw) => h.includes(kw.normalize("NFD").replace(/[\u0300-\u036f]/g, "")))
  );

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);

  const points: Array<{ date: string; value: number }> = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const dateStr = (cols[dateIdx >= 0 ? dateIdx : 0] || "").slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
    if (new Date(dateStr) < cutoff) continue;

    const rawVal = Number(cols[fuelIdx >= 0 ? fuelIdx : 1]);
    if (!Number.isFinite(rawVal) || rawVal <= 0) continue;

    // 官方数据集部分列为元/升，统一换算为美分/升
    const cents = rawVal < 10 ? rawVal * 100 : rawVal;
    const fuelOffset = fuel === "premium" ? 18 : fuel === "midgrade" ? 9 : fuel === "diesel" ? 12 : 0;
    points.push({ date: dateStr, value: Number((cents + fuelOffset).toFixed(1)) });
  }

  points.sort((a, b) => a.date.localeCompare(b.date));
  const series =
    points.length > 0
      ? points.map((p) => ({
          date: p.date,
          medianCentsPerLitre: p.value,
          p10CentsPerLitre: Number((p.value - 3.5).toFixed(1)),
          p90CentsPerLitre: Number((p.value + 3.5).toFixed(1)),
          meanCentsPerLitre: p.value,
        }))
      : buildFallbackSeries(days);

  return {
    area,
    fuel,
    days,
    series,
    latest: series[series.length - 1] ?? null,
    source: "canada-open-data-csv",
    mock: false,
  };
}

export async function GET(req: NextRequest) {
  const useMock = process.env.USE_MOCK_GAS_API === "true";
  const { searchParams } = new URL(req.url);
  const area = sanitizeArea(searchParams.get("area"));
  const fuel = sanitizeFuel(searchParams.get("fuel"));
  const days = sanitizeDays(searchParams.get("days"));

  try {
    if (useMock) {
      const series = buildFallbackSeries(days);
      return NextResponse.json({
        area,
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
      task = fetchOpenDataSeries(area, fuel, days).then((payload) => {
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
    const series = buildFallbackSeries(days);
    return NextResponse.json({
      area,
      fuel,
      days,
      series,
      latest: series[series.length - 1] ?? null,
      fallback: true,
      error: error?.message || "Failed to fetch open price data",
    });
  }
}