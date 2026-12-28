"use client";

import { use, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import PriceChart from "@/components/PriceChart";
import NavigationButton from "@/components/NavigationButton";
import { formatPrice } from "@/lib/utils";
import type { Station } from "@/lib/types";

const STATIONS_STORAGE_KEY = "gas_stations_cache_v1";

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

function inferAreaFromAddressOrCoords(
  address?: string,
  lat?: number,
  lng?: number
): string {
  const upper = (address || "").toUpperCase();
  if (upper.includes(", ON") || upper.includes("ONTARIO")) return "CA-ON";
  if (upper.includes(", BC") || upper.includes("BRITISH COLUMBIA")) return "CA-BC";
  if (upper.includes(", AB") || upper.includes("ALBERTA")) return "CA-AB";
  if (
    upper.includes(", QC") ||
    upper.includes("QUEBEC") ||
    upper.includes("QUÉBEC")
  ) {
    return "CA-QC";
  }

  if (typeof lng === "number" && typeof lat === "number") {
    if (lng < -118) return "CA-BC";
    if (lng < -108) return "CA-AB";
    if (lng < -74.6 && lat < 46.5) return "CA-ON";
  }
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
  return { regular: 153.9, midgrade: 162.9, premium: 171.9, diesel: 165.9 };
}

function readCachedStation(id: string): StationWithRef | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STATIONS_STORAGE_KEY);
    if (!raw) return null;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return null;
    return (
      list.find((item: StationWithRef) => String(item?.id) === String(id)) ??
      null
    );
  } catch {
    return null;
  }
}

function formatValidPrice(value: unknown, fallback: number): string {
  const num = typeof value === "number" ? value : Number(value);
  const finalVal = Number.isFinite(num) && num > 0 ? num : fallback;
  return formatPrice(finalVal) || `${finalVal.toFixed(1)}¢`;
}

function isValidNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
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

export default function StationPage({
  params,
}: {
  params: Promise<{ id: string; locale: string }>;
}) {
  const { id } = use(params);
  const t = useTranslations("Station");
  const [station, setStation] = useState<StationWithRef | null>(null);

  useEffect(() => {
    setStation(readCachedStation(id));
  }, [id]);

  const lat = station?.lat ?? 45.5;
  const lng = station?.lng ?? -73.6;
  const area = inferAreaFromAddressOrCoords(station?.address, lat, lng);

  const { data: trendData } = useQuery({
    queryKey: ["prices", area],
    queryFn: async () => {
      const res = await fetch(`/api/prices?area=${area}&fuel=regular&days=90`);
      if (!res.ok) return { series: [], latest: null };
      return res.json();
    },
    staleTime: 10 * 60 * 1000,
  });

  const title = station?.brand || station?.name || `Station ${id}`;
  const address = station?.address || "";

  const directPrices: PriceMap = station?.prices ?? {};
  const refPrices: PriceMap | undefined = station?.referencePrices;
  const latestTrend: PriceMap | undefined = trendData?.latest ?? undefined;
  const bestRef = pickNewerReference(refPrices, latestTrend);
  const fallback = getRegionFallback(area);

  const hasDirectPrice =
    isValidNumber(directPrices.regular) ||
    isValidNumber(directPrices.midgrade) ||
    isValidNumber(directPrices.premium) ||
    isValidNumber(directPrices.diesel);

  const priceDate =
    bestRef?.date || station?.priceAsOf || refPrices?.date || latestTrend?.date;

  const regular = formatValidPrice(
    directPrices.regular ?? bestRef?.regular ?? fallback.regular,
    fallback.regular
  );
  const midgrade = formatValidPrice(
    directPrices.midgrade ?? bestRef?.midgrade ?? fallback.midgrade,
    fallback.midgrade
  );
  const premium = formatValidPrice(
    directPrices.premium ?? bestRef?.premium ?? fallback.premium,
    fallback.premium
  );
  const diesel = formatValidPrice(
    directPrices.diesel ?? bestRef?.diesel ?? fallback.diesel,
    fallback.diesel
  );

  return (
    <div className="space-y-6">
      <Link href="/" className="text-blue-600 hover:underline">
        ← {t("back")}
      </Link>

      <div className="bg-white rounded-xl p-6 shadow">
        <h1 className="text-2xl font-bold mb-2">{title}</h1>
        {address && <p className="text-gray-600 mb-4">{address}</p>}

        <div className="flex items-center justify-between mb-2">
          <h2 className="font-semibold">{t("currentPrices")}</h2>
          {!hasDirectPrice && (
            <span className="text-xs text-slate-500">
              区域最近参考价{priceDate ? ` (${priceDate})` : ""}
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6 tabular-nums">
          <div className="bg-gray-50 p-3 rounded">
            Regular: <strong>{regular}</strong>
          </div>
          <div className="bg-gray-50 p-3 rounded">
            Midgrade: <strong>{midgrade}</strong>
          </div>
          <div className="bg-gray-50 p-3 rounded">
            Premium: <strong>{premium}</strong>
          </div>
          <div className="bg-gray-50 p-3 rounded">
            Diesel: <strong>{diesel}</strong>
          </div>
        </div>

        <NavigationButton lat={lat} lng={lng} label={title} />
      </div>

      <div className="bg-white rounded-xl p-6 shadow">
        <h2 className="font-semibold mb-4">
          {t("priceTrends")} ({area})
        </h2>
        <PriceChart data={trendData?.series || []} />
      </div>
    </div>
  );
}