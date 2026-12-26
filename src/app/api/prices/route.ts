import { NextRequest, NextResponse } from "next/server";

const USE_MOCK = process.env.USE_MOCK_GAS_API === "true";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const area = searchParams.get("area") || "CA-QC";
  const fuel = searchParams.get("fuel") || "regular";
  const days = parseInt(searchParams.get("days") || "90");

  try {
    // ---------- Mock 模式 ----------
    if (USE_MOCK) {
      console.log("[API] Using MOCK price trend data");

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

      await new Promise((r) => setTimeout(r, 200));

      return NextResponse.json({
        area,
        fuel,
        series,
        latest: series[series.length - 1],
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

    const url = `https://api.cardog.app/v2/fuel/prices?area=${area}&fuel=${fuel}&days=${days}`;

    const res = await fetch(url, {
      headers: {
        "x-api-key": process.env.CARDOG_API_KEY!,
        "Cardog-Version": "2026-10-26",
      },
      next: { revalidate: 3600 },
    });

    if (!res.ok) {
      throw new Error(`Cardog prices error: ${res.status}`);
    }

    const data = await res.json();
    return NextResponse.json(data);
  } catch (error: any) {
    console.error("Prices API error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to fetch prices" },
      { status: 500 }
    );
  }
}