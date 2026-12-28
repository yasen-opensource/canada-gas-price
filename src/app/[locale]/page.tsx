"use client";

import { useState, useEffect, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import SearchBar from "@/components/SearchBar";
import type { Station } from "@/lib/types";
import { useTranslations } from "next-intl";

const STATIONS_STORAGE_KEY = "gas_stations_cache_v1";
const MAP_VIEW_STORAGE_KEY = "gas_map_view_v1";
const DEFAULT_CENTER: [number, number] = [45.5017, -73.5673];

type StationWithRef = Station & {
  referencePrices?: {
    regular?: number | null;
    midgrade?: number | null;
    premium?: number | null;
    diesel?: number | null;
    date?: string;
  };
  priceAsOf?: string;
};

// 动态导入地图，关闭 SSR
const MapView = dynamic(() => import("@/components/MapView"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[60vh] md:h-[70vh] bg-gray-200 rounded-xl flex items-center justify-center text-gray-500">
      Loading map...
    </div>
  ),
});

function readStoredStations(): StationWithRef[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(STATIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function readStoredCenter(): [number, number] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(MAP_VIEW_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed?.center) &&
      parsed.center.length === 2 &&
      Number.isFinite(Number(parsed.center[0])) &&
      Number.isFinite(Number(parsed.center[1]))
    ) {
      return [Number(parsed.center[0]), Number(parsed.center[1])];
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function normalizeStations(rawList: unknown): StationWithRef[] {
  const list = Array.isArray(rawList) ? rawList : [];
  return list.map((s: any) => ({
    id: String(s.id || `${s.lat}-${s.lng}`),
    brand: s.brand || s.name || "Station",
    name: s.name || s.brand || "Station",
    address: s.address || "",
    lat: Number(s.lat ?? s.latitude),
    lng: Number(s.lng ?? s.longitude),
    prices: {
      regular:
        typeof s.prices?.regular === "object"
          ? s.prices?.regular?.centsPerLitre
          : s.prices?.regular,
      midgrade:
        typeof s.prices?.midgrade === "object"
          ? s.prices?.midgrade?.centsPerLitre
          : s.prices?.midgrade,
      premium:
        typeof s.prices?.premium === "object"
          ? s.prices?.premium?.centsPerLitre
          : s.prices?.premium,
      diesel:
        typeof s.prices?.diesel === "object"
          ? s.prices?.diesel?.centsPerLitre
          : s.prices?.diesel,
    },
    referencePrices: s.referencePrices,
    priceAsOf: s.priceAsOf,
    postedAt: s.postedAt,
  }));
}

export default function HomePage() {
  const t = useTranslations("Home");
  const [center, setCenter] = useState<[number, number]>(DEFAULT_CENTER);
  const [stations, setStations] = useState<StationWithRef[]>([]);
  const [hydrated, setHydrated] = useState(false);

  // Restore saved viewport & stations on mount so "Back to map" has data immediately
  useEffect(() => {
    const savedCenter = readStoredCenter();
    if (savedCenter) {
      setCenter(savedCenter);
    }
    const savedStations = readStoredStations();
    if (savedStations.length > 0) {
      setStations(savedStations);
    }
    setHydrated(true);
  }, []);

  const { data, isLoading } = useQuery({
    queryKey: ["stations", center[0].toFixed(2), center[1].toFixed(2)],
    enabled: hydrated,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const res = await fetch(
        `/api/stations?lat=${center[0]}&lng=${center[1]}&radius=10`
      );
      if (!res.ok) throw new Error("Failed to fetch stations");
      return res.json();
    },
  });

  useEffect(() => {
    if (!data) return;
    const rawList = Array.isArray(data) ? data : data.stations || [];
    const mapped = normalizeStations(rawList);
    if (mapped.length === 0) return;

    setStations(mapped);
    try {
      window.sessionStorage.setItem(STATIONS_STORAGE_KEY, JSON.stringify(mapped));
    } catch {
      // ignore quota errors
    }
  }, [data]);

  const handleStationsLoaded = useCallback((loaded: Station[]) => {
    if (!Array.isArray(loaded) || loaded.length === 0) return;
    const mapped = normalizeStations(loaded);
    setStations(mapped);
    try {
      window.sessionStorage.setItem(STATIONS_STORAGE_KEY, JSON.stringify(mapped));
    } catch {
      // ignore quota errors
    }
  }, []);

  function handleSearch(lat: number, lng: number) {
    const next: [number, number] = [lat, lng];
    setCenter(next);
    try {
      window.sessionStorage.setItem(
        MAP_VIEW_STORAGE_KEY,
        JSON.stringify({ center: next, zoom: 12 })
      );
    } catch {
      // ignore quota errors
    }
  }

  function handleUseLocation() {
    if (!navigator.geolocation) {
      alert(t("locationUnavailable"));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => handleSearch(pos.coords.latitude, pos.coords.longitude),
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          alert(t("locationDenied"));
        } else if (error.code === error.TIMEOUT) {
          alert(t("locationTimeout"));
        } else {
          alert(t("locationUnavailable"));
        }
      }
    );
  }

  return (
    <div className="space-y-4">
      <SearchBar onSearch={handleSearch} onUseLocation={handleUseLocation} />

      {isLoading && stations.length === 0 && (
        <p className="text-sm text-gray-500">{t("loading")}</p>
      )}

      {/* 地图区域 - 强制给高度 */}
      <div className="w-full h-[60vh] md:h-[70vh] rounded-xl overflow-hidden border">
        <MapView
          stations={stations}
          center={center}
          initialCenter={center}
          onStationsLoaded={handleStationsLoaded}
        />
      </div>

      {/* 手机端列表 */}
      <div className="md:hidden space-y-2">
        <h2 className="font-semibold">{t("nearby")}</h2>
        {stations.slice(0, 8).map((s) => (
          <div key={s.id} className="bg-white p-3 rounded-lg shadow-sm border">
            <div className="font-medium">{s.brand}</div>
            <div className="text-sm text-gray-600">{s.address}</div>
            <div className="text-blue-600 font-bold">
              {s.prices?.regular
                ? `${Number(s.prices.regular).toFixed(1)}¢`
                : "—"}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}