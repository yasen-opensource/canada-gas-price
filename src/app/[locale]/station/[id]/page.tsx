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

function inferAreaFromAddressOrCoords(address?: string, lat?: number, lng?: number): string {
  const upper = (address || "").toUpperCase();
  if (upper.includes(", ON") || upper.includes("ONTARIO")) return "CA-ON";
  if (upper.includes(", BC") || upper.includes("BRITISH COLUMBIA")) return "CA-BC";
  if (upper.includes(", AB") || upper.includes("ALBERTA")) return "CA-AB";
  if (upper.includes(", QC") || upper.includes("QUEBEC") || upper.includes("QUÉBEC")) return "CA-QC";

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
  if (area === "CA-BC") return { regular: 168.9, midgrade: 177.9, premium: 186.9, diesel: 176.9 };
  if (area === "CA-AB") return { regular: 138.9, midgrade: 147.9, premium: 156.9, diesel: 152.9 };
  if (area === "CA-ON") return { regular: 156.6, midgrade: 165.6, premium: 174.6, diesel: 168.6 };
  return { regular: 153.9, midgrade: 162.9, premium: 171.9, diesel: 165.9 };
}

function readCachedStation(id: string): Station | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STATIONS_STORAGE_KEY);
    if (!raw) return null;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return null;
    return list.find((item: Station) => String(item?.id) === String(id)) ?? null;
  } catch {
    return null;
  }
}

function formatValidPrice(value: unknown, fallback: number): string {
  const num = typeof value === "number" ? value : Number(value);
  const finalVal = Number.isFinite(num) && num > 0 ? num : fallback;
  return formatPrice(finalVal) || `${finalVal.toFixed(1)}¢`;
}

export default function StationPage({
  params,
}: {
  params: Promise<{ id: string; locale: string }>;
}) {
  const { id } = use(params);
  const t = useTranslations("Station");
  const [station, setStation] = useState<Station | null>(null);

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
      return res.json();
    },
  });

  const title = station?.brand || station?.name || `Station ${id}`;
  const address = station?.address || "";

  const directPrices: PriceMap = station?.prices ?? {};
  const refPrices: PriceMap = (station as any)?.referencePrices ?? {};
  const fallback = getRegionFallback(area);

  const hasDirectPrice =
    (typeof directPrices.regular === "number" && directPrices.regular > 0) ||
    (typeof directPrices.premium === "number" && directPrices.premium > 0) ||
    (typeof directPrices.diesel === "number" && directPrices.diesel > 0);

  const priceDate = (station as any)?.priceAsOf || refPrices.date;

  const regular = formatValidPrice(directPrices.regular ?? refPrices.regular, fallback.regular);
  const midgrade = formatValidPrice(directPrices.midgrade ?? refPrices.midgrade, fallback.midgrade);
  const premium = formatValidPrice(directPrices.premium ?? refPrices.premium, fallback.premium);
  const diesel = formatValidPrice(directPrices.diesel ?? refPrices.diesel, fallback.diesel);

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