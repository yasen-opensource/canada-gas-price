"use client";

import { openNavigation } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { Navigation } from "lucide-react";

export default function NavigationButton({
  lat,
  lng,
  label,
}: {
  lat: number;
  lng: number;
  label?: string;
}) {
  const t = useTranslations("Home");

  return (
    <button
      onClick={() => openNavigation(lat, lng, label)}
      className="px-3 py-1 bg-green-600 text-white rounded text-xs flex items-center gap-1"
    >
      <Navigation size={14} />
      {t("navigate")}
    </button>
  );
}