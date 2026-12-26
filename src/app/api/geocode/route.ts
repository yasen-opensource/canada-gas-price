import { NextRequest, NextResponse } from "next/server";

const USE_MOCK = process.env.USE_MOCK_GAS_API === "true";

export async function GET(req: NextRequest) {
  const q = new URL(req.url).searchParams.get("q");

  if (!q) {
    return NextResponse.json({ error: "q required" }, { status: 400 });
  }

  // ---------- Mock 模式 ----------
  if (USE_MOCK) {
    console.log("[API] Using MOCK geocode for:", q);

    // 简单模拟几个常见地点
    const lower = q.toLowerCase();

    let result = {
      lat: "45.5017",
      lon: "-73.5673",
      display_name: "Montréal, Québec, Canada",
    };

    if (lower.includes("pointe") || lower.includes("claire") || lower.includes("st-jean")) {
      result = {
        lat: "45.4568",
        lon: "-73.8215",
        display_name: "Pointe-Claire, Québec, Canada",
      };
    } else if (lower.includes("toronto")) {
      result = {
        lat: "43.6532",
        lon: "-79.3832",
        display_name: "Toronto, Ontario, Canada",
      };
    } else if (lower.includes("vancouver")) {
      result = {
        lat: "49.2827",
        lon: "-123.1207",
        display_name: "Vancouver, British Columbia, Canada",
      };
    } else if (lower.includes("ottawa")) {
      result = {
        lat: "45.4215",
        lon: "-75.6972",
        display_name: "Ottawa, Ontario, Canada",
      };
    } else if (lower.includes("calgary")) {
      result = {
        lat: "51.0447",
        lon: "-114.0719",
        display_name: "Calgary, Alberta, Canada",
      };
    }

    // 模拟一点延迟
    await new Promise((r) => setTimeout(r, 200));

    return NextResponse.json([result]);
  }

  // ---------- 真实模式 ----------
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(
      q
    )}&countrycodes=ca&limit=5`;

    const res = await fetch(url, {
      headers: {
        "User-Agent": "CanadaGasPriceApp/1.0",
      },
    });

    if (!res.ok) {
      throw new Error(`Nominatim error: ${res.status}`);
    }

    const data = await res.json();
    return NextResponse.json(data);
  } catch (error: any) {
    console.error("Geocode error:", error);
    return NextResponse.json(
      { error: error.message || "Geocoding failed" },
      { status: 500 }
    );
  }
}