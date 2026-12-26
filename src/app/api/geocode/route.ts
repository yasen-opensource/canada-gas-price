import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const q = new URL(req.url).searchParams.get("q");
  if (!q) return NextResponse.json({ error: "q required" }, { status: 400 });

  const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&countrycodes=ca&limit=5`;

  const res = await fetch(url, {
    headers: { "User-Agent": "CanadaGasPriceApp/1.0" },
  });

  const data = await res.json();
  return NextResponse.json(data);
}
