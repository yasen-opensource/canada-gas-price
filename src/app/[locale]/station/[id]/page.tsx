"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@/i18n/routing";
import PriceChart from "@/components/PriceChart";
import { formatPrice } from "@/lib/utils";
import type { Station } from "@/lib/types";

const STATIONS_CACHE_KEY = "gas_stations_cache_v1";
const TREND_DAYS = 365;

function inferAreaFromCoords(address: string, lng: number, lat: number): string {
  const upper = (address || "").toUpperCase();

  if (/(,\s*|\b)BC(\b|,)/.test(upper) || upper.includes("BRITISH COLUMBIA")) return "CA-BC";
  if (/(,\s*|\b)AB(\b|,)/.test(upper) || upper.includes("ALBERTA")) return "CA-AB";
  if (/(,\s*|\b)SK(\b|,)/.test(upper) || upper.includes("SASKATCHEWAN")) return "CA-SK";
  if (/(,\s*|\b)MB(\b|,)/.test(upper) || upper.includes("MANITOBA")) return "CA-MB";
  if (/(,\s*|\b)ON(\b|,)/.test(upper) || upper.includes("ONTARIO")) return "CA-ON";
  if (/(,\s*|\b)QC(\b|,)/.test(upper) || upper.includes("QUEBEC") || upper.includes("QUÉBEC")) return "CA-QC";
  if (/(,\s*|\b)NB(\b|,)/.test(upper) || upper.includes("NEW BRUNSWICK")) return "CA-NB";
  if (/(,\s*|\b)NS(\b|,)/.test(upper) || upper.includes("NOVA SCOTIA")) return "CA-NS";
  if (/(,\s*|\b)PE(\b|,)/.test(upper) || upper.includes("PRINCE EDWARD ISLAND")) return "CA-PE";
  if (/(,\s*|\b)NL(\b|,)/.test(upper) || upper.includes("NEWFOUNDLAND")) return "CA-NL";
  if (/(,\s*|\b)YT(\b|,)/.test(upper) || upper.includes("YUKON")) return "CA-YT";
  if (/(,\s*|\b)NT(\b|,)/.test(upper) || upper.includes("NORTHWEST TERRITORIES")) return "CA-NT";
  if (/(,\s*|\b)NU(\b|,)/.test(upper) || upper.includes("NUNAVUT")) return "CA-NU";

  if (lat >= 60) {
    if (lng < -123.8) return "CA-YT";
    if (lng < -102.0) return "CA-NT";
    return "CA-NU";
  }
  if (lng < -120.0) return "CA-BC";
  if (lng < -110.0) return "CA-AB";
  if (lng < -101.5) return "CA-SK";
  if (lng < -95.15) return "CA-MB";
  if (lng < -74.6 && lat < 56.9) return "CA-ON";
  if (lng >= -60.0 || (lat >= 51.5 && lng >= -67.8)) return "CA-NL";
  if (lat >= 45.9 && lat <= 47.1 && lng >= -64.5 && lng <= -61.9) return "CA-PE";
  if (lat < 46.0 && lng >= -66.4 && lng < -59.7) return "CA-NS";
  if (lat >= 44.5 && lat <= 48.1 && lng >= -69.1 && lng <= -63.7) return "CA-NB";

  return "CA-QC";
}

function areaToLocationLabel(area: string): string {
  switch (area) {
    case "CA-MB":
      return "Winnipeg, MB";
    case "CA-ON":
      return "Ontario, ON";
    case "CA-BC":
      return "British Columbia, BC";
    case "CA-AB":
      return "Alberta, AB";
    case "CA-SK":
      return "Saskatchewan, SK";
    case "CA-QC":
    default:
      return "Montréal, QC";
  }
}

export default function StationDetailPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const stationId = decodeURIComponent(String(params?.id ?? ""));

  const [cachedStation, setCachedStation] = useState<Station | null>(null);

  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(STATIONS_CACHE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const list: Station[] = Array.isArray(parsed) ? parsed : parsed?.stations ?? [];
      const found = list.find((s) => String(s.id) === stationId);
      if (found) setCachedStation(found);
    } catch {
      // ignore storage errors
    }
  }, [stationId]);

  const queryLat = Number(searchParams.get("lat"));
  const queryLng = Number(searchParams.get("lng"));

  const lat = Number.isFinite(queryLat) ? queryLat : (cachedStation?.lat ?? 45.5017);
  const lng = Number.isFinite(queryLng) ? queryLng : (cachedStation?.lng ?? -73.5673);

  const coordsChangedFromCache =
    cachedStation != null &&
    (Math.abs(cachedStation.lat - lat) > 1e-4 || Math.abs(cachedStation.lng - lng) > 1e-4);

  const effectiveAddress = coordsChangedFromCache ? "" : (cachedStation?.address ?? "");
  const area = useMemo(
    () => inferAreaFromCoords(effectiveAddress, lng, lat),
    [effectiveAddress, lng, lat]
  );

  const stationName = cachedStation?.brand || cachedStation?.name || "Petro-Canada";
  const locationLabel =
    !coordsChangedFromCache && cachedStation?.address
      ? cachedStation.address
      : areaToLocationLabel(area);

  const { data: priceData } = useQuery({
    queryKey: ["station-prices", area, stationId, TREND_DAYS],
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const res = await fetch(`/api/prices?area=${area}&days=${TREND_DAYS}`);
      if (!res.ok) return { series: [], latest: null };
      return res.json();
    },
  });

  const latest = priceData?.latest ?? {};
  const series = Array.isArray(priceData?.series) ? priceData.series : [];

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <Link href="/" className="text-sm text-blue-600 hover:underline">
        ← Back to map
      </Link>

      <section className="rounded-2xl border border-slate-300 bg-white p-6 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-950">{stationName}</h1>
            <p className="text-sm text-slate-600">{locationLabel}</p>
          </div>
          {latest?.date && (
            <span className="text-xs text-slate-500">
              区域最近参考价 ({latest.date})
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-300 p-3 text-sm">
            Regular: <strong>{formatPrice(cachedStation?.prices?.regular ?? latest?.regular)}</strong>
          </div>
          <div className="rounded-lg border border-slate-300 p-3 text-sm">
            Midgrade: <strong>{formatPrice(cachedStation?.prices?.midgrade ?? latest?.midgrade)}</strong>
          </div>
          <div className="rounded-lg border border-slate-300 p-3 text-sm">
            Premium: <strong>{formatPrice(cachedStation?.prices?.premium ?? latest?.premium)}</strong>
          </div>
          <div className="rounded-lg border border-slate-300 p-3 text-sm">
            Diesel: <strong>{formatPrice(cachedStation?.prices?.diesel ?? latest?.diesel)}</strong>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-300 bg-white p-6 space-y-3">
        <h2 className="text-lg font-semibold text-slate-900">
          Price Trends ({area}) — Last 12 Months
        </h2>
        <PriceChart data={series} />
      </section>
    </main>
  );
}