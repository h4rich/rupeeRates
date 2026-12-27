"use client";

import dynamic from "next/dynamic";
import type { HistoryPoint } from "@/lib/api";

interface LazyRateChartProps {
  series: HistoryPoint[];
  from: string;
  to: string;
  height?: number;
  positive?: boolean;
  averageRate?: number | null;
}

const DynamicRateChart = dynamic(
  () => import("@/components/rate-chart").then((mod) => mod.RateChart),
  {
    ssr: false,
    loading: () => (
      <div className="h-[270px] w-full animate-pulse rounded-xl bg-[var(--surface-muted)]" />
    ),
  }
);

export function LazyRateChart(props: LazyRateChartProps) {
  return <DynamicRateChart {...props} />;
}
