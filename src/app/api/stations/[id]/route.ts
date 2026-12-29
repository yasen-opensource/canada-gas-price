import { NextResponse } from "next/server";
import { findNearestQuebecStation } from "@/lib/gas-open-data";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const url = new URL(req.url);
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ id, match: null }, { status: 200 });
  }

  try {
    const match = await findNearestQuebecStation(lat, lng, 0.5);
    return NextResponse.json(
      {
        id,
        source: match ? "regieessencequebec" : null,
        match,
      },
      { status: 200 }
    );
  } catch (err) {
    console.warn("[api/station/[id]] lookup failed:", err);
    return NextResponse.json(
      { id, match: null, error: String(err) },
      { status: 200 }
    );
  }
}