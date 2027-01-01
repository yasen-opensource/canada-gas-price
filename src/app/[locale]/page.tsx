"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import SearchBar from "@/components/SearchBar";
import type { MapViewport } from "@/components/StationMap";
import type { Station } from "@/lib/types";
import { useTranslations } from "next-intl";

const STATIONS_STORAGE_KEY = "gas_stations_cache_v1";
const MAP_VIEW_STORAGE_KEY = "gas_map_view_v1";
// [lat, lng] in app state; converted to [lng, lat] for MapLibre GL JS
const DEFAULT_CENTER: [number, number] = [45.5017, -73.5673];
const DEFAULT_ZOOM = 12;
const DEFAULT_RADIUS_KM = 15;
const NATIONAL_RADIUS_THRESHOLD_KM = 1000;
const NATIONAL_ZOOM_THRESHOLD = 5.5;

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
  source?: string;
};

const FALLBACK_CANADA_HUBS: StationWithRef[] = [
  { id: "hub-bc-van", brand: "Chevron", name: "Vancouver", address: "Vancouver, BC", lat: 49.2827, lng: -123.1207, prices: {}, source: "canada-city-hubs" },
  { id: "hub-ab-cal", brand: "Petro-Canada", name: "Calgary", address: "Calgary, AB", lat: 51.0447, lng: -114.0719, prices: {}, source: "canada-city-hubs" },
  { id: "hub-ab-edm", brand: "Esso", name: "Edmonton", address: "Edmonton, AB", lat: 53.5461, lng: -113.4938, prices: {}, source: "canada-city-hubs" },
  { id: "hub-sk-reg", brand: "Costco", name: "Regina", address: "Regina, SK", lat: 50.4452, lng: -104.6189, prices: {}, source: "canada-city-hubs" },
  { id: "hub-mb-wpg", brand: "Shell", name: "Winnipeg", address: "Winnipeg, MB", lat: 49.8951, lng: -97.1384, prices: {}, source: "canada-city-hubs" },
  { id: "hub-on-tor", brand: "Esso", name: "Toronto", address: "Toronto, ON", lat: 43.6532, lng: -79.3832, prices: {}, source: "canada-city-hubs" },
  { id: "hub-on-ott", brand: "Petro-Canada", name: "Ottawa", address: "Ottawa, ON", lat: 45.4215, lng: -75.6972, prices: {}, source: "canada-city-hubs" },
  { id: "hub-qc-mtl", brand: "Petro-Canada", name: "Montreal", address: "Montreal, QC", lat: 45.5017, lng: -73.5673, prices: {}, source: "canada-city-hubs" },
  { id: "hub-qc-que", brand: "Shell", name: "Quebec City", address: "Quebec City, QC", lat: 46.8139, lng: -71.208, prices: {}, source: "canada-city-hubs" },
  { id: "hub-ns-hfx", brand: "Esso", name: "Halifax", address: "Halifax, NS", lat: 44.6488, lng: -63.5752, prices: {}, source: "canada-city-hubs" },
];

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

function readStoredView(): { center: [number, number]; zoom: number } | null {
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
      const z = Number(parsed.zoom);
      return {
        center: [Number(parsed.center[0]), Number(parsed.center[1])],
        zoom: Number.isFinite(z) ? z : DEFAULT_ZOOM,
      };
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
  return list
    .map((s: any) => ({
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
      source: s.source,
    }))
    .filter((s) => Number.isFinite(s.lat) && Number.isFinite(s.lng));
}

function mergeStations(
  prev: StationWithRef[],
  incoming: StationWithRef[]
): StationWithRef[] {
  const byId = new Map<string, StationWithRef>();
  for (const s of prev) byId.set(String(s.id), s);
  for (const s of incoming) byId.set(String(s.id), s);
  return Array.from(byId.values());
}

