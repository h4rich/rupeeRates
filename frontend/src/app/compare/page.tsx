"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Plus, X } from "lucide-react";
import { api } from "@/lib/api";
import { currencyFlag, formatRate, formatShortDate } from "@/lib/currencies";
import { CurrencySelect } from "@/components/currency-select";

const LINE_COLORS = ["#0B1F3A", "#059669", "#2563EB", "#D97706", "#DC2626"];

export default function ComparePage() {
  const [base, setBase] = useState("INR");
  const [targets, setTargets] = useState<string[]>(["USD", "EUR", "GBP"]);
  const [addCode, setAddCode] = useState("JPY");
  const [days, setDays] = useState(30);

  const currenciesQuery = useQuery({
    queryKey: ["currencies"],
    queryFn: api.currencies,
    staleTime: 6 * 60 * 60 * 1000,
  });

  const compareQuery = useQuery({
    queryKey: ["compare", base, targets.join(","), days],
    queryFn: () => api.compare(base, targets, days),
    enabled: targets.length > 0,
  });

  const chartData = useMemo(() => {
    const items = compareQuery.data?.items || [];
    const byDate = new Map<string, Record<string, number | string>>();
    for (const item of items) {
      if (!item.history_available) continue;
      for (const pt of item.series) {
        const row = byDate.get(pt.date) || { date: pt.date };
        row[item.code] = pt.indexed ?? 100;
        byDate.set(pt.date, row);
      }
    }
    return Array.from(byDate.values()).sort((a, b) =>
      String(a.date).localeCompare(String(b.date))
    );
  }, [compareQuery.data]);

  const handleAdd = () => {
    if (targets.length >= 5 || addCode === base || targets.includes(addCode)) return;
    setTargets((prev) => [...prev, addCode]);
  };

  const currencies = currenciesQuery.data?.currencies || [];

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="rr-page-banner p-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-positive">
          Relative Performance
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--text-strong)] sm:text-3xl">
          Currency Comparison
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Compare 2–5 currencies side by side with live rates and indexed historical performance (start = 100).
        </p>
      </div>

      <section className="rr-card p-5 space-y-5">
        <div className="grid gap-4 md:grid-cols-12 md:items-end">
          <div className="md:col-span-3">
            <CurrencySelect label="Base Currency" value={base} currencies={currencies} onChange={setBase} />
          </div>
          <div className="flex items-end gap-2 md:col-span-5">
            <div className="flex-1">
              <CurrencySelect label="Add Currency (max 5)" value={addCode} currencies={currencies} onChange={setAddCode} />
            </div>
            <button
              type="button"
              onClick={handleAdd}
              disabled={targets.length >= 5 || targets.includes(addCode) || addCode === base}
              className="rr-btn-primary flex h-11 items-center gap-1.5 px-3 text-sm disabled:opacity-50"
            >
              <Plus className="h-4 w-4" /> Add
            </button>
          </div>
          <div className="flex gap-1 md:col-span-4 md:justify-end">
            {[7, 30, 90, 365].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDays(d)}
                className={`rounded-md border px-3 py-2 font-mono text-xs font-semibold ${
                  days === d
                    ? "border-[#0B1F3A] bg-[#0B1F3A] text-white dark:border-emerald-500 dark:bg-emerald-600"
                    : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)]"
                }`}
              >
                {d === 365 ? "1Y" : `${d}D`}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {targets.map((code, idx) => (
            <span
              key={code}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1 text-xs font-semibold"
            >
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: LINE_COLORS[idx % LINE_COLORS.length] }}
              />
              {currencyFlag(code)} {code}
              {targets.length > 1 && (
                <button
                  type="button"
                  onClick={() => setTargets((prev) => prev.filter((c) => c !== code))}
                  aria-label={`Remove ${code}`}
                  className="ml-1 text-[var(--text-muted)] hover:text-negative"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </span>
          ))}
        </div>

        {compareQuery.isLoading ? (
          <div className="h-[320px] animate-pulse rounded-lg bg-[var(--surface-muted)]" />
        ) : chartData.length > 0 ? (
          <div style={{ width: "100%", height: 320 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatShortDate}
                  tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={28}
                />
                <YAxis
                  domain={["auto", "auto"]}
                  tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0B1F3A",
                    border: "none",
                    borderRadius: "8px",
                    color: "#fff",
                    fontSize: "12px",
                  }}
                />
                <Legend />
                {compareQuery.data?.items
                  .filter((i) => i.history_available)
                  .map((item, idx) => (
                    <Line
                      key={item.code}
                      type="monotone"
                      dataKey={item.code}
                      stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                      strokeWidth={2}
                      dot={false}
                      isAnimationActive={false}
                    />
                  ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="rr-muted-panel p-6 text-center text-sm text-[var(--text-muted)]">
            No ECB historical overlap is available for this selection. Live rates are shown below.
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border)] text-xs uppercase tracking-wide text-[var(--text-muted)]">
              <tr>
                <th className="py-2.5 pr-4">Currency</th>
                <th className="py-2.5 pr-4 text-right">Live Rate (1 {base})</th>
                <th className="py-2.5 pr-4 text-right">Period High</th>
                <th className="py-2.5 pr-4 text-right">Period Low</th>
                <th className="py-2.5 text-right">Change</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {compareQuery.data?.items.map((item) => (
                <tr key={item.code}>
                  <td className="py-2.5 pr-4 font-semibold">
                    {currencyFlag(item.code)} {item.code}{" "}
                    <span className="font-normal text-[var(--text-muted)]">• {item.name}</span>
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono font-semibold tabular-nums">
                    {formatRate(item.rate, 6)}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono text-xs tabular-nums text-[var(--text-muted)]">
                    {formatRate(item.stats?.max, 6)}
                  </td>
                  <td className="py-2.5 pr-4 text-right font-mono text-xs tabular-nums text-[var(--text-muted)]">
                    {formatRate(item.stats?.min, 6)}
                  </td>
                  <td className="py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                    {item.stats?.change_percent !== undefined && item.stats?.change_percent !== null ? (
                      <span className={item.stats.change_percent >= 0 ? "text-positive" : "text-negative"}>
                        {item.stats.change_percent >= 0 ? "+" : ""}
                        {item.stats.change_percent}%
                      </span>
                    ) : (
                      <span className="text-[var(--text-muted)]">N/A</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
