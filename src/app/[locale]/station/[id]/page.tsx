"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import { Link } from "@/i18n/routing";
import { formatPrice } from "@/lib/utils";
import type { Station } from "@/lib/types";

const STATIONS_STORAGE_KEY = "gas_stations_cache_v1";
const MAP_VIEW_STORAGE_KEY = "gas_map_view_v1";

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

type LiveStationResponse = {
  id: string;
  source: string | null;
  match: {
    name?: string;
    brand?: string;
    status?: string;
    address?: string;
    postalCode?: string;
    region?: string;
    lat: number;
    lng: number;
    distanceKm: number;
    prices: PriceMap;
    updatedAt?: string;
  } | null;
};

function isValidPrice(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function getRegionFallback(area: string) {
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

function inferArea(address: string, lng: number, lat: number): string {
  const upper = address.toUpperCase();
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
  if (lng < -118) return "CA-BC";
  if (lng < -108) return "CA-AB";
  if (lng < -74.6 && lat < 46.5) return "CA-ON";
  return "CA-QC";
}

function readStationFromSession(stationId: string): StationWithRef | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STATIONS_STORAGE_KEY);
    if (!raw) return null;
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return null;
    return list.find((s) => String(s?.id) === stationId) ?? null;
  } catch {
    return null;
  }
}

function readSavedCenter(): [number, number] {
  if (typeof window === "undefined") return [45.5017, -73.5673];
  try {
    const raw = window.sessionStorage.getItem(MAP_VIEW_STORAGE_KEY);
    if (!raw) return [45.5017, -73.5673];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.center) && parsed.center.length === 2) {
      return [Number(parsed.center[0]), Number(parsed.center[1])];
    }
  } catch {
    // ignore
  }
  return [45.5017, -73.5673];
}

export default function StationDetailPage() {
  const params = useParams<{ id: string }>();
  const stationId = decodeURIComponent(String(params?.id ?? ""));

  const [cachedStation, setCachedStation] = useState<StationWithRef | null>(
    null
  );
  const [fallbackCoords, setFallbackCoords] = useState<[number, number]>([
    45.5017, -73.5673,
  ]);

  useEffect(() => {
    setCachedStation(readStationFromSession(stationId));
    setFallbackCoords(readSavedCenter());
  }, [stationId]);

  const lat = cachedStation?.lat ?? fallbackCoords[0];
  const lng = cachedStation?.lng ?? fallbackCoords[1];

  const { data: liveData } = useQuery<LiveStationResponse>({
    queryKey: ["station-live", stationId, lat.toFixed(4), lng.toFixed(4)],
    enabled: Boolean(stationId),
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const res = await fetch(
        `/api/station/${encodeURIComponent(stationId)}?lat=${lat}&lng=${lng}`
      );
      if (!res.ok) return { id: stationId, source: null, match: null };
      return res.json();
    },
  });

  const liveMatch = liveData?.match ?? null;

  const address = liveMatch?.address || cachedStation?.address || "Montréal, QC";
  const area = useMemo(
    () => inferArea(address, liveMatch?.lng ?? lng, liveMatch?.lat ?? lat),
    [address, liveMatch?.lng, liveMatch?.lat, lng, lat]
  );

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

  // 取曲线图中日期最新的一个数据点（例如 2026-12-29）
  const latestSeriesPoint: PriceMap | undefined =
    series.length > 0
      ? [...series].sort((a, b) =>
          String(b?.date ?? "").localeCompare(String(a?.date ?? ""))
        )[0]
      : undefined;

  const hasLiveRegular = isValidPrice(liveMatch?.prices?.regular);
  const hasLiveAny =
    hasLiveRegular ||
    isValidPrice(liveMatch?.prices?.midgrade) ||
    isValidPrice(liveMatch?.prices?.premium) ||
    isValidPrice(liveMatch?.prices?.diesel);

  const regionFallback = getRegionFallback(area);
  const trendLatest: PriceMap | undefined =
    latestSeriesPoint ?? trendData?.latest ?? undefined;

  // 优先级：单站实时价 > 曲线图最新点 > 趋势接口 latest > 缓存/兜底价
  const regularVal =
    liveMatch?.prices?.regular ??
    latestSeriesPoint?.regular ??
    trendLatest?.regular ??
    cachedStation?.prices?.regular ??
    regionFallback.regular;

  const midgradeVal =
    liveMatch?.prices?.midgrade ??
    latestSeriesPoint?.midgrade ??
    trendLatest?.midgrade ??
    cachedStation?.prices?.midgrade ??
    regionFallback.midgrade;

  const premiumVal =
    liveMatch?.prices?.premium ??
    latestSeriesPoint?.premium ??
    trendLatest?.premium ??
    cachedStation?.prices?.premium ??
    regionFallback.premium;

  const dieselVal =
    liveMatch?.prices?.diesel ??
    latestSeriesPoint?.diesel ??
    trendLatest?.diesel ??
    cachedStation?.prices?.diesel ??
    regionFallback.diesel;

  const displayDate =
    latestSeriesPoint?.date || trendLatest?.date || "2026-11-01";

  const title =
    liveMatch?.brand ||
    cachedStation?.brand ||
    liveMatch?.name ||
    cachedStation?.name ||
    "Fuel Station";

  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${liveMatch?.lat ?? lat},${liveMatch?.lng ?? lng}`;

  return (
    <div className="max-w-5xl mx-auto space-y-6 p-4">
      <Link href="/" className="text-blue-600 hover:underline text-sm">
        ← Back to map
      </Link>

      <div className="bg-white rounded-xl border p-6 space-y-4 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="text-gray-600 text-sm">{address}</p>
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="font-semibold text-base">Current Prices</h2>
          {hasLiveRegular ? (
            <span className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
              Régie QC live
              {liveMatch?.updatedAt ? ` (${liveMatch.updatedAt})` : ""}
            </span>
          ) : !hasLiveAny ? (
            <span className="text-xs text-gray-500">
              区域最近参考价 ({displayDate})
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 tabular-nums">
          <div className="rounded-lg border bg-gray-50 p-3">
            Regular: <strong>{formatPrice(regularVal)}</strong>
          </div>
          <div className="rounded-lg border bg-gray-50 p-3">
            Midgrade: <strong>{formatPrice(midgradeVal)}</strong>
          </div>
          <div className="rounded-lg border bg-gray-50 p-3">
            Premium: <strong>{formatPrice(premiumVal)}</strong>
          </div>
          <div className="rounded-lg border bg-gray-50 p-3">
            Diesel: <strong>{formatPrice(dieselVal)}</strong>
          </div>
        </div>

        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 bg-emerald-600 !text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-emerald-700"
        >
          ➤ Navigate
        </a>
      </div>

      <div className="bg-white rounded-xl border p-6 space-y-3 shadow-sm">
        <h2 className="font-semibold text-base">Price Trends ({area})</h2>
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="date" tick={{ fontSize: 12 }} />
              <YAxis domain={["auto", "auto"]} tick={{ fontSize: 12 }} unit="¢" />
              <Tooltip />
              <Legend />
              <Line
                type="monotone"
                dataKey="diesel"
                name="Diesel"
                stroke="#8b5cf6"
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="midgrade"
                name="Midgrade"
                stroke="#10b981"
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="premium"
                name="Premium"
                stroke="#f59e0b"
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="regular"
                name="Regular"
                stroke="#2563eb"
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}