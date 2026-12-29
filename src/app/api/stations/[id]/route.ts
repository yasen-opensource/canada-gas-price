import { NextResponse } from "next/server";
import { gunzipSync } from "node:zlib";

const QUEBEC_GEOJSON_URL = "https://regieessencequebec.ca/stations.geojson.gz";

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const url = new URL(req.url);
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json({ match: null }, { status: 200 });
  }

  try {
    const res = await fetch(QUEBEC_GEOJSON_URL, {
      next: { revalidate: 300 },
      headers: { "User-Agent": "canada-gas-price/1.0" },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      return NextResponse.json({ match: null, error: res.status }, { status: 200 });
    }

    const buf = Buffer.from(await res.arrayBuffer());
    const jsonText =
      buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf).toString("utf8") : buf.toString("utf8");
    const geojson = JSON.parse(jsonText);
    const features = Array.isArray(geojson?.features) ? geojson.features : [];

    // Match nearest station within 250m (handles OSM node IDs vs Régie station IDs)
    let best: { dist: number; feature: any } | null = null;
    for (const f of features) {
      const coords = f?.geometry?.coordinates;
      if (!Array.isArray(coords) || coords.length < 2) continue;
      const fLng = Number(coords[0]);
      const fLat = Number(coords[1]);
      const dist = haversineKm(lat, lng, fLat, fLng);
      if (dist <= 0.25 && (!best || dist < best.dist)) {
        best = { dist, feature: f };
      }
    }

    if (!best) {
      return NextResponse.json({ id, match: null }, { status: 200 });
    }

    const props = best.feature.properties ?? {};
    return NextResponse.json({
      id,
      distanceKm: Number(best.dist.toFixed(3)),
      source: "regieessencequebec",
      props,
    });
  } catch (err) {
    return NextResponse.json(
      { id, match: null, error: String(err) },
      { status: 200 }
    );
  }
}