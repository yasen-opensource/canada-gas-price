"use client";

import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import SearchBar from "@/components/SearchBar";
import { Station } from "@/lib/types";
import { useTranslations } from "next-intl";

// 动态导入地图，关闭 SSR
const MapView = dynamic(() => import("@/components/MapView"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[60vh] md:h-[70vh] bg-gray-200 rounded-xl flex items-center justify-center text-gray-500">
      Loading map...
    </div>
  ),
});

export default function HomePage() {
  const t = useTranslations("Home");
  const [center, setCenter] = useState<[number, number]>([45.5017, -73.5673]);
  const [stations, setStations] = useState<Station[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ["stations", center[0], center[1]],
    queryFn: async () => {
      const res = await fetch(
        `/api/stations?lat=${center[0]}&lng=${center[1]}&radius=10`
      );
      if (!res.ok) throw new Error("Failed to fetch stations");
      return res.json();
    },
  });

  useEffect(() => {
    if (data) {
      const list = data.stations || data || [];
      const mapped: Station[] = list.map((s: any) => ({
        id: String(s.id || `${s.lat}-${s.lng}`),
        brand: s.brand || s.name || "Station",
        address: s.address || "",
        lat: Number(s.lat ?? s.latitude),
        lng: Number(s.lng ?? s.longitude),
        prices: {
          regular: s.prices?.regular ?? s.prices?.regular?.centsPerLitre,
          midgrade: s.prices?.midgrade,
          premium: s.prices?.premium ?? s.prices?.premium?.centsPerLitre,
          diesel: s.prices?.diesel ?? s.prices?.diesel?.centsPerLitre,
        },
        postedAt: s.postedAt,
      }));
      setStations(mapped);
    }
  }, [data]);

  function handleSearch(lat: number, lng: number) {
    setCenter([lat, lng]);
  }

  function handleUseLocation() {
    navigator.geolocation.getCurrentPosition(
      (pos) => setCenter([pos.coords.latitude, pos.coords.longitude]),
      () => alert("Location permission denied")
    );
  }

  return (
    <div className="space-y-4">
      <SearchBar onSearch={handleSearch} onUseLocation={handleUseLocation} />

      {isLoading && (
        <p className="text-sm text-gray-500">{t("loading")}</p>
      )}

      {/* 地图区域 - 强制给高度 */}
      <div className="w-full h-[60vh] md:h-[70vh] rounded-xl overflow-hidden border">
        <MapView stations={stations} center={center} />
      </div>

      {/* 手机端列表 */}
      <div className="md:hidden space-y-2">
        <h2 className="font-semibold">{t("nearby")}</h2>
        {stations.slice(0, 8).map((s) => (
          <div key={s.id} className="bg-white p-3 rounded-lg shadow-sm border">
            <div className="font-medium">{s.brand}</div>
            <div className="text-sm text-gray-600">{s.address}</div>
            <div className="text-blue-600 font-bold">
              {s.prices.regular
                ? `${Number(s.prices.regular).toFixed(1)}¢`
                : "—"}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}