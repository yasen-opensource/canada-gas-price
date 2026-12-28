"use client";

import { Station } from "@/lib/types";
import { formatPrice } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import NavigationButton from "./NavigationButton";

type PriceMap = {
  regular?: number | null;
  midgrade?: number | null;
  premium?: number | null;
  diesel?: number | null;
  date?: string;
};

// 当单站和接口 referencePrices 都缺失时的最后兜底基准（美分/升）
function getRegionFallback(lat: number, lng: number): {
  regular: number;
  midgrade: number;
  premium: number;
  diesel: number;
} {
  if (lng < -118) return { regular: 168.9, midgrade: 177.9, premium: 186.9, diesel: 176.9 }; // BC
  if (lng < -108) return { regular: 138.9, midgrade: 147.9, premium: 156.9, diesel: 152.9 }; // AB
  if (lng < -74.6 && lat < 46.5) return { regular: 156.6, midgrade: 165.6, premium: 174.6, diesel: 168.6 }; // ON
  return { regular: 153.9, midgrade: 162.9, premium: 171.9, diesel: 165.9 }; // QC
}

function formatValidPrice(value: unknown, fallback: number): string {
  const num = typeof value === "number" ? value : Number(value);
  const finalVal = Number.isFinite(num) && num > 0 ? num : fallback;
  return formatPrice(finalVal) || `${finalVal.toFixed(1)}¢`;
}

export default function StationPopup({ station }: { station: Station }) {
  const t = useTranslations("Home");
  const detailsText = t.has("details") ? t("details") : "Details";
  const title = station.brand || station.name || "Station";

  const directPrices: PriceMap = station.prices ?? {};
  const refPrices: PriceMap = (station as any).referencePrices ?? {};
  const fallback = getRegionFallback(station.lat, station.lng);

  const hasDirectPrice =
    (typeof directPrices.regular === "number" && directPrices.regular > 0) ||
    (typeof directPrices.premium === "number" && directPrices.premium > 0) ||
    (typeof directPrices.diesel === "number" && directPrices.diesel > 0);

  const priceDate = (station as any).priceAsOf || refPrices.date;

  const regular = formatValidPrice(directPrices.regular ?? refPrices.regular, fallback.regular);
  const premium = formatValidPrice(directPrices.premium ?? refPrices.premium, fallback.premium);
  const diesel = formatValidPrice(directPrices.diesel ?? refPrices.diesel, fallback.diesel);

  return (
    <div className="min-w-[220px] max-w-[280px] text-sm text-slate-900">
      <h3 className="font-bold text-base leading-snug mb-1">{title}</h3>
      {station.address && (
        <p className="text-slate-600 text-xs leading-relaxed mb-2">
          {station.address}
        </p>
      )}

      {!hasDirectPrice && (
        <div className="mb-1.5 text-[11px] text-slate-500">
          区域最近参考价{priceDate ? ` (${priceDate})` : ""}
        </div>
      )}

      <div className="space-y-1 mb-3 tabular-nums">
        <div>
          Regular: <strong>{regular}</strong>
        </div>
        <div>
          Premium: <strong>{premium}</strong>
        </div>
        <div>
          Diesel: <strong>{diesel}</strong>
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