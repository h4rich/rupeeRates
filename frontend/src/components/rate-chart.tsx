"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { HistoryPoint } from "@/lib/api";
import { formatRate, formatShortDate } from "@/lib/currencies";

interface RateChartProps {
  series: HistoryPoint[];
  from: string;
  to: string;
  height?: number;
  positive?: boolean;
  averageRate?: number | null;
}

export function RateChart({
  series,
  from,
  to,
  height = 290,
  positive = true,
  averageRate = null,
}: RateChartProps) {
  const stroke = positive ? "#059669" : "#DC2626";
  const gradientId = positive ? "rrPosGrad" : "rrNegGrad";

  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={series} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={0.22} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
          <XAxis
            dataKey="date"
            tickFormatter={formatShortDate}
            tick={{ fontSize: 11, fill: "var(--text-muted)" }}
            axisLine={false}
            tickLine={false}
            minTickGap={30}
          />
          <YAxis
            domain={["auto", "auto"]}
            tickFormatter={(v) => formatRate(Number(v), 4)}
            tick={{ fontSize: 11, fill: "var(--text-muted)" }}
            axisLine={false}
            tickLine={false}
            width={74}
          />
          {typeof averageRate === "number" && (
            <ReferenceLine
              y={averageRate}
              stroke="#64748B"
              strokeDasharray="4 4"
              strokeOpacity={0.65}
            />
          )}
          <Tooltip
            cursor={{ stroke: "#94A3B8", strokeWidth: 1, strokeDasharray: "3 3" }}
            contentStyle={{
              backgroundColor: "#061326",
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: "10px",
              boxShadow: "0 12px 30px rgba(0,0,0,0.3)",
              color: "#ffffff",
              fontSize: "12px",
              padding: "10px 12px",
            }}
            labelStyle={{ color: "#94A3B8", marginBottom: 4, fontSize: "11px" }}
            formatter={(val: number) => [
              `${formatRate(val, 6)} ${to}`,
              `1 ${from} equals`,
            ]}
          />
          <Area
            type="monotone"
            dataKey="rate"
            stroke={stroke}
            strokeWidth={2.25}
            fill={`url(#${gradientId})`}
            activeDot={{ r: 5, fill: stroke, stroke: "#ffffff", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
