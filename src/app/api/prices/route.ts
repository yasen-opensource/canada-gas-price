import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const area = searchParams.get("area") || "CA";
  const fuel = searchParams.get("fuel") || "regular";
  const days = searchParams.get("days") || "90";

  const url = `https://api.cardog.app/v2/fuel/prices?area=${area}&fuel=${fuel}&days=${days}`;

  try {
    const res = await fetch(url, {
      headers: {
        "x-api-key": process.env.CARDOG_API_KEY!,
        "Cardog-Version": "2026-10-26",
      },
      next: { revalidate: 3600 },
    });

    if (!res.ok) {
      return NextResponse.json({ error: "Upstream error" }, { status: res.status });
    }

    const data = await res.json();
    return NextResponse.json(data);
  } catch (e) {
    return NextResponse.json({ error: "Failed to fetch" }, { status: 500 });
  }
}
src/app/api/geocode/route.ts（使用 Nominatim 免费示