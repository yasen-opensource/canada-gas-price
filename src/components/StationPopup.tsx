"use client";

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

function inferAreaFromStation(station: StationWithRef): string {
  const upper = (station.address || "").toUpperCase();
  if (upper.includes(", ON") || upper.includes("ONTARIO")) return "CA-ON";
  if (upper.includes(", BC") || upper.includes("BRITISH COLUMBIA")) return "CA-BC";
  if (upper.includes(", AB") || upper.includes("ALBERTA")) return "CA-AB";
  if (upper.includes(", QC") || upper.includes("QUEBEC") || upper.includes("QUÉBEC")) {
    return "CA-QC";
  }

  if (station.lng < -118) return "CA-BC";
  if (station.lng < -108) return "CA-AB";
  if (station.lng < -74.6 && station.lat < 46.5) return "CA-ON";
  return "CA-QC";
}

function getRegionFallback(area: string): {
  regular: number;
  midgrade: number;
  premium: number;
  diesel: number;
} {
  if (area === "CA-BC") {
    return { regular: 168.9, midgrade: 177.9, premium: 186.9, diesel: 176.9 };
  }
  if (area === "CA-AB") {
    return { regular: 138.9, midgrade: 147.9, premium: 156.9, diesel: 152.9 };
  }
  if (area === "CA-ON") {
    return { regular: 156.6, midgrade: 165.6, premium: 174.6, diesel: 168.6 };
  }
  return { regular: 169.1, midgrade: 178.1, premium: 187.1, diesel: 181.1 };
}

function isValidPrice(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function formatPriceCell(value: unknown, fallback: number): string {
  const finalVal = isValidPrice(value) ? value : fallback;
  return formatPrice(finalVal) || `${finalVal.toFixed(1)}¢`;
}

function pickNewerReference(
  refPrices?: PriceMap,
  latestTrend?: PriceMap
): PriceMap | undefined {
  if (refPrices && !latestTrend) return refPrices;
  if (!refPrices && latestTrend) return latestTrend;
  if (!refPrices && !latestTrend) return undefined;

  const refDate = refPrices?.date || "";
  const trendDate = latestTrend?.date || "";
  if (trendDate && (!refDate || trendDate > refDate)) {
    return latestTrend;
  }
  return refPrices;
}

export default function StationPopup({ station }: { station: StationWithRef }) {
  const area = inferAreaFromStation(station);

  const { data: trendData } = useQuery({
    queryKey: ["prices", area],
    queryFn: async () => {
      const res = await fetch(`/api/prices?area=${area}&fuel=regular&days=90`);
      if (!res.ok) return { latest: null };
      return res.json();
    },
    staleTime: 10 * 60 * 1000,
  });

  const direct = station.prices ?? {};
  const bestRef = pickNewerReference(
    station.referencePrices,
    trendData?.latest ?? undefined
  );
  const fallback = getRegionFallback(area);

  const hasDirectPrice =
    isValidPrice(direct.regular) ||
    isValidPrice(direct.midgrade) ||
    isValidPrice(direct.premium) ||
    isValidPrice(direct.diesel);

  const priceDate = bestRef?.date || station.priceAsOf;

  const regular = formatPriceCell(
    direct.regular ?? bestRef?.regular,
    fallback.regular
  );
  const premium = formatPriceCell(
    direct.premium ?? bestRef?.premium,
    fallback.premium
  );
  const diesel = formatPriceCell(
    direct.diesel ?? bestRef?.diesel,
    fallback.diesel
  );

  const title = station.brand || station.name || "Fuel Station";
  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${station.lat},${station.lng}`;

  return (
    <div className="min-w-[220px] space-y-2 text-sm">
      <div>
        <div className="font-bold text-base leading-tight">{title}</div>
        {!hasDirectPrice && (
          <div className="text-xs text-slate-500 mt-0.5">
            区域最近参考价{priceDate ? ` (${priceDate})` : ""}
          </div>
        )}
      </div>

      <div className="space-y-1 tabular-nums">
        <div>
          Regular: <strong>{regular}</strong>
        </div>
        <div>
          Premium: <strong>{premium}</strong>
        </div>
        <div>
          Diesel: <strong>{diesel}</strong>
        </div>
      </div>

      <div className="flex items-center gap-2 pt-1">
        <Link
          href={`/station/${encodeURIComponent(String(station.id))}`}
          className="flex-1 text-center bg-blue-600 !text-white no-underline px-3 py-1.5 rounded font-medium hover:bg-blue-700"
        >
          Details
        </Link>
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex-1 text-center bg-emerald-600 !text-white no-underline px-3 py-1.5 rounded font-medium hover:bg-emerald-700"
        >
          Navigate
        </a>
      </div>
    </div>
  );
}