"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatPrice } from "@/lib/utils";
import {
  buildDirectionsTarget,
  detectMapPlatform,
  isValidMapProvider,
  type MapProvider,
} from "@/lib/map-provider";
import type { Station } from "@/lib/types";

const PROVIDER_STORAGE_KEY = "preferred_map_provider_v1";
const POPUP_TREND_DAYS = 365;
const SUPPORTED_PREFIXES = new Set([
  "en",
  "zh",
  "fr",
  "es",
  "pt",
  "ru",
  "ar",
  "hi",
]);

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

type StationPopupProps = {
  station: StationWithRef;
  originLat?: number | null;
  originLng?: number | null;
};

function getCurrentLocalePrefix(): string {
  if (typeof window === "undefined") return "/en";
  const firstSegment = window.location.pathname.split("/")[1];
  if (firstSegment && SUPPORTED_PREFIXES.has(firstSegment)) {
    return `/${firstSegment}`;
  }
  return "/en";
}

function buildOsmDirectionsUrl(
  destLat: number,
  destLng: number,
  originLat?: number | null,
  originLng?: number | null
): string {
  const hasOrigin =
    typeof originLat === "number" &&
    typeof originLng === "number" &&
    Number.isFinite(originLat) &&
    Number.isFinite(originLng);

  if (hasOrigin) {
    return `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${originLat},${originLng};${destLat},${destLng}`;
  }
  return `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=;${destLat},${destLng}#map=15/${destLat}/${destLng}`;
}

function openExternalUrl(url: string): boolean {
  if (typeof window === "undefined") return false;
  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (opened) return true;
  window.location.assign(url);
  return true;
}

