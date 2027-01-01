"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import SearchBar from "@/components/SearchBar";
import type { Station } from "@/lib/types";
import { useTranslations } from "next-intl";

const STATIONS_STORAGE_KEY = "gas_stations_cache_v1";
const MAP_VIEW_STORAGE_KEY = "gas_map_view_v1";
// [lat, lng] in app state; converted to [lng, lat] for MapLibre GL JS
const DEFAULT_CENTER: [number, number] = [45.5017, -73.5673];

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

// Dynamic import of MapLibre GL JS wrapper with SSR disabled
const StationMap = dynamic(() => import("@/components/StationMap"), {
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

function extractPriceValue(val: unknown): number | undefined {
  if (typeof val === "object" && val !== null && "centsPerLitre" in val) {
    const num = Number((val as { centsPerLitre?: unknown }).centsPerLitre);
    return Number.isFinite(num) ? num : undefined;
  }
  if (val === null || val === undefined) return undefined;
  const num = Number(val);
  return Number.isFinite(num) ? num : undefined;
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
      regular: extractPriceValue(s.prices?.regular),
      midgrade: extractPriceValue(s.prices?.midgrade),
      premium: extractPriceValue(s.prices?.premium),
      diesel: extractPriceValue(s.prices?.diesel),
    },
    referencePrices: s.referencePrices,
    priceAsOf: s.priceAsOf,
    postedAt: s.postedAt,
  }));
}

export default function HomePage() {
  const t = useTranslations("Home");
  const [center, setCenter] = useState<[number, number]>(DEFAULT_CENTER);
  // [lat, lng] in app state; converted to [lng, lat] for StationMap
  const [userLocation, setUserLocation] = useState<[number, number] | null>(
    null
  );
  const [locateRequestKey, setLocateRequestKey] = useState(0);
  const [stations, setStations] = useState<StationWithRef[]>([]);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(
    null
  );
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
      window.sessionStorage.setItem(
        STATIONS_STORAGE_KEY,
        JSON.stringify(mapped)
      );
    } catch {
      // ignore quota errors
    }
  }, [data]);

  const handleStationsLoaded = useCallback((loaded: Station[]) => {
    if (!Array.isArray(loaded) || loaded.length === 0) return;
    const mapped = normalizeStations(loaded);
    setStations(mapped);
    try {
      window.sessionStorage.setItem(
        STATIONS_STORAGE_KEY,
        JSON.stringify(mapped)
      );
    } catch {
      // ignore quota errors
    }
  }, []);

  const handleSearch = useCallback((lat: number, lng: number) => {
    const next: [number, number] = [lat, lng];
    setCenter(next);
    setSelectedStationId(null);
    try {
      window.sessionStorage.setItem(
        MAP_VIEW_STORAGE_KEY,
        JSON.stringify({ center: next, zoom: 12 })
      );
    } catch {
      // ignore quota errors
    }
  }, []);

  function handleUseLocation() {
    setLocateRequestKey((k) => k + 1);

    if (typeof navigator === "undefined" || !navigator.geolocation) {
      alert("Geolocation is not supported in this browser");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords: [number, number] = [
          pos.coords.latitude,
          pos.coords.longitude,
        ];
        setUserLocation(coords);
        handleSearch(coords[0], coords[1]);
      },
      (err) => {
        console.warn("Geolocation error:", err);
        alert("Location permission denied or unavailable");
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }

  const mapCenterLngLat = useMemo<[number, number]>(
    () => [center[1], center[0]],
    [center]
  );

  const userLocationLngLat = useMemo<[number, number] | null>(
    () => (userLocation ? [userLocation[1], userLocation[0]] : null),
    [userLocation]
  );

  return (
    <div className="space-y-4">
      <SearchBar onSearch={handleSearch} onUseLocation={handleUseLocation} />

      {isLoading && stations.length === 0 && (
        <p className="text-sm text-gray-500">{t("loading")}</p>
      )}

      {/* 地图区域 - 强制给高度 */}
      <div className="w-full h-[60vh] md:h-[70vh] rounded-xl overflow-hidden border">
        <StationMap
          stations={stations}
          center={mapCenterLngLat}
          zoom={12}
          userLocation={userLocationLngLat}
          locateRequestKey={locateRequestKey}
          selectedStationId={selectedStationId}
          onSelectStation={(st) => setSelectedStationId(String(st.id))}
          className="h-full w-full"
        />
      </div>

      {/* 手机端列表 */}
      <div className="md:hidden space-y-2">
        <h2 className="font-semibold">{t("nearby")}</h2>
        {stations.slice(0, 8).map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => {
              setCenter([s.lat, s.lng]);
              setSelectedStationId(String(s.id));
            }}
            className="w-full text-left bg-white p-3 rounded-lg shadow-sm border"
          >
            <div className="font-medium">{s.brand}</div>
            <div className="text-sm text-gray-600">{s.address}</div>
            <div className="text-blue-600 font-bold">
              {s.prices?.regular
                ? `${Number(s.prices.regular).toFixed(1)}¢`
                : "—"}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}