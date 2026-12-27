import { NextRequest, NextResponse } from "next/server";

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_STATIONS = 50;

const stationCache = new Map<string, { expiresAt: number; payload: unknown }>();
const inflightStations = new Map<string, Promise<unknown>>();

// ==================== Mock 数据 ====================
const MOCK_STATIONS = [
  {
    id: "esso-pointe-claire",
    brand: "Esso",
    name: "Esso Pointe-Claire",
    address: "800 Blvd St-Jean, Pointe-Claire, QC",
    lat: 45.4568,
    lng: -73.8215,
    prices: {
      regular: 154.9,
      midgrade: 164.9,
      premium: 174.9,
      diesel: 168.9,
    },
    postedAt: new Date().toISOString(),
  },
  {
    id: "petro-canada-dorval",
    brand: "Petro-Canada",
    name: "Petro-Canada Dorval",
    address: "455 Ave Dorval, Dorval, QC",
    lat: 45.4482,
    lng: -73.7501,
    prices: {
      regular: 152.9,
      midgrade: 162.9,
      premium: 172.9,
      diesel: 166.9,
    },
    postedAt: new Date().toISOString(),
  },
  {
    id: "shell-lachine",
    brand: "Shell",
    name: "Shell Lachine",
    address: "3200 Rue Notre-Dame, Lachine, QC",
    lat: 45.4415,
    lng: -73.6762,
    prices: {
      regular: 155.9,
      midgrade: 165.9,
      premium: 175.9,
      diesel: 169.9,
    },
    postedAt: new Date().toISOString(),
  },
  {
    id: "ultramar-kirkland",
    brand: "Ultramar",
    name: "Ultramar Kirkland",
    address: "3100 Blvd Saint-Charles, Kirkland, QC",
    lat: 45.4501,
    lng: -73.8654,
    prices: {
      regular: 151.9,
      midgrade: 161.9,
      premium: 171.9,
      diesel: 165.9,
    },
    postedAt: new Date().toISOString(),
  },
  {
    id: "costco-gas-pointe-claire",
    brand: "Costco",
    name: "Costco Gasoline",
    address: "9901 Boul Saint-Jean, Pointe-Claire, QC",
    lat: 45.4625,
    lng: -73.8302,
    prices: {
      regular: 147.9,
      premium: 167.9,
      diesel: 162.9,
    },
    postedAt: new Date().toISOString(),
  },
  {
    id: "esso-montreal-west",
    brand: "Esso",
    name: "Esso Montréal-Ouest",
    address: "6500 Rue Sherbrooke O, Montréal, QC",
    lat: 45.4668,
    lng: -73.6451,
    prices: {
      regular: 156.9,
      midgrade: 166.9,
      premium: 176.9,
      diesel: 170.9,
    },
    postedAt: new Date().toISOString(),
  },
  {
    id: "petro-canada-ndg",
    brand: "Petro-Canada",
    name: "Petro-Canada NDG",
    address: "5800 Ave de Monkland, Montréal, QC",
    lat: 45.4721,
    lng: -73.6289,
    prices: {
      regular: 153.9,
      midgrade: 163.9,
      premium: 173.9,
      diesel: 167.9,
    },
    postedAt: new Date().toISOString(),
  },
  {
    id: "shell-westmount",
    brand: "Shell",
    name: "Shell Westmount",
    address: "4895 Rue Sherbrooke O, Westmount, QC",
    lat: 45.4789,
    lng: -73.6102,
    prices: {
      regular: 157.9,
      midgrade: 167.9,
      premium: 177.9,
      diesel: 171.9,
    },
    postedAt: new Date().toISOString(),
  },
];

function formatAddress(raw: any): string {
  const addr = raw?.address ?? raw?.location?.address ?? raw?.street;
  if (typeof addr === "string") return addr;
  if (addr && typeof addr === "object") {
    return [
      addr.street ?? addr.line1 ?? addr.address1,
      addr.city ?? addr.locality,
      addr.region ?? addr.province ?? addr.state,
      addr.postalCode ?? addr.postal_code,
    ]
      .filter(Boolean)
      .join(", ");
  }
  return "";
}

function extractCoords(raw: any): { lat: number; lng: number } {
  let lat = Number(
    raw?.lat ??
      raw?.latitude ??
      raw?.location?.lat ??
      raw?.location?.latitude ??
      raw?.coordinates?.lat ??
      raw?.coordinates?.latitude ??
      NaN
  );
  let lng = Number(
    raw?.lng ??
      raw?.lon ??
      raw?.longitude ??
      raw?.location?.lng ??
      raw?.location?.lon ??
      raw?.location?.longitude ??
      raw?.coordinates?.lng ??
      raw?.coordinates?.lon ??
      raw?.coordinates?.longitude ??
      NaN
  );

  const coords = raw?.geometry?.coordinates ?? raw?.location?.coordinates;
  if ((!Number.isFinite(lat) || !Number.isFinite(lng)) && Array.isArray(coords) && coords.length >= 2) {
    lng = Number(coords[0]);
    lat = Number(coords[1]);
  }

  return {
    lat: Number.isFinite(lat) ? lat : 0,
    lng: Number.isFinite(lng) ? lng : 0,
  };
}

