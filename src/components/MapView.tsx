"use client";

import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Circle,
  CircleMarker,
  useMap,
  useMapEvents,
} from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useRef, useState } from "react";
import { Station } from "@/lib/types";
import StationPopup from "./StationPopup";

// 修复默认图标
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
});

const VIEW_STORAGE_KEY = "gas_map_view_v1";
const STATIONS_STORAGE_KEY = "gas_stations_cache_v1";

type SavedView = {
  lat: number;
  lng: number;
  zoom: number;
};

function readSavedView(): SavedView | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(VIEW_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      typeof parsed?.lat === "number" &&
      typeof parsed?.lng === "number" &&
      typeof parsed?.zoom === "number" &&
      Number.isFinite(parsed.lat) &&
      Number.isFinite(parsed.lng) &&
      Number.isFinite(parsed.zoom)
    ) {
      return parsed;
    }
  } catch {
    // 忽略存储读取异常
  }
  return null;
}

function ViewPersistence({
  externalCenter,
  initialSavedView,
}: {
  externalCenter: [number, number];
  initialSavedView: SavedView | null;
}) {
  const map = useMap();
  const isFirstMount = useRef(true);
  const lastExternalCenter = useRef<[number, number]>(externalCenter);

  useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      if (initialSavedView) {
        map.setView([initialSavedView.lat, initialSavedView.lng], initialSavedView.zoom, {
          animate: false,
        });
      }
      return;
    }

    const [prevLat, prevLng] = lastExternalCenter.current;
    const [nextLat, nextLng] = externalCenter;
    if (Math.abs(prevLat - nextLat) > 1e-4 || Math.abs(prevLng - nextLng) > 1e-4) {
      lastExternalCenter.current = externalCenter;
      map.setView(externalCenter, map.getZoom() || 13);
    }
  }, [externalCenter, initialSavedView, map]);

  useMapEvents({
    moveend() {
      const c = map.getCenter();
      const payload: SavedView = {
        lat: c.lat,
        lng: c.lng,
        zoom: map.getZoom(),
      };
      try {
        window.sessionStorage.setItem(VIEW_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // 忽略存储写入异常
      }
    },
  });

  return null;
}

interface Props {
  stations: Station[];
  center: [number, number];
}

export default function MapView({ stations, center }: Props) {
  const [savedView] = useState<SavedView | null>(() => readSavedView());
  const [userLocation, setUserLocation] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
  } | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !navigator.geolocation) return;

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.max(50, Math.min(2000, pos.coords.accuracy || 200)),
        });
      },
      () => {
        // 用户拒绝或超时时不阻断地图
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !stations.length) return;
    try {
      const compact = stations.slice(0, 100);
      window.sessionStorage.setItem(STATIONS_STORAGE_KEY, JSON.stringify(compact));
    } catch {
      // 忽略存储写入异常
    }
  }, [stations]);

  const initialCenter: [number, number] = savedView
    ? [savedView.lat, savedView.lng]
    : center;
  const initialZoom = savedView ? savedView.zoom : 13;

  return (
    <MapContainer
      center={initialCenter}
      zoom={initialZoom}
      style={{ height: "100%", width: "100%" }}
      scrollWheelZoom={true}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <ViewPersistence externalCenter={center} initialSavedView={savedView} />

      {userLocation && (
        <>
          <Circle
            center={[userLocation.lat, userLocation.lng]}
            radius={userLocation.accuracy}
            pathOptions={{
              color: "#2563eb",
              weight: 1,
              fillColor: "#3b82f6",
              fillOpacity: 0.12,
            }}
          />
          <CircleMarker
            center={[userLocation.lat, userLocation.lng]}
            radius={8}
            pathOptions={{
              color: "#ffffff",
              weight: 2,
              fillColor: "#2563eb",
              fillOpacity: 1,
            }}
          >
            <Popup>Current location</Popup>
          </CircleMarker>
        </>
      )}

      {stations.map((s) => (
        <Marker key={s.id} position={[s.lat, s.lng]}>
          <Popup>
            <StationPopup station={s} />
          </Popup>
        </Marker>
      ))}
    </MapContainer>
  );
}