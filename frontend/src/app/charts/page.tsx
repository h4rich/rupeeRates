"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight } from "lucide-react";
import { api } from "@/lib/api";
import { formatRate } from "@/lib/currencies";
import { CurrencySelect } from "@/components/currency-select";
import { LazyRateChart } from "@/components/lazy-rate-chart";

const RANGES = ["1D", "7D", "1M", "3M", "6M", "1Y", "5Y"] as const;

function ChartsWorkspace() {
  const params = useSearchParams();
  const [from, setFrom] = useState((params.get("from") || "INR").toUpperCase());
  const [to, setTo] = useState((params.get("to") || "USD").toUpperCase());
  const [range, setRange] = useState<string>("1M");

  useEffect(() => {
    const f = params.get("from");
    const t = params.get("to");
    if (f) setFrom(f.toUpperCase());
    if (t) setTo(t.toUpperCase());
  }, [params]);

  const currenciesQuery = useQuery({
    queryKey: ["currencies"],
    queryFn: api.currencies,
    staleTime: 6 * 60 * 60 * 1000,
  });

  const historyQuery = useQuery({
    queryKey: ["history", from, to, range],
    queryFn: () => api.history(from, to, range),
    retry: false,
  });

  const currencies = currenciesQuery.data?.currencies || [];
  const stats = historyQuery.data?.stats;
  const positive = (stats?.change_percent ?? 0) >= 0;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="rr-page-banner p-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-positive">
          Historical Analytics
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--text-strong)] sm:text-3xl">
          Historical Currency Charts
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Verified daily European Central Bank (ECB) reference rates via Frankfurter.
        </p>
      </div>

      <section className="rr-card p-5 space-y-5">
        <div className="grid gap-4 md:grid-cols-12 md:items-end">
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2 md:col-span-6">
            <CurrencySelect label="From" value={from} currencies={currencies} onChange={setFrom} />
            <button
              type="button"
              onClick={() => {
                setFrom(to);
                setTo(from);
              }}
              aria-label="Swap currencies"
              className="rr-btn-secondary flex h-11 w-11 items-center justify-center"
            >
              <ArrowLeftRight className="h-4 w-4" />
            </button>
            <CurrencySelect label="To" value={to} currencies={currencies} onChange={setTo} />
          </div>

          <div className="flex flex-wrap gap-1 md:col-span-6 md:justify-end">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`rounded-md border px-3 py-2 font-mono text-xs font-semibold ${
                  range === r
                    ? "border-[#0B1F3A] bg-[#0B1F3A] text-white dark:border-emerald-500 dark:bg-emerald-600"
                    : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {stats && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rr-muted-panel p-3">
              <p className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">High</p>
              <p className="mt-1 font-mono text-sm font-bold tabular-nums">{formatRate(stats.max, 6)}</p>
            </div>
            <div className="rr-muted-panel p-3">
              <p className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">Low</p>
              <p className="mt-1 font-mono text-sm font-bold tabular-nums">{formatRate(stats.min, 6)}</p>
            </div>
            <div className="rr-muted-panel p-3">
              <p className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">Average</p>
              <p className="mt-1 font-mono text-sm font-bold tabular-nums">{formatRate(stats.average, 6)}</p>
            </div>
            <div className="rr-muted-panel p-3">
              <p className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">Latest</p>
              <p className="mt-1 font-mono text-sm font-bold tabular-nums">{formatRate(stats.latest, 6)}</p>
            </div>
            <div className="rr-muted-panel p-3">
              <p className="text-[11px] uppercase tracking-wide text-[var(--text-muted)]">Change ({range})</p>
              <p
                className={`mt-1 font-mono text-sm font-bold tabular-nums ${
                  positive ? "text-positive" : "text-negative"
                }`}
              >
                {stats.change_percent !== null ? `${positive ? "+" : ""}${stats.change_percent}%` : "—"}
              </p>
            </div>
          </div>
        )}

        {historyQuery.isLoading ? (
          <div className="h-[340px] animate-pulse rounded-lg bg-[var(--surface-muted)]" />
        ) : historyQuery.isError ? (
          <div className="rr-muted-panel flex h-[340px] items-center justify-center p-6 text-center text-sm text-[var(--text-muted)]">
            {(historyQuery.error as Error).message}
          </div>
        ) : historyQuery.data ? (
          <>
            <LazyRateChart
              series={historyQuery.data.series}
              from={from}
              to={to}
              height={340}
              positive={positive}
              averageRate={stats?.average}
            />
            <p className="text-xs text-[var(--text-muted)]">
              Period: {historyQuery.data.start_date} to {historyQuery.data.end_date} •{" "}
              {historyQuery.data.series.length} observations • Source: {historyQuery.data.provider}
            </p>
          </>
        ) : null}
      </section>
    </div>
  );
}

export default function ChartsPage() {
  return (
    <Suspense fallback={<div className="rr-card h-96 animate-pulse" />}>
      <ChartsWorkspace />
    </Suspense>
  );
}
