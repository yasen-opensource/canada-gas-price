"use client";

import { use } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/routing";
import PriceChart from "@/components/PriceChart";
import NavigationButton from "@/components/NavigationButton";
import { formatPrice } from "@/lib/utils";

export default function StationPage({
  params,
}: {
  params: Promise<{ id: string; locale: string }>;
}) {
  const { id } = use(params);
  const t = useTranslations("Station");

  // 实际项目中可根据 id 再请求详情，这里用示例
  const { data: trendData } = useQuery({
    queryKey: ["prices", "CA-QC"],
    queryFn: async () => {
      const res = await fetch(`/api/prices?area=CA-QC&fuel=regular&days=90`);
      return res.json();
    },
  });

  return (
    <div className="space-y-6">
      <Link href="/" className="text-blue-600">
        ← {t("back")}
      </Link>

      <div className="bg-white rounded-xl p-6 shadow">
        <h1 className="text-2xl font-bold mb-2">Station {id}</h1>
        <p className="text-gray-600 mb-4">示例加油站地址</p>

        <h2 className="font-semibold mb-2">{t("currentPrices")}</h2>
        <div className="grid grid-cols-2 gap-3 mb-6">
          <div className="bg-gray-50 p-3 rounded">Regular: {formatPrice(154.9)}</div>
          <div className="bg-gray-50 p-3 rounded">Premium: {formatPrice(170.8)}</div>
        </div>

        <NavigationButton lat={45.5} lng={-73.6} label="Station" />
      </div>

      <div className="bg-white rounded-xl p-6 shadow">
        <h2 className="font-semibold mb-4">{t("priceTrends")} (区域日均)</h2>
        <PriceChart data={trendData?.series || []} />
      </div>
    </div>
  );
}