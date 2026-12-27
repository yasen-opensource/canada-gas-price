import { NextRequest, NextResponse } from "next/server";

const CACHE_TTL_MS = 60 * 60 * 1000;
const ALLOWED_FUELS = new Set(["regular", "midgrade", "premium", "diesel"]);

const priceCache = new Map<string, { expiresAt: number; payload: unknown }>();
const inflightPrices = new Map<string, Promise<unknown>>();

function sanitizeArea(raw: string | null): string {
  const value = (raw || "CA-QC").trim().toUpperCase();
  if (value === "CA" || /^CA-[A-Z]{2}$/.test(value) || /^[A-Z0-9]{3}$/.test(value)) {
    return value;
  }
  return "CA-QC";
}

function sanitizeFuel(raw: string | null): string {
  const value = (raw || "regular").trim().toLowerCase();
  return ALLOWED_FUELS.has(value) ? value : "regular";
}

function sanitizeDays(raw: string | null): number {
  const parsed = Number.parseInt(raw || "90", 10);
  if (!Number.isFinite(parsed)) return 90;
  return Math.min(365, Math.max(1, parsed));
}

function buildMockSeries(days: number) {
  const series = [];
  const today = new Date();
  let basePrice = 152.5;

  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(today);
    date.setDate(date.getDate() - i);

    basePrice += (Math.random() - 0.48) * 2.2;
    basePrice = Math.max(142, Math.min(168, basePrice));

    series.push({
      date: date.toISOString().slice(0, 10),
      medianCentsPerLitre: Number(basePrice.toFixed(1)),
      p10CentsPerLitre: Number((basePrice - 3.8).toFixed(1)),
      p90CentsPerLitre: Number((basePrice + 4.5).toFixed(1)),
      meanCentsPerLitre: Number((basePrice + 0.3).toFixed(1)),
      stations: 110 + Math.floor(Math.random() * 50),
    });
  }

  return series;
}

async function fetchRealPrices(area: string, fuel: string, days: number) {
  const url = new URL("https://api.cardog.app/v2/fuel/prices");
  url.searchParams.set("area", area);
  url.searchParams.set("fuel", fuel);
  url.searchParams.set("days", String(days));

  const res = await fetch(url.toString(), {
    headers: {
      "x-api-key": process.env.CARDOG_API_KEY!,
      "Cardog-Version": "2026-10-26",
    },
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 3600 },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error("Cardog prices error:", res.status, text.slice(0, 200));
    throw new Error(`Cardog prices error: ${res.status}`);
  }

  const raw = await res.json();
  const series = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.series)
      ? raw.series
      : Array.isArray(raw?.prices)
        ? raw.prices
        : [];

  return {
    area,
    fuel,
    days,
    series,
    latest: series.length > 0 ? series[series.length - 1] : null,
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
    // ---------- Mock 模式 ----------
    if (useMock) {
      console.log("[API] Using MOCK price trend data");
      const series = buildMockSeries(days);
      await new Promise((r) => setTimeout(r, 200));

      return NextResponse.json({
        area,
        fuel,
        days,
        series,
        latest: series[series.length - 1] ?? null,
        mock: true,
      });
    }

    // ---------- 真实模式 ----------
    if (!process.env.CARDOG_API_KEY) {
      return NextResponse.json(
        { error: "CARDOG_API_KEY is not set" },
        { status: 500 }
      );
    }

    const cacheKey = `${area}:${fuel}:${days}`;
    const now = Date.now();
    const cached = priceCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return NextResponse.json(cached.payload, { headers: { "X-Cache": "HIT" } });
    }

    let task = inflightPrices.get(cacheKey);
    if (!task) {
      task = fetchRealPrices(area, fuel, days).then((payload) => {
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
    const isTimeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    return NextResponse.json(
      {
        error: isTimeout ? "Cardog prices API timeout" : error?.message || "Failed to fetch prices",
        series: [],
        latest: null,
      },
      { status: isTimeout ? 504 : 500 }
    );
  }
}