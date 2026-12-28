"use client";

import { useEffect, useRef, useState } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  CircleMarker,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Station } from "@/lib/types";
import StationPopup from "./StationPopup";

const STATIONS_STORAGE_KEY = "gas_stations_cache_v1";
const MAP_VIEW_STORAGE_KEY = "gas_map_view_v1";
const DEFAULT_CENTER: [number, number] = [45.4568, -73.8215]; // Pointe-Claire
const DEFAULT_ZOOM = 12;

const markerIcon = new L.Icon({
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  iconRetinaUrl:
    "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
});

function readStoredStations(): Station[] {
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

function readStoredView(): { center: [number, number]; zoom: number } {
  if (typeof window === "undefined") {
    return { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM };
  }
  try {
    const raw = window.sessionStorage.getItem(MAP_VIEW_STORAGE_KEY);
    if (!raw) return { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM };
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed?.center) &&
      parsed.center.length === 2 &&
      typeof parsed?.zoom === "number"
    ) {
      return {
        center: [Number(parsed.center[0]), Number(parsed.center[1])],
        zoom: parsed.zoom,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM };
}

function MapViewPersistence({
  onMoveEnd,
}: {
  onMoveEnd: (lat: number, lng: number, zoom: number) => void;
}) {
  useMapEvents({
    moveend(e) {
      const map = e.target;
      const c = map.getCenter();
      const z = map.getZoom();
      try {
        window.sessionStorage.setItem(
          MAP_VIEW_STORAGE_KEY,
          JSON.stringify({ center: [c.lat, c.lng], zoom: z })
        );
      } catch {
        // ignore quota errors
      }
      onMoveEnd(c.lat, c.lng, z);
    },
  });
  return null;
}

export default function MapView({
  stations: externalStations,
  center: externalCenter,
  initialCenter,
  userLocation,
  onStationsLoaded,
}: {
  stations?: Station[];
  center?: [number, number];
  initialCenter?: [number, number];
  userLocation?: [number, number] | null;
  onStationsLoaded?: (stations: Station[]) => void;
}) {
  const [stations, setStations] = useState<Station[]>([]);
  const [center, setCenter] = useState<[number, number]>(
    initialCenter ?? DEFAULT_CENTER
  );
  const [zoom, setZoom] = useState<number>(DEFAULT_ZOOM);
  const [hydrated, setHydrated] = useState(false);
  const lastFetchKey = useRef<string>("");

  async function fetchStations(lat: number, lng: number) {
    const key = `${lat.toFixed(2)}:${lng.toFixed(2)}`;
    if (lastFetchKey.current === key) return;
    lastFetchKey.current = key;

    try {
      const res = await fetch(`/api/stations?lat=${lat}&lng=${lng}&radius=10`);
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.stations) && data.stations.length > 0) {
        setStations(data.stations);
        onStationsLoaded?.(data.stations);
        try {
          window.sessionStorage.setItem(
            STATIONS_STORAGE_KEY,
            JSON.stringify(data.stations)
          );
        } catch {
          // ignore quota errors
        }
      }
    } catch (err) {
      console.warn("Failed to refresh stations:", err);
    }
  }

  // Hydrate saved view and stations on client mount so "Back to map" restores markers immediately
  useEffect(() => {
    const savedView = readStoredView();
    const targetCenter = initialCenter ?? savedView.center;
    setCenter(targetCenter);
    setZoom(savedView.zoom);

    const cachedStations = readStoredStations();
    if (cachedStations.length > 0) {
      setStations(cachedStations);
      onStationsLoaded?.(cachedStations);
      lastFetchKey.current = `${targetCenter[0].toFixed(2)}:${targetCenter[1].toFixed(2)}`;
    } else {
      fetchStations(targetCenter[0], targetCenter[1]);
    }

    setHydrated(true);
  }, []);

  // Wait for client hydration before mounting MapContainer so center/zoom match saved view
  if (!hydrated) {
    return (
      <div className="h-[520px] w-full rounded-xl bg-gray-100 flex items-center justify-center text-sm text-gray-500">
        Loading map...
      </div>
    );
  }

  return (
    <MapContainer
      center={center}
      zoom={zoom}
      className="h-[520px] w-full rounded-xl z-0"
      scrollWheelZoom
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <MapViewPersistence onMoveEnd={(lat, lng) => fetchStations(lat, lng)} />

      {userLocation && (
        <CircleMarker
          center={userLocation}
          radius={7}
          pathOptions={{
            color: "#ffffff",
            weight: 2,
            fillColor: "#2563eb",
            fillOpacity: 1,
          }}
        />
      )}

      {stations.map((station) => (
        <Marker
          key={station.id}
          position={[station.lat, station.lng]}
          icon={markerIcon}
        >
          <Popup>
            <StationPopup station={station} />
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}