export default function HomePage() {
  const t = useTranslations("Home");
  const [center, setCenter] = useState<[number, number]>(DEFAULT_CENTER);
  const [zoom, setZoom] = useState<number>(DEFAULT_ZOOM);
  const [radiusKm, setRadiusKm] = useState<number>(DEFAULT_RADIUS_KM);
  const [userLocation, setUserLocation] = useState<[number, number] | null>(
    null
  );
  const [locateRequestKey, setLocateRequestKey] = useState(0);
  const [stations, setStations] = useState<StationWithRef[]>([]);
  const [selectedStationId, setSelectedStationId] = useState<string | null>(
    null
  );
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const savedView = readStoredView();
    if (savedView) {
      setCenter(savedView.center);
      setZoom(savedView.zoom);
      if (savedView.zoom <= NATIONAL_ZOOM_THRESHOLD) {
        setRadiusKm(2800);
      }
    }
    const savedStations = readStoredStations();
    if (savedStations.length > 0) {
      setStations(normalizeStations(savedStations));
    }
    setHydrated(true);
  }, []);

  const isNationalScope =
    zoom <= NATIONAL_ZOOM_THRESHOLD || radiusKm >= NATIONAL_RADIUS_THRESHOLD_KM;

  const { data, isLoading } = useQuery({
    queryKey: isNationalScope
      ? ["stations", "canada", "all", 2800]
      : [
          "stations",
          "regional",
          center[0].toFixed(1),
          center[1].toFixed(1),
          Math.min(250, Math.max(10, Math.round(radiusKm / 25) * 25)),
        ],
    enabled: hydrated,
    staleTime: 10 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      const url = isNationalScope
        ? "/api/stations?scope=canada&radius=2800"
        : `/api/stations?lat=${center[0]}&lng=${center[1]}&radius=${Math.min(
            250,
            Math.max(10, radiusKm)
          )}`;
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Stations API ${res.status}`);
      }
      return res.json();
    },
  });

  useEffect(() => {
    if (!data) return;
    const rawList = Array.isArray(data) ? data : data.stations || [];
    const mapped = normalizeStations(rawList);
    if (mapped.length === 0) return;

    setStations((prev) => {
      const merged = mergeStations(prev, mapped);
      try {
        window.sessionStorage.setItem(
          STATIONS_STORAGE_KEY,
          JSON.stringify(merged.slice(0, 1500))
        );
      } catch {
        // ignore quota errors
      }
      return merged;
    });
  }, [data]);

  const visibleStations = useMemo(() => {
    if (zoom <= 5.5) {
      const hubs = stations.filter(
        (s) =>
          String(s.id).startsWith("hub-") || s.source === "canada-city-hubs"
      );
      return hubs.length > 0 ? hubs : FALLBACK_CANADA_HUBS;
    }
    return stations;
  }, [zoom, stations]);

  const handleViewportChange = useCallback((vp: MapViewport) => {
    const nextCenter: [number, number] = [vp.center[1], vp.center[0]]; // [lat, lng]
    setCenter(nextCenter);
    setZoom(vp.zoom);
    setRadiusKm(vp.radiusKm);
    try {
      window.sessionStorage.setItem(
        MAP_VIEW_STORAGE_KEY,
        JSON.stringify({ center: nextCenter, zoom: vp.zoom })
      );
    } catch {
      // ignore quota errors
    }
  }, []);

  const handleSearch = useCallback((lat: number, lng: number) => {
    const next: [number, number] = [lat, lng];
    setCenter(next);
    setZoom(DEFAULT_ZOOM);
    setRadiusKm(DEFAULT_RADIUS_KM);
    setSelectedStationId(null);
    try {
      window.sessionStorage.setItem(
        MAP_VIEW_STORAGE_KEY,
        JSON.stringify({ center: next, zoom: DEFAULT_ZOOM })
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

      {isLoading && visibleStations.length === 0 && (
        <p className="text-sm text-gray-500">{t("loading")}</p>
      )}

      <div className="w-full h-[60vh] md:h-[70vh] rounded-xl overflow-hidden border">
        <StationMap
          stations={visibleStations}
          center={mapCenterLngLat}
          zoom={zoom}
          userLocation={userLocationLngLat}
          locateRequestKey={locateRequestKey}
          selectedStationId={selectedStationId}
          onSelectStation={(st) => setSelectedStationId(String(st.id))}
          onViewportChange={handleViewportChange}
          className="h-full w-full"
        />
      </div>

      <div className="md:hidden space-y-2">
        <h2 className="font-semibold">{t("nearby")}</h2>
        {visibleStations.slice(0, 8).map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => {
              setCenter([s.lat, s.lng]);
              setZoom(DEFAULT_ZOOM);
              setRadiusKm(DEFAULT_RADIUS_KM);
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