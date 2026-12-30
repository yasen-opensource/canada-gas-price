"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@/i18n/routing";
import { formatPrice } from "@/lib/utils";
import type { Station } from "@/lib/types";

type PriceMap = {
  regular?: number | null;
  midgrade?: number | null;
  premium?: number | null;
  diesel?: number | null;
  date?: string;
};

type StationWithRef = Station & {
  referencePrices?: PriceMap;
  priceAsOf?: string;
};

function inferArea(address: string, lng: number, lat: number): string {
  const upper = address.toUpperCase();
  if (upper.includes(", ON") || upper.includes("ONTARIO")) return "CA-ON";
  if (upper.includes(", BC") || upper.includes("BRITISH COLUMBIA")) return "CA-BC";
  if (upper.includes(", AB") || upper.includes("ALBERTA")) return "CA-AB";
  if (upper.includes(", QC") || upper.includes("QUEBEC") || upper.includes("QUÉBEC")) {
    return "CA-QC";
  }
  if (lng < -118) return "CA-BC";
  if (lng < -108) return "CA-AB";
  if (lng < -74.6 && lat < 46.5) return "CA-ON";
  return "CA-QC";
}

function getRegionFallback(area: string) {
  if (area === "CA-BC") return { regular: 168.9, premium: 186.9, diesel: 176.9 };
  if (area === "CA-AB") return { regular: 138.9, premium: 156.9, diesel: 152.9 };
  if (area === "CA-ON") return { regular: 156.6, premium: 174.6, diesel: 168.6 };
  return { regular: 153.9, premium: 171.9, diesel: 165.9 };
}

export default function StationPopup({ station }: { station: StationWithRef }) {
  const area = useMemo(
    () => inferArea(station.address || "", station.lng, station.lat),
    [station.address, station.lng, station.lat]
  );

  // Shares the exact React Query cache key with StationDetailPage
  const { data: trendData } = useQuery({
    queryKey: ["prices", area],
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const res = await fetch(`/api/prices?area=${area}&fuel=regular&days=90`);
      if (!res.ok) return { series: [], latest: null };
      return res.json();
    },
  });

  const series = Array.isArray(trendData?.series) ? trendData.series : [];
  const latestSeriesPoint: PriceMap | undefined =
    series.length > 0
      ? [...series].sort((a, b) =>
          String(b?.date ?? "").localeCompare(String(a?.date ?? ""))
        )[0]
      : undefined;

  const fallback = getRegionFallback(area);
  const regularVal =
    station.prices?.regular ??
    latestSeriesPoint?.regular ??
    trendData?.latest?.regular ??
    station.referencePrices?.regular ??
    fallback.regular;

  const premiumVal =
    station.prices?.premium ??
    latestSeriesPoint?.premium ??
    trendData?.latest?.premium ??
    station.referencePrices?.premium ??
    fallback.premium;

  const dieselVal =
    station.prices?.diesel ??
    latestSeriesPoint?.diesel ??
    trendData?.latest?.diesel ??
    station.referencePrices?.diesel ??
    fallback.diesel;

  const displayDate =
    latestSeriesPoint?.date ||
    trendData?.latest?.date ||
    station.referencePrices?.date ||
    station.priceAsOf ||
    "";

  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lng}`;

  return (
    <div className="min-w-[200px] space-y-2 text-sm">
      <div>
        <div className="font-bold text-base">
          {station.brand || station.name || "Station"}
        </div>
        {displayDate && (
          <div className="text-xs text-gray-500">
            区域最近参考价 ({displayDate})
          </div>
        )}
      </div>

      <div className="space-y-0.5 tabular-nums">
        <div>
          Regular: <strong>{formatPrice(regularVal)}</strong>
        </div>
        <div>
          Premium: <strong>{formatPrice(premiumVal)}</strong>
        </div>
        <div>
          Diesel: <strong>{formatPrice(dieselVal)}</strong>
        </div>
      </div>

      <div className="flex gap-2 pt-1">
        <Link
          href={`/station/${encodeURIComponent(station.id)}?lat=${station.lat}&lng=${station.lng}`}
          className="flex-1 text-center bg-blue-600 !text-white px-3 py-1.5 rounded-md text-xs font-medium hover:bg-blue-700"
        >
          Details
        </Link>
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 text-center bg-emerald-600 !text-white px-3 py-1.5 rounded-md text-xs font-medium hover:bg-emerald-700"
        >
          Navigate
        </a>
      </div>
    </div>
  );
}