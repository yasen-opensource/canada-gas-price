import { NextRequest, NextResponse } from "next/server";

const USE_MOCK = process.env.USE_MOCK_GAS_API === "true";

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

// ==================== 真实请求 ====================
async function fetchRealStations(lat: string, lng: string, radius: string) {
  const url = `https://api.cardog.app/v2/fuel/stations?lat=${lat}&lng=${lng}&radius_km=${radius}&limit=50`;

  const res = await fetch(url, {
    headers: {
      "x-api-key": process.env.CARDOG_API_KEY!,
      "Cardog-Version": "2026-10-26",
    },
    next: { revalidate: 300 },
  });

  if (!res.ok) {
    const text = await res.text();
    console.error("Cardog error:", res.status, text);
    throw new Error(`Cardog API error: ${res.status}`);
  }

  return res.json();
}

// ==================== 路由处理 ====================
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const lat = searchParams.get("lat") || "45.5017";
  const lng = searchParams.get("lng") || "-73.5673";
  const radius = searchParams.get("radius") || "10";

  try {
    // ---------- Mock 模式 ----------
    if (USE_MOCK) {
      console.log("[API] Using MOCK stations data");

      // 模拟一点延迟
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

    console.log("[API] Using REAL Cardog stations data");
    const data = await fetchRealStations(lat, lng, radius);

    return NextResponse.json(data);
  } catch (error: any) {
    console.error("Stations API error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to fetch stations" },
      { status: 500 }
    );
  }
}