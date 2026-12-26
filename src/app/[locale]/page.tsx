"use client";

import { useState, useEffect } from "react"
import { useQuery } from "@tanstack/react-query";
import MapView from "@/components/MapView";
import SearchBar from "@/components/SearchBar";
import { Station } from "@/lib/types";
import { useTranslations } from "next-intl";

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
      return res.json();
    },
  });

  useEffect(() => {
    if (data?.stations) {
      // 根据实际 Cardog 返回结构调整
      const mapped: Station[] = (data.stations || data || []).map((s: any) => ({
        id: s.id || `${s.lat}-${s.lng}`,
        brand: s.brand || s.name || "Station",
        address: s.address || "",
        lat: s.lat || s.latitude,
        lng: s.lng || s.longitude,
        prices: {
          regular: s.prices?.regular?.centsPerLitre || s.regular,
          premium: s.prices?.premium?.centsPerLitre || s.premium,
          diesel: s.prices?.diesel?.centsPerLitre || s.diesel,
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
      {isLoading && <p>{t("loading")}</p>}
      <MapView stations={stations} center={center} />
      <div className="md:hidden space-y-2">
        <h2 className="font-semibold">{t("nearby")}</h2>
        {stations.slice(0, 8).map((s) => (
          <div key={s.id} className="bg-white p-3 rounded-lg shadow-sm">
            <div className="font-medium">{s.brand}</div>
            <div className="text-sm text-gray-600">{s.address}</div>
            <div className="text-blue-600 font-bold">
              {s.prices.regular ? `${s.prices.regular.toFixed(1)}¢` : "—"}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}