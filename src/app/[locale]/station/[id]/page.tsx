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

function inferAreaFromAddress(address?: string): string {
  if (!address) return "CA-QC";
  const upper = address.toUpperCase();
  if (upper.includes(", ON") || upper.includes("ONTARIO")) return "CA-ON";
  if (upper.includes(", BC") || upper.includes("BRITISH COLUMBIA")) return "CA-BC";
  if (upper.includes(", AB") || upper.includes("ALBERTA")) return "CA-AB";
  return "CA-QC";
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

function renderPrice(val?: number) {
  if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) {
    return "—";
  }
  return formatPrice(val) || `${val.toFixed(1)}¢`;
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

  const area = inferAreaFromAddress(station?.address);

  const { data: trendData } = useQuery({
    queryKey: ["prices", area],
    queryFn: async () => {
      const res = await fetch(`/api/prices?area=${area}&fuel=regular&days=90`);
      return res.json();
    },
  });

  const title = station?.brand || station?.name || `Station ${id}`;
  const address = station?.address || "示例加油站地址";
  const lat = station?.lat ?? 45.5;
  const lng = station?.lng ?? -73.6;
  const prices = station?.prices ?? {};

  return (
    <div className="space-y-6">
      <Link href="/" className="text-blue-600 hover:underline">
        ← {t("back")}
      </Link>

      <div className="bg-white rounded-xl p-6 shadow">
        <h1 className="text-2xl font-bold mb-2">{title}</h1>
        <p className="text-gray-600 mb-4">{address}</p>

        <h2 className="font-semibold mb-2">{t("currentPrices")}</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6 tabular-nums">
          <div className="bg-gray-50 p-3 rounded">
            Regular: <strong>{renderPrice(prices.regular)}</strong>
          </div>
          <div className="bg-gray-50 p-3 rounded">
            Midgrade: <strong>{renderPrice(prices.midgrade)}</strong>
          </div>
          <div className="bg-gray-50 p-3 rounded">
            Premium: <strong>{renderPrice(prices.premium)}</strong>
          </div>
          <div className="bg-gray-50 p-3 rounded">
            Diesel: <strong>{renderPrice(prices.diesel)}</strong>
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