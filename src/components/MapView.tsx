"use client";

import { MapContainer, TileLayer, Marker, Popup, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useState } from "react";
import { Station } from "@/lib/types";
import StationPopup from "./StationPopup";
import { useTranslations } from "next-intl";

// 修复默认图标
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
});

interface Props {
  stations: Station[];
  center: [number, number];
  onBoundsChange?: (bounds: any) => void;
}

function MapEvents({ onBoundsChange }: { onBoundsChange?: (b: any) => void }) {
  useMapEvents({
    moveend: (e) => {
      onBoundsChange?.(e.target.getBounds());
    },
  });
  return null;
}

export default function MapView({ stations, center, onBoundsChange }: Props) {
  const t = useTranslations("Home");

  return (
    <MapContainer
      center={center}
      zoom={12}
      className="w-full h-[60vh] md:h-[70vh] rounded-xl z-0"
      scrollWheelZoom={true}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <MapEvents onBoundsChange={onBoundsChange} />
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