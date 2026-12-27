import { NextRequest, NextResponse } from "next/server";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const geoCache = new Map<string, { expiresAt: number; payload: unknown }>();
const inflightGeo = new Map<string, Promise<unknown>>();

const MOCK_LOCATIONS: Array<{
  keywords: string[];
  lat: string;
  lon: string;
  display_name: string;
}> = [
  {
    keywords: ["pointe", "claire", "st-jean"],
    lat: "45.4568",
    lon: "-73.8215",
    display_name: "Pointe-Claire, Québec, Canada",
  },
  {
    keywords: ["toronto"],
    lat: "43.6532",
    lon: "-79.3832",
    display_name: "Toronto, Ontario, Canada",
  },
  {
    keywords: ["vancouver"],
    lat: "49.2827",
    lon: "-123.1207",
    display_name: "Vancouver, British Columbia, Canada",
  },
  {
    keywords: ["ottawa"],
    lat: "45.4215",
    lon: "-75.6972",
    display_name: "Ottawa, Ontario, Canada",
  },
  {
    keywords: ["calgary"],
    lat: "51.0447",
    lon: "-114.0719",
    display_name: "Calgary, Alberta, Canada",
  },
];

function buildMockGeocode(q: string) {
  const lower = q.toLowerCase();
  const matched = MOCK_LOCATIONS.find((item) =>
    item.keywords.some((kw) => lower.includes(kw))
  );

  if (matched) {
    return [
      {
        lat: matched.lat,
        lon: matched.lon,
        display_name: matched.display_name,
      },
    ];
  }

  return [
    {
      lat: "45.5017",
      lon: "-73.5673",
      display_name: "Montréal, Québec, Canada",
    },
  ];
}

async function fetchRealGeocode(q: string) {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "json");
  url.searchParams.set("q", q);
  url.searchParams.set("countrycodes", "ca");
  url.searchParams.set("limit", "5");

  const res = await fetch(url.toString(), {
    headers: {
      "User-Agent": "CanadaGasPriceApp/1.0 (https://xiaoqi.com)",
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(6000),
    next: { revalidate: 86400 },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error("Nominatim error:", res.status, text.slice(0, 200));
    throw new Error(`Nominatim error: ${res.status}`);
  }

  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

export async function GET(req: NextRequest) {
  const useMock = process.env.USE_MOCK_GAS_API === "true";
  const q = (new URL(req.url).searchParams.get("q") || "").trim();

  if (!q) {
    return NextResponse.json({ error: "q required" }, { status: 400 });
  }
  if (q.length > 120) {
    return NextResponse.json({ error: "q too long" }, { status: 400 });
  }

  // ---------- Mock 模式 ----------
  if (useMock) {
    console.log("[API] Using MOCK geocode for:", q);
    await new Promise((r) => setTimeout(r, 200));
    return NextResponse.json(buildMockGeocode(q));
  }

  // ---------- 真实模式 ----------
  const cacheKey = q.toLowerCase();
  const now = Date.now();
  const cached = geoCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json(cached.payload, { headers: { "X-Cache": "HIT" } });
  }

  let task = inflightGeo.get(cacheKey);
  if (!task) {
    task = fetchRealGeocode(q).then((payload) => {
      geoCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, payload });
      return payload;
    });
    inflightGeo.set(cacheKey, task);
  }

  try {
    const payload = await task;
    return NextResponse.json(payload, { headers: { "X-Cache": "MISS" } });
  } catch (error: any) {
    console.error("Geocode error:", error);
    const isTimeout = error?.name === "TimeoutError" || error?.name === "AbortError";
    return NextResponse.json(
      {
        error: isTimeout ? "Geocoding timeout" : error?.message || "Geocoding failed",
        results: [],
      },
      { status: isTimeout ? 504 : 500 }
    );
  } finally {
    inflightGeo.delete(cacheKey);
  }
}