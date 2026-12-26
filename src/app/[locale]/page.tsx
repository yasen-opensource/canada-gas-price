"use client";

import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";          // ← 新增
import SearchBar from "@/components/SearchBar";
import { Station } from "@/lib/types";
import { useTranslations } from "next-intl";

// 关键导入，并禁用 SSR
const MapView = dynamic(() => import("@/components/MapView"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-[60vh] md:h-[70vh] bg-gray-200 rounded-xl flex items-center justify-center">
      Loading map...
    </div>
  ),
});

export default function HomePage() {
  const t = useTranslations("Home");
  const [center, setCenter] = useState<[number, number]>([45.5017, -73.5673]); // Montreal
  const [stations, setStations] = useState<Station[]>([]);

  const { data, isLoading, refetch } = useQuery({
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
      // 兼容不同返回结构
      const list = data.stations || data || [];
      const mapped: Station[] = list.map((s: any) => ({
        id: String(s.id || `${s.lat}-${s.lng}`),
        brand: s.brand || s.name || "Station",
        address: s.address || s.street || "",
        lat: Number(s.lat ?? s.latitude),
        lng: Number(s.lng ?? s.longitude),
        prices: {
          regular: s.prices?.regular?.centsPerLitre ?? s.regular ?? s.prices?.regular,
          midgrade: s.prices?.midgrade?.centsPerLitre ?? s.midgrade,
          premium: s.prices?.premium?.centsPerLitre ?? s.premium,
          diesel: s.prices?.diesel?.centsPerLitre ?? s.diesel,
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
    if (!navigator.geolocation) {
      alert("Geolocation not supported");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => setCenter([pos.coords.latitude, pos.coords.longitude]),
      () => alert("Location permission denied")
    );
  }

  return (
    <div className="space-y-4">
      <SearchBar onSearch={handleSearch} onUseLocation={handleUseLocation} />

      {isLoading && <p className="text-sm text-gray-500">{t("loading")}</p>}

      {/* 地图只在客户端渲染 */}
      <MapView stations={stations} center={center} />

      {/* 手机端列表 */}
      <div className="md:hidden space-y-2">
        <h2 className="font-semibold">{t("nearby")}</h2>
        {stations.length === 0 && !isLoading && (
          <p className="text-gray-500">{t("noStations")}</p>
        )}
        {stations.slice(0, 10).map((s) => (
          <div key={s.id} className="bg-white p-3 rounded-lg shadow-sm">
            <div className="font-medium">{s.brand}</div>
            <div className="text-sm text-gray-600">{s.address}</div>
            <div className="text-blue-600 font-bold">
              {s.prices.regular ? `${Number(s.prices.regular).toFixed(1)}¢` : "—"}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}