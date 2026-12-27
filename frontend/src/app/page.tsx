"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Check,
  Clock,
  Copy,
  GitCompareArrows,
  Globe2,
  ShieldCheck,
  Star,
  Table2,
  Zap,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  currencyFlag,
  formatMoney,
  formatRate,
  POPULAR_CURRENCIES,
  POPULAR_PAIRS,
} from "@/lib/currencies";
import { motion } from "framer-motion";
import { CurrencySelect } from "@/components/currency-select";
import { LazyRateChart } from "@/components/lazy-rate-chart";
import {
  RevealSection,
  StaggerGrid,
  StaggerItem,
  ValueSwap,
} from "@/components/motion";
import { useToast } from "@/components/toast";

export default function DashboardPage() {
  const { showToast } = useToast();
  const [from, setFrom] = useState("INR");
  const [to, setTo] = useState("USD");
  const [amountStr, setAmountStr] = useState("10000");
  const [copied, setCopied] = useState(false);
  const [swapCount, setSwapCount] = useState(0);

  const currenciesQuery = useQuery({
    queryKey: ["currencies"],
    queryFn: api.currencies,
    staleTime: 6 * 60 * 60 * 1000,
  });

  const matrixQuery = useQuery({
    queryKey: ["matrix", from],
    queryFn: () => api.matrix(from),
    staleTime: 5 * 60 * 1000,
  });

  const chartQuery = useQuery({
    queryKey: ["history", from, to, "1M"],
    queryFn: () => api.history(from, to, "1M"),
    retry: false,
  });

  const currencies = currenciesQuery.data?.currencies || [];
  const rate = matrixQuery.data?.rates?.[to] ?? (from === to ? 1 : null);
  const amount = Number(amountStr);
  const validAmount = Number.isFinite(amount) && amount > 0;
  const converted = validAmount && rate !== null ? amount * rate : null;

  const marketOverview = useMemo(() => {
    const rates = matrixQuery.data?.rates || {};
    return POPULAR_CURRENCIES.filter((c) => c !== from && typeof rates[c] === "number")
      .slice(0, 6)
      .map((code) => ({
        code,
        name: currencies.find((c) => c.code === code)?.name || code,
        rate: rates[code],
      }));
  }, [matrixQuery.data, currencies, from]);

  const handleCopy = async () => {
    if (converted === null) return;
    const text = `${converted.toFixed(4)} ${to}`;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    showToast(`Copied ${text}`);
    setTimeout(() => setCopied(false), 1800);
  };

  const positiveTrend = (chartQuery.data?.stats?.change_percent ?? 0) >= 0;

  return (
    <div>
      {/* Full-bleed Deep Navy Fintech Hero */}
      <section className="rr-hero-band">
        <div className="rr-hero-grid" aria-hidden="true" />
        <div className="rr-hero-accent" aria-hidden="true" />

        <div className="relative mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
            {/* Left Copy */}
            <div className="animate-fade-in-up space-y-6 lg:col-span-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <span>Real mid-market rates • {currenciesQuery.data?.count || "166"} currencies</span>
              </div>

              <h1 className="text-3xl font-bold leading-[1.12] tracking-tight text-white sm:text-5xl">
                Global exchange rates,{" "}
                <span className="text-emerald-400">built for clarity.</span>
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-slate-300 sm:text-lg">
                Convert instantly with zero redundant lookups, inspect verified ECB historical trends up to 5 years, compare currencies side by side, and track target alerts.
              </p>

              <div className="flex flex-wrap gap-3 pt-1">
                <Link
                  href="/rates"
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-[#061326] shadow-lg shadow-emerald-950/30 transition hover:bg-emerald-400"
                >
                  <span>Explore Live Rates</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/charts"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10"
                >
                  <BarChart3 className="h-4 w-4" />
                  <span>Historical Charts</span>
                </Link>
              </div>

              {/* Trust Strip */}
              <div className="grid grid-cols-3 gap-4 border-t border-white/10 pt-6 text-xs text-slate-300">
                <div className="flex items-start gap-2">
                  <Zap className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <div>
                    <p className="font-semibold text-white">Sub-5ms</p>
                    <p className="text-slate-400">Cached matrices</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Globe2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <div>
                    <p className="font-semibold text-white">{currenciesQuery.data?.count || "166"}+</p>
                    <p className="text-slate-400">World currencies</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                  <div>
                    <p className="font-semibold text-white">Verified ECB</p>
                    <p className="text-slate-400">Real timestamps</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Elevated Converter Card */}
            <div className="animate-fade-in-up lg:col-span-6">
              <div className="rr-hero-converter p-6 sm:p-7">
                <div className="mb-5 flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold text-[var(--text-strong)]">
                      Instant Currency Converter
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {matrixQuery.data
                        ? `Mid-market via ${matrixQuery.data.provider}`
                        : "Fetching live mid-market matrix..."}
                    </p>
                  </div>
                  {matrixQuery.data && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      {matrixQuery.data.cached ? "Cached" : "Live"}
                    </span>
                  )}
                </div>

                <div className="space-y-4">
                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="text-xs font-medium text-[var(--text-muted)]">
                        Amount to convert
                      </label>
                      <div className="flex gap-1.5">
                        {[1000, 10000, 50000].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setAmountStr(String(preset))}
                            className={`rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold transition ${
                              Number(amountStr) === preset
                                ? "bg-[#0B1F3A] text-white dark:bg-emerald-600"
                                : "bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                            }`}
                          >
                            {preset >= 1000 ? `${preset / 1000}k` : preset}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={amountStr}
                        onChange={(e) => setAmountStr(e.target.value)}
                        className="rr-input h-12 w-full pl-4 pr-16 font-mono text-xl font-bold tabular-nums"
                        placeholder="10000"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded-md bg-[var(--surface-muted)] px-2 py-1 font-mono text-xs font-semibold text-[var(--text-muted)]">
                        {from}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2.5">
                    <CurrencySelect
                      label="From"
                      value={from}
                      currencies={currencies}
                      onChange={setFrom}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setFrom(to);
                        setTo(from);
                        setSwapCount((c) => c + 1);
                      }}
                      aria-label="Swap currencies"
                      className="rr-btn-secondary flex h-11 w-11 items-center justify-center rounded-full active:scale-95"
                    >
                      <motion.span
                        animate={{ rotate: swapCount * 180 }}
                        transition={{ type: "spring", stiffness: 360, damping: 24 }}
                        className="inline-flex"
                      >
                        <ArrowLeftRight className="h-4 w-4" />
                      </motion.span>
                    </button>
                    <CurrencySelect
                      label="To"
                      value={to}
                      currencies={currencies}
                      onChange={setTo}
                    />
                  </div>

                  <div className="rr-muted-panel p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[var(--text-muted)]">
                          {validAmount ? `${formatMoney(amount, 2)} ${from} equals` : "Enter a positive amount"}
                        </p>
                        <p className="mt-1 truncate font-mono text-3xl font-bold tracking-tight tabular-nums text-[var(--text-strong)]">
                          <ValueSwap valueKey={`${from}-${to}-${converted !== null ? converted.toFixed(4) : "none"}`}>
                            {converted !== null ? formatMoney(converted, 4) : "—"}
                          </ValueSwap>{" "}
                          <span className="text-lg font-semibold text-[var(--text-muted)]">{to}</span>
                        </p>
                      </div>
                      {converted !== null && (
                        <button
                          type="button"
                          onClick={handleCopy}
                          className="rr-btn-secondary flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs"
                        >
                          {copied ? <Check className="h-3.5 w-3.5 text-positive" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copied ? "Copied" : "Copy"}</span>
                        </button>
                      )}
                    </div>

                    {rate !== null && (
                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        <span>
                          1 {from} = <strong className="text-[var(--text-strong)]">{formatRate(rate, 6)}</strong> {to}
                        </span>
                        <span>
                          1 {to} = {formatRate(1 / rate, 4)} {from}
                        </span>
                      </div>
                    )}
                  </div>

                  <Link
                    href={`/convert?from=${from}&to=${to}&amount=${amountStr || "1000"}`}
                    className="rr-btn-primary flex h-11 w-full items-center justify-center gap-2 text-sm"
                  >
                    <span>Open Advanced Converter &amp; History</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Body */}
      <div className="mx-auto max-w-7xl space-y-10 px-4 py-10 sm:px-6 lg:px-8">
        {/* Market Overview Cards */}
        <RevealSection className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold tracking-tight text-[var(--text-strong)]">
                Live Market Rates vs {from}
              </h2>
              {matrixQuery.data && (
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  <Clock className="h-3.5 w-3.5" />
                  <span>Updated {matrixQuery.data.updated_at}</span>
                </p>
              )}
            </div>
            <Link
              href={`/rates?base=${from}`}
              prefetch
              className="inline-flex items-center gap-1 text-sm font-semibold text-[#0B1F3A] hover:underline dark:text-emerald-400"
            >
              <span>All {currenciesQuery.data?.count || "166"} currencies</span>
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>

          <StaggerGrid className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {marketOverview.length === 0
              ? Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="rr-card h-24 animate-pulse bg-[var(--surface-muted)]" />
                ))
              : marketOverview.map((item) => {
                  const selected = to === item.code;
                  return (
                    <StaggerItem key={item.code}>
                      <button
                        type="button"
                        onClick={() => setTo(item.code)}
                        className={`rr-card rr-card-interactive h-full w-full p-4 text-left active:scale-[0.98] ${
                          selected
                            ? "border-[#0B1F3A] ring-2 ring-[#0B1F3A]/15 dark:border-emerald-500 dark:ring-emerald-500/20"
                            : ""
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-lg leading-none" aria-hidden="true">
                            {currencyFlag(item.code)}
                          </span>
                          <span className="font-mono text-xs font-bold text-[var(--text-muted)]">
                            {item.code}
                          </span>
                        </div>
                        <p className="mt-3 font-mono text-lg font-bold tracking-tight tabular-nums text-[var(--text-strong)]">
                          {formatRate(item.rate, 4)}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-[var(--text-muted)]">
                          {item.name}
                        </p>
                      </button>
                    </StaggerItem>
                  );
                })}
          </StaggerGrid>
        </RevealSection>

        {/* Chart + Popular Pairs Bento */}
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="rr-card p-6 lg:col-span-8">
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-lg leading-none">{currencyFlag(from)}</span>
                  <h2 className="text-base font-bold text-[var(--text-strong)]">
                    {from} / {to} — 30-Day Trend
                  </h2>
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  {chartQuery.data
                    ? `${chartQuery.data.start_date} to ${chartQuery.data.end_date} • Dotted line shows period average`
                    : "Verified ECB reference rates via Frankfurter"}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {typeof chartQuery.data?.stats?.change_percent === "number" && (
                  <span
                    className={`rounded-full px-3 py-1 font-mono text-xs font-bold tabular-nums ${
                      positiveTrend
                        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                        : "bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                    }`}
                  >
                    {positiveTrend ? "+" : ""}
                    {chartQuery.data.stats.change_percent}%
                  </span>
                )}
                <Link
                  href={`/charts?from=${from}&to=${to}`}
                  className="rr-btn-secondary inline-flex items-center gap-1 px-3 py-1.5 text-xs"
                >
                  <span>Full chart</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {chartQuery.data?.stats && (
              <div className="mb-4 grid grid-cols-3 gap-3">
                <div className="rr-muted-panel px-3.5 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">30D Low</p>
                  <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[var(--text-strong)]">
                    {formatRate(chartQuery.data.stats.min, 5)}
                  </p>
                </div>
                <div className="rr-muted-panel px-3.5 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">30D Avg</p>
                  <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[var(--text-strong)]">
                    {formatRate(chartQuery.data.stats.average, 5)}
                  </p>
                </div>
                <div className="rr-muted-panel px-3.5 py-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">30D High</p>
                  <p className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[var(--text-strong)]">
                    {formatRate(chartQuery.data.stats.max, 5)}
                  </p>
                </div>
              </div>
            )}

            {chartQuery.isLoading ? (
              <div className="h-[270px] animate-pulse rounded-xl bg-[var(--surface-muted)]" />
            ) : chartQuery.isError ? (
              <div className="rr-muted-panel flex h-[270px] items-center justify-center p-6 text-center text-sm text-[var(--text-muted)]">
                Historical ECB time-series data is not available for {from}/{to}. Live rates remain active.
              </div>
            ) : chartQuery.data ? (
              <LazyRateChart
                series={chartQuery.data.series}
                from={from}
                to={to}
                height={270}
                positive={positiveTrend}
                averageRate={chartQuery.data.stats?.average}
              />
            ) : null}
          </section>

          {/* Popular Pairs Column */}
          <section className="rr-card flex flex-col p-6 lg:col-span-4">
            <h2 className="text-base font-bold text-[var(--text-strong)]">Popular Pairs</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Jump directly to common conversions
            </p>
            <div className="mt-4 flex flex-1 flex-col gap-2">
              {POPULAR_PAIRS.map((p) => (
                <Link
                  key={`${p.from}-${p.to}`}
                  href={`/convert?from=${p.from}&to=${p.to}&amount=1000`}
                  className="rr-muted-panel group flex items-center justify-between px-3.5 py-3 text-sm font-semibold transition hover:border-[#0B1F3A] dark:hover:border-emerald-500"
                >
                  <span className="flex items-center gap-2">
                    <span className="text-base">{currencyFlag(p.from)}</span>
                    <span>
                      {p.from} <span className="text-[var(--text-muted)]">→</span> {p.to}
                    </span>
                  </span>
                  <ArrowRight className="h-4 w-4 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--text-strong)]" />
                </Link>
              ))}
            </div>
          </section>
        </div>

        {/* Platform Capabilities Bento */}
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            {
              href: "/rates",
              title: "Live Rate Table",
              desc: "Search, sort, paginate, and export 160+ rates as CSV.",
              icon: Table2,
            },
            {
              href: "/charts",
              title: "5Y Historical Charts",
              desc: "Explore 1D to 5Y verified ECB reference trends.",
              icon: BarChart3,
            },
            {
              href: "/compare",
              title: "Multi-Currency Compare",
              desc: "Compare 2–5 currencies on an indexed performance curve.",
              icon: GitCompareArrows,
            },
            {
              href: "/watchlist",
              title: "Watchlist & Alerts",
              desc: "Save favorite pairs and track target exchange rates.",
              icon: Star,
            },
          ].map((tool) => {
            const Icon = tool.icon;
            return (
              <Link
                key={tool.href}
                href={tool.href}
                className="rr-card rr-card-interactive group flex flex-col justify-between p-5"
              >
                <div>
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#0B1F3A]/5 text-[#0B1F3A] transition-colors group-hover:bg-[#0B1F3A] group-hover:text-white dark:bg-emerald-950/60 dark:text-emerald-400 dark:group-hover:bg-emerald-600 dark:group-hover:text-white">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="text-sm font-bold text-[var(--text-strong)]">{tool.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">
                    {tool.desc}
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#0B1F3A] dark:text-emerald-400">
                  Open <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            );
          })}
        </section>
      </div>
    </div>
  );
}
