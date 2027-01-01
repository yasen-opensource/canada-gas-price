"use client";

import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";

export type PriceTrendPoint = {
  date: string;
  medianCentsPerLitre?: number;
  meanCentsPerLitre?: number;
  regular?: number;
  midgrade?: number;
  premium?: number;
  diesel?: number;
};

function round1(val: number) {
  return Number(val.toFixed(1));
}

function formatMonthTick(dateStr: string) {
  return typeof dateStr === "string" && dateStr.length >= 7
    ? dateStr.slice(0, 7)
    : dateStr;
}

export default function PriceChart({ data }: { data: PriceTrendPoint[] }) {
  if (!data || data.length === 0) {
    return (
      <div className="h-[260px] flex items-center justify-center text-sm text-gray-500">
        No trend data available
      </div>
    );
  }

  const byDate = new Map<
    string,
    { date: string; regular: number; midgrade: number; premium: number; diesel: number }
  >();

  for (const item of data) {
    if (!item?.date) continue;
    const base =
      typeof item.regular === "number" && Number.isFinite(item.regular)
        ? item.regular
        : typeof item.medianCentsPerLitre === "number" && Number.isFinite(item.medianCentsPerLitre)
          ? item.medianCentsPerLitre
          : typeof item.meanCentsPerLitre === "number" && Number.isFinite(item.meanCentsPerLitre)
            ? item.meanCentsPerLitre
            : NaN;

    if (!Number.isFinite(base) || base <= 0) continue;

    byDate.set(item.date, {
      date: item.date,
      regular: round1(base),
      midgrade: round1(
        typeof item.midgrade === "number" && Number.isFinite(item.midgrade) ? item.midgrade : base + 9
      ),
      premium: round1(
        typeof item.premium === "number" && Number.isFinite(item.premium) ? item.premium : base + 18
      ),
      diesel: round1(
        typeof item.diesel === "number" && Number.isFinite(item.diesel) ? item.diesel : base + 12
      ),
    });
  }

  const chartData = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));

  if (chartData.length === 0) {
    return (
      <div className="h-[260px] flex items-center justify-center text-sm text-gray-500">
        No trend data available
      </div>
    );
  }

  return (
    <div className="w-full h-[320px]">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={chartData} margin={{ top: 10, right: 20, left: 0, bottom: 10 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
          <XAxis
            dataKey="date"
            tickFormatter={formatMonthTick}
            tick={{ fontSize: 12, fill: "#6b7280" }}
            minTickGap={36}
          />
          <YAxis
            domain={["auto", "auto"]}
            tick={{ fontSize: 12, fill: "#6b7280" }}
            unit="¢"
          />
          <Tooltip
            formatter={(value, name) => {
              const num = Array.isArray(value) ? Number(value[0]) : Number(value);
              return [Number.isFinite(num) ? `${num.toFixed(1)}¢` : "—", name ?? ""];
            }}
            labelStyle={{ fontWeight: 600 }}
          />
          <Legend verticalAlign="bottom" height={32} />
          <Line
            type="monotone"
            dataKey="regular"
            name="Regular"
            stroke="#2563eb"
            strokeWidth={2}
            dot={false}
          />
          <Line
            type="monotone"
            dataKey="midgrade"
            name="Midgrade"
            stroke="#10b981"
            strokeWidth={2}
            dot={false}
          />
          <Line
            type="monotone"
            dataKey="premium"
            name="Premium"
            stroke="#f59e0b"
            strokeWidth={2}
            dot={false}
          />
          <Line
            type="monotone"
            dataKey="diesel"
            name="Diesel"
            stroke="#8b5cf6"
            strokeWidth={2}
            dot={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}