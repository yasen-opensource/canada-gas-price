"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@/i18n/routing";
import { formatPrice } from "@/lib/utils";
import {
  buildDirectionsTarget,
  detectMapPlatform,
  isValidMapProvider,
  type MapProvider,
} from "@/lib/map-provider";
import type { Station } from "@/lib/types";

const PROVIDER_STORAGE_KEY = "preferred_map_provider_v1";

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
  const [provider, setProvider] = useState<MapProvider>("google");
  const [launchHint, setLaunchHint] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PROVIDER_STORAGE_KEY);
      if (isValidMapProvider(saved)) {
        setProvider(saved);
        return;
      }
    } catch {
      // ignore storage errors
    }

    setProvider(detectMapPlatform().recommendedProvider);
  }, []);

  const area = useMemo(
    () => inferArea(station.address || "", station.lng, station.lat),
    [station.address, station.lng, station.lat]
  );

  // Shares the exact React Query cache key with price trend views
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

  const stationLabel = station.brand || station.name || "Station";
  const target = buildDirectionsTarget(
    provider,
    station.lat,
    station.lng,
    stationLabel
  );

  const handleProviderChange = (next: MapProvider) => {
    setProvider(next);
    setLaunchHint(null);
    try {
      window.localStorage.setItem(PROVIDER_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const handleNavigateClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    setLaunchHint(null);
    if (!target.isCustomScheme) return;

    e.preventDefault();
    let appOpened = false;

    const onVisibilityChange = () => {
      if (document.hidden) appOpened = true;
    };

    document.addEventListener("visibilitychange", onVisibilityChange, {
      once: true,
    });

    // Trigger the selected app's own scheme
    window.location.href = target.primaryUrl;

    window.setTimeout(() => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (!appOpened) {
        if (target.fallbackUrl) {
          window.open(target.fallbackUrl, "_blank", "noopener,noreferrer");
        }
        setLaunchHint(
          `Could not confirm ${target.label} opened. Switch provider if needed.`
        );
      }
    }, 1500);
  };

  return (
    <div className="min-w-[230px] space-y-2 text-sm">
      <div>
        <div className="font-bold text-base">{stationLabel}</div>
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

      <div className="flex items-center gap-1.5 pt-1">
        <Link
          href={`/station/${encodeURIComponent(station.id)}?lat=${station.lat}&lng=${station.lng}`}
          className="text-center bg-blue-600 !text-white px-2.5 py-1.5 rounded-md text-xs font-medium hover:bg-blue-700 shrink-0"
        >
          Details
        </Link>
        <a
          href={target.primaryUrl}
          target={target.isCustomScheme ? undefined : "_blank"}
          rel={target.isCustomScheme ? undefined : "noopener noreferrer"}
          onClick={handleNavigateClick}
          className="flex-1 text-center bg-emerald-600 !text-white px-2.5 py-1.5 rounded-md text-xs font-medium hover:bg-emerald-700 whitespace-nowrap"
        >
          Navigate
        </a>
        <select
          aria-label="Map provider"
          value={provider}
          onChange={(e) => handleProviderChange(e.target.value as MapProvider)}
          className="rounded-md border border-slate-300 bg-white px-1.5 py-1.5 text-[11px] text-slate-700"
        >
          <option value="google">Google</option>
          <option value="apple">Apple</option>
          <option value="waze">Waze</option>
          <option value="petal">花瓣地图</option>
          <option value="amap">高德地图</option>
          <option value="baidu">百度地图</option>
          <option value="tencent">腾讯地图</option>
          <option value="osm">OSM</option>
        </select>
      </div>

      {launchHint && (
        <div className="text-[11px] text-amber-700">{launchHint}</div>
      )}
    </div>
  );
}