function inferArea(address: string, lng: number, lat: number): string {
  const upper = (address || "").toUpperCase();

  if (/(,\s*|\b)BC(\b|,)/.test(upper) || upper.includes("BRITISH COLUMBIA")) return "CA-BC";
  if (/(,\s*|\b)AB(\b|,)/.test(upper) || upper.includes("ALBERTA")) return "CA-AB";
  if (/(,\s*|\b)SK(\b|,)/.test(upper) || upper.includes("SASKATCHEWAN")) return "CA-SK";
  if (/(,\s*|\b)MB(\b|,)/.test(upper) || upper.includes("MANITOBA")) return "CA-MB";
  if (/(,\s*|\b)ON(\b|,)/.test(upper) || upper.includes("ONTARIO")) return "CA-ON";
  if (
    /(,\s*|\b)QC(\b|,)/.test(upper) ||
    upper.includes("QUEBEC") ||
    upper.includes("QUÉBEC")
  ) {
    return "CA-QC";
  }
  if (/(,\s*|\b)NB(\b|,)/.test(upper) || upper.includes("NEW BRUNSWICK")) return "CA-NB";
  if (/(,\s*|\b)NS(\b|,)/.test(upper) || upper.includes("NOVA SCOTIA")) return "CA-NS";
  if (
    /(,\s*|\b)PE(\b|,)/.test(upper) ||
    /(,\s*|\b)PEI(\b|,)/.test(upper) ||
    upper.includes("PRINCE EDWARD ISLAND")
  ) {
    return "CA-PE";
  }
  if (
    /(,\s*|\b)NL(\b|,)/.test(upper) ||
    upper.includes("NEWFOUNDLAND") ||
    upper.includes("LABRADOR")
  ) {
    return "CA-NL";
  }
  if (/(,\s*|\b)YT(\b|,)/.test(upper) || upper.includes("YUKON")) return "CA-YT";
  if (
    /(,\s*|\b)NT(\b|,)/.test(upper) ||
    upper.includes("NORTHWEST TERRITORIES")
  ) {
    return "CA-NT";
  }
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

function getRegionFallback(area: string) {
  switch (area) {
    case "CA-BC":
      return { regular: 168.9, premium: 186.9, diesel: 176.9 };
    case "CA-AB":
      return { regular: 138.9, premium: 156.9, diesel: 152.9 };
    case "CA-SK":
      return { regular: 142.9, premium: 160.9, diesel: 156.9 };
    case "CA-MB":
      return { regular: 145.9, premium: 163.9, diesel: 159.9 };
    case "CA-ON":
      return { regular: 156.6, premium: 174.6, diesel: 168.6 };
    case "CA-NB":
      return { regular: 158.9, premium: 176.9, diesel: 172.9 };
    case "CA-NS":
      return { regular: 157.9, premium: 175.9, diesel: 171.9 };
    case "CA-PE":
      return { regular: 159.9, premium: 177.9, diesel: 173.9 };
    case "CA-NL":
      return { regular: 163.9, premium: 181.9, diesel: 177.9 };
    case "CA-YT":
      return { regular: 179.9, premium: 197.9, diesel: 189.9 };
    case "CA-NT":
      return { regular: 176.9, premium: 194.9, diesel: 186.9 };
    case "CA-NU":
      return { regular: 184.9, premium: 202.9, diesel: 194.9 };
    case "CA-QC":
    default:
      return { regular: 153.9, premium: 171.9, diesel: 165.9 };
  }
}

export default function StationPopup({
  station,
  originLat,
  originLng,
}: StationPopupProps) {
  const [provider, setProvider] = useState<MapProvider>("google");
  const [launchHint, setLaunchHint] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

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

  const { data: trendData } = useQuery({
    queryKey: ["prices", area, POPUP_TREND_DAYS],
    staleTime: 10 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      try {
        const res = await fetch(
          `/api/prices?area=${area}&fuel=regular&days=${POPUP_TREND_DAYS}`
        );
        if (!res.ok) return { series: [], latest: null };
        return await res.json();
      } catch {
        return { series: [], latest: null };
      }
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

  const osmDirectionsUrl = useMemo(
    () =>
      buildOsmDirectionsUrl(station.lat, station.lng, originLat, originLng),
    [station.lat, station.lng, originLat, originLng]
  );

  const navigateHref = provider === "osm" ? osmDirectionsUrl : target.primaryUrl;

  const detailsHref = `${getCurrentLocalePrefix()}/station/${encodeURIComponent(
    String(station.id)
  )}?lat=${station.lat}&lng=${station.lng}`;

  const handleProviderChange = (next: MapProvider) => {
    setProvider(next);
    setLaunchHint(null);
    setCopied(false);
    try {
      window.localStorage.setItem(PROVIDER_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  };

  const handleNavigateClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    setLaunchHint(null);

    if (provider === "osm") {
      e.preventDefault();

      const hasOrigin =
        typeof originLat === "number" &&
        typeof originLng === "number" &&
        Number.isFinite(originLat) &&
        Number.isFinite(originLng);

      if (hasOrigin) {
        openExternalUrl(osmDirectionsUrl);
        return;
      }

      if (typeof navigator !== "undefined" && navigator.geolocation) {
        const fallbackWin = window.open("", "_blank", "noopener,noreferrer");
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const url = buildOsmDirectionsUrl(
              station.lat,
              station.lng,
              pos.coords.latitude,
              pos.coords.longitude
            );
            if (fallbackWin) {
              fallbackWin.location.href = url;
            } else {
              window.location.assign(url);
            }
          },
          () => {
            if (fallbackWin) {
              fallbackWin.location.href = osmDirectionsUrl;
            } else {
              window.location.assign(osmDirectionsUrl);
            }
          },
          { enableHighAccuracy: false, timeout: 2500 }
        );
        return;
      }

      openExternalUrl(osmDirectionsUrl);
      return;
    }

    if (!target.isCustomScheme) return;

    e.preventDefault();
    let appOpened = false;

    const onVisibilityChange = () => {
      if (document.hidden) appOpened = true;
    };

    document.addEventListener("visibilitychange", onVisibilityChange, {
      once: true,
    });

    window.location.href = target.primaryUrl;

    window.setTimeout(() => {
      if (!appOpened && target.intentUrl && /android/i.test(navigator.userAgent)) {
        window.location.href = target.intentUrl;
      }
    }, 650);

    window.setTimeout(() => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (!appOpened) {
        setLaunchHint(
          `未能确认打开 ${target.label}（浏览器可能拦截了外部 App 唤起）。`
        );
      }
    }, 1700);
  };

  const handleCopyCoords = async () => {
    const text = `${stationLabel} (${station.lat}, ${station.lng})`;
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="min-w-[230px] space-y-2 text-sm text-slate-900">
      <div>
        <div className="font-bold text-base text-slate-950">{stationLabel}</div>
        {displayDate && (
          <div className="text-xs text-slate-500">
            区域最近参考价 ({displayDate})
          </div>
        )}
      </div>

      <div className="space-y-0.5 tabular-nums text-slate-800">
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
        <a
          href={detailsHref}
          className="text-center bg-blue-600 !text-white px-2.5 py-1.5 rounded-md text-xs font-medium hover:bg-blue-700 shrink-0"
        >
          Details
        </a>
        <a
          href={navigateHref}
          target={provider === "osm" || !target.isCustomScheme ? "_blank" : undefined}
          rel={provider === "osm" || !target.isCustomScheme ? "noopener noreferrer" : undefined}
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
        <div className="space-y-1 text-[11px] text-amber-700">
          <div>{launchHint}</div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyCoords}
              className="underline cursor-pointer"
            >
              {copied ? "已复制坐标" : "复制坐标"}
            </button>
            {target.webFallbackUrl && (
              <a
                href={target.webFallbackUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
              >
                官网/网页说明
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}