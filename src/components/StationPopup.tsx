"use client";

import { Station } from "@/lib/types";
import { formatPrice } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import NavigationButton from "./NavigationButton";

function safePrice(value?: number | null): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return "—";
  }
  return formatPrice(value) || `${value.toFixed(1)}¢`;
}

export default function StationPopup({ station }: { station: Station }) {
  const t = useTranslations("Home");
  const prices = station.prices ?? {};
  const detailsText = t.has("details") ? t("details") : "Details";
  const title = station.brand || station.name || "Station";

  return (
    <div className="min-w-[220px] max-w-[280px] text-sm text-slate-900">
      <h3 className="font-bold text-base leading-snug mb-1">{title}</h3>
      {station.address && (
        <p className="text-slate-600 text-xs leading-relaxed mb-2">
          {station.address}
        </p>
      )}

      <div className="space-y-1 mb-3 tabular-nums">
        <div>
          Regular: <strong>{safePrice(prices.regular)}</strong>
        </div>
        {typeof prices.midgrade === "number" && (
          <div>
            Midgrade: <strong>{safePrice(prices.midgrade)}</strong>
          </div>
        )}
        <div>
          Premium: <strong>{safePrice(prices.premium)}</strong>
        </div>
        <div>
          Diesel: <strong>{safePrice(prices.diesel)}</strong>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Link
          href={`/station/${station.id}`}
          className="popup-detail-btn inline-flex flex-1 items-center justify-center whitespace-nowrap rounded bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
        >
          {detailsText}
        </Link>
        <div className="shrink-0">
          <NavigationButton
            lat={station.lat}
            lng={station.lng}
            label={title}
          />
        </div>
      </div>
    </div>
  );
}