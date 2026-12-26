"use client";

import { Station } from "@/lib/types";
import { formatPrice } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import NavigationButton from "./NavigationButton";

export default function StationPopup({ station }: { station: Station }) {
  const t = useTranslations("Home");

  return (
    <div className="min-w-[200px] text-sm">
      <h3 className="font-bold text-base mb-1">{station.brand}</h3>
      <p className="text-gray-600 mb-2">{station.address}</p>
      <div className="space-y-1 mb-3">
        <div>Regular: <strong>{formatPrice(station.prices.regular)}</strong></div>
        <div>Premium: <strong>{formatPrice(station.prices.premium)}</strong></div>
        <div>Diesel: <strong>{formatPrice(station.prices.diesel)}</strong></div>
      </div>
      <div className="flex gap-2">
        <Link
          href={`/station/${station.id}`}
          className="px-3 py-1 bg-blue-600 text-white rounded text-xs"
        >
          {t("details")}
        </Link>
        <NavigationButton lat={station.lat} lng={station.lng} label={station.brand} />
      </div>
    </div>
  );
}