function extractPrice(val: any): number | undefined {
  if (typeof val === "number" && Number.isFinite(val)) {
    return val > 0 && val < 10 ? Number((val * 100).toFixed(1)) : val;
  }
  if (typeof val === "string") {
    const cleaned = Number(val.replace(/[^\d.]/g, ""));
    if (!Number.isFinite(cleaned)) return undefined;
    return cleaned > 0 && cleaned < 10 ? Number((cleaned * 100).toFixed(1)) : cleaned;
  }
  if (val && typeof val === "object") {
    const rawNum = Number(
      val.centsPerLitre ??
        val.cents_per_litre ??
        val.cents ??
        val.pricePerLitre ??
        val.price_per_litre ??
        val.cadPerLitre ??
        val.cad_per_litre ??
        val.amount ??
        val.price ??
        val.value ??
        NaN
    );
    if (!Number.isFinite(rawNum)) return undefined;
    if (
      val.centsPerLitre !== undefined ||
      val.cents_per_litre !== undefined ||
      val.cents !== undefined
    ) {
      return rawNum;
    }
    return rawNum > 0 && rawNum < 10 ? Number((rawNum * 100).toFixed(1)) : rawNum;
  }
  return undefined;
}

function extractPricesMap(raw: any): Record<string, number> {
  const prices: Record<string, number> = {};
  const candidates = [
    raw?.prices,
    raw?.fuelPrices,
    raw?.fuel_prices,
    raw?.fuels,
    raw?.offers,
    raw?.stationPrices,
    raw?.priceList,
  ];

  const assignFuel = (key: string, value: any) => {
    const parsed = extractPrice(value);
    if (parsed === undefined) return;
    const k = key.toLowerCase();
    if (k.includes("regular") || k === "gas" || k === "gasoline" || k === "unleaded" || k === "87") {
      prices.regular ??= parsed;
    } else if (k.includes("mid") || k === "89") {
      prices.midgrade ??= parsed;
    } else if (k.includes("premium") || k.includes("super") || k.includes("v-power") || k === "91" || k === "93") {
      prices.premium ??= parsed;
    } else if (k.includes("diesel") || k.includes("dsl")) {
      prices.diesel ??= parsed;
    }
  };

  for (const source of candidates) {
    if (!source) continue;
    if (Array.isArray(source)) {
      for (const item of source) {
        const label = String(
          item?.fuelType ?? item?.fuel ?? item?.type ?? item?.grade ?? item?.name ?? item?.code ?? ""
        );
        assignFuel(label, item);
      }
    } else if (typeof source === "object") {
      for (const [k, v] of Object.entries(source)) {
        assignFuel(k, v);
      }
    }
  }

  return prices;
}

function normalizeStation(raw: any, idx: number) {
  const { lat, lng } = extractCoords(raw);
  const prices = extractPricesMap(raw);

  return {
    id: String(raw?.id ?? raw?.station_id ?? `st-${idx}`),
    brand: String(raw?.brand ?? raw?.name ?? "Unknown"),
    name: raw?.name ? String(raw.name) : undefined,
    address: formatAddress(raw),
    lat,
    lng,
    prices,
    postedAt: raw?.postedAt ?? raw?.updated_at ?? raw?.updatedAt ?? undefined,
    distance: typeof raw?.distance_km === "number" ? raw.distance_km : raw?.distance,
  };
}

// ==================== 真实请求 ====================
async function fetchRealStations(lat: number, lng: number, radius: number) {
  const url = new URL("https://api.cardog.app/v2/fuel/stations");
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lng", String(lng));
  url.searchParams.set("radius_km", String(radius));
  url.searchParams.set("limit", String(MAX_STATIONS));

  const res = await fetch(url.toString(), {
    headers: {
      "x-api-key": process.env.CARDOG_API_KEY!,
      "Cardog-Version": "2026-10-26",
    },
    signal: AbortSignal.timeout(8000),
    next: { revalidate: 300 },
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    console.error("Cardog error:", res.status, text.slice(0, 200));
    throw new Error(`Cardog API error: ${res.status}`);
  }

  const raw = await res.json();
  console.log("[API] Cardog raw keys:", Object.keys(raw || {}));

  const list = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.stations)
      ? raw.stations
      : Array.isArray(raw?.data)
        ? raw.data
        : Array.isArray(raw?.results)
          ? raw.results
          : [];

  if (list.length > 0) {
    console.log("[API] Cardog sample station:", JSON.stringify(list[0]).slice(0, 1200));
  }

  const stations = list
    .slice(0, MAX_STATIONS)
    .map(normalizeStation)
    .filter(
      (s: any) =>
        Number.isFinite(s.lat) &&
        Number.isFinite(s.lng) &&
        (s.lat !== 0 || s.lng !== 0)
    );

  return {
    stations,
    asOf: new Date().toISOString().slice(0, 10),
    count: stations.length,
    mock: false,
  };
}

// ==================== 路由处理 ====================
export async function GET(req: NextRequest) {
  const useMock = process.env.USE_MOCK_GAS_API === "true";
  const { searchParams } = new URL(req.url);

  const lat = Number(searchParams.get("lat") || "45.5017");
  const lng = Number(searchParams.get("lng") || "-73.5673");
  const radius = Math.min(50, Math.max(1, Number(searchParams.get("radius") || "10") || 10));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ error: "Invalid lat/lng" }, { status: 400 });
  }

  try {
    // ---------- Mock 模式 ----------
    if (useMock) {
      console.log("[API] Using MOCK stations data");
      await new Promise((r) => setTimeout(r, 280));

      return NextResponse.json({
        stations: MOCK_STATIONS,
        asOf: new Date().toISOString().slice(0, 10),
        count: MOCK_STATIONS.length,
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

    const cacheKey = `${lat.toFixed(2)}:${lng.toFixed(2)}:${radius}`;
    const now = Date.now();
    const cached = stationCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return NextResponse.json(cached.payload, { headers: { "X-Cache": "HIT" } });
    }

    let task = inflightStations.get(cacheKey);
    if (!task) {
      console.log("[API] Using REAL Cardog stations data");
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
        error: isTimeout ? "Cardog API timeout" : error.message || "Failed to fetch stations",
        stations: [],
      },
      { status: isTimeout ? 504 : 500 }
    );
  }
}