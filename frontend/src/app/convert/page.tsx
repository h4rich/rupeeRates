"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Check, Copy, Share2, Star, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { currencyFlag, formatMoney, formatRate } from "@/lib/currencies";
import { motion } from "framer-motion";
import { CurrencySelect } from "@/components/currency-select";
import { ValueSwap } from "@/components/motion";
import { useToast } from "@/components/toast";

function ConvertWorkspace() {
  const params = useSearchParams();
  const qc = useQueryClient();
  const { showToast } = useToast();

  const [from, setFrom] = useState((params.get("from") || "INR").toUpperCase());
  const [to, setTo] = useState((params.get("to") || "USD").toUpperCase());
  const [amountStr, setAmountStr] = useState(params.get("amount") || "1000");
  const [precision, setPrecision] = useState(4);
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [swapCount, setSwapCount] = useState(0);

  useEffect(() => {
    const f = params.get("from");
    const t = params.get("to");
    const a = params.get("amount");
    if (f) setFrom(f.toUpperCase());
    if (t) setTo(t.toUpperCase());
    if (a) setAmountStr(a);
  }, [params]);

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

  const historyQuery = useQuery({
    queryKey: ["conversionHistory"],
    queryFn: api.conversionHistory,
  });

  const saveMutation = useMutation({
    mutationFn: ({ f, t, a }: { f: string; t: string; a: number }) => api.convert(f, t, a, true),
    onSuccess: () => {
      setErrorMsg("");
      qc.invalidateQueries({ queryKey: ["conversionHistory"] });
    },
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const favMutation = useMutation({
    mutationFn: () => api.addFavourite(from, to),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["favourites"] }),
    onError: (err: Error) => setErrorMsg(err.message),
  });

  const clearMutation = useMutation({
    mutationFn: api.clearHistory,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["conversionHistory"] }),
  });

  const currencies = currenciesQuery.data?.currencies || [];
  const rate = matrixQuery.data?.rates?.[to] ?? (from === to ? 1 : null);
  const amount = Number(amountStr);
  const validAmount = Number.isFinite(amount) && amount > 0;
  const converted = validAmount && rate !== null ? amount * rate : null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validAmount) {
      setErrorMsg("Amount must be a positive number greater than zero.");
      return;
    }
    saveMutation.mutate({ f: from, t: to, a: amount });
  };

  const handleCopy = async () => {
    if (converted === null) return;
    const text = `${converted.toFixed(precision)} ${to}`;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    showToast(`Copied ${text}`);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleShare = async () => {
    const url = `${window.location.origin}/convert?from=${from}&to=${to}&amount=${encodeURIComponent(amountStr)}`;
    await navigator.clipboard.writeText(url);
    setShared(true);
    showToast("Shareable conversion link copied");
    setTimeout(() => setShared(false), 1800);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="rr-page-banner p-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-positive">
          Instant Conversion Engine
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--text-strong)] sm:text-3xl">
          Currency Converter
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Instant conversion across {currenciesQuery.data?.count || "160+"} currencies using cached live matrix rates.
        </p>
      </div>

      <section className="rr-card p-6">
        <form onSubmit={handleSave} className="space-y-5">
          <div className="grid gap-4 md:grid-cols-12 md:items-end">
            <div className="md:col-span-4">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">
                Amount ({from})
              </label>
              <input
                type="number"
                step="any"
                value={amountStr}
                onChange={(e) => {
                  setErrorMsg("");
                  setAmountStr(e.target.value);
                }}
                className="rr-input h-11 w-full px-3 font-mono text-lg font-semibold tabular-nums"
                placeholder="1000"
              />
            </div>

            <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2 md:col-span-6">
              <CurrencySelect label="From" value={from} currencies={currencies} onChange={setFrom} />
              <button
                type="button"
                onClick={() => {
                  setFrom(to);
                  setTo(from);
                  setSwapCount((c) => c + 1);
                }}
                aria-label="Swap currencies"
                className="rr-btn-secondary flex h-11 w-11 items-center justify-center active:scale-95"
              >
                <motion.span
                  animate={{ rotate: swapCount * 180 }}
                  transition={{ type: "spring", stiffness: 360, damping: 24 }}
                  className="inline-flex"
                >
                  <ArrowLeftRight className="h-4 w-4" />
                </motion.span>
              </button>
              <CurrencySelect label="To" value={to} currencies={currencies} onChange={setTo} />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">
                Precision
              </label>
              <select
                value={precision}
                onChange={(e) => setPrecision(Number(e.target.value))}
                className="rr-input h-11 w-full px-3 text-sm"
              >
                <option value={2}>2 decimals</option>
                <option value={4}>4 decimals</option>
                <option value={6}>6 decimals</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {[100, 1000, 5000, 10000, 50000, 100000].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setAmountStr(String(v))}
                className={`rounded-md border px-2.5 py-1 font-mono text-xs font-medium tabular-nums ${
                  Number(amountStr) === v
                    ? "border-[#0B1F3A] bg-[#0B1F3A] text-white dark:border-emerald-500 dark:bg-emerald-600"
                    : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text)]"
                }`}
              >
                {v.toLocaleString("en-IN")}
              </button>
            ))}
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <div className="rr-muted-panel p-5">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <p className="text-sm text-[var(--text-muted)]">
                  {currencyFlag(from)} {validAmount ? formatMoney(amount, 2) : "0.00"} {from} =
                </p>
                <p className="mt-1 font-mono text-3xl font-bold tabular-nums text-[var(--text)]">
                  <ValueSwap valueKey={`${from}-${to}-${converted !== null ? converted.toFixed(precision) : "none"}`}>
                    {converted !== null ? `${currencyFlag(to)} ${formatMoney(converted, precision)} ${to}` : "—"}
                  </ValueSwap>
                </p>
                {rate !== null && matrixQuery.data && (
                  <p className="mt-2 font-mono text-xs tabular-nums text-[var(--text-muted)]">
                    1 {from} = {formatRate(rate, precision)} {to} • 1 {to} = {formatRate(1 / rate, precision)} {from} • {matrixQuery.data.provider} • Updated {matrixQuery.data.updated_at}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="submit"
                  disabled={saveMutation.isPending || !validAmount}
                  className="rr-btn-primary px-4 py-2 text-sm disabled:opacity-50"
                >
                  {saveMutation.isPending ? "Saving..." : "Save to History"}
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="rr-btn-secondary flex items-center gap-1.5 px-3 py-2 text-sm"
                >
                  {copied ? <Check className="h-4 w-4 text-positive" /> : <Copy className="h-4 w-4" />}
                  <span>{copied ? "Copied" : "Copy"}</span>
                </button>
                <button
                  type="button"
                  onClick={handleShare}
                  className="rr-btn-secondary flex items-center gap-1.5 px-3 py-2 text-sm"
                >
                  <Share2 className="h-4 w-4" />
                  <span>{shared ? "Link Copied" : "Share"}</span>
                </button>
                <button
                  type="button"
                  disabled={from === to || favMutation.isPending}
                  onClick={() => favMutation.mutate()}
                  className="rr-btn-secondary flex items-center gap-1.5 px-3 py-2 text-sm disabled:opacity-50"
                >
                  <Star className="h-4 w-4" />
                  <span>Watchlist</span>
                </button>
              </div>
            </div>
          </div>
        </form>
      </section>

      {/* Conversion History */}
      <section className="rr-card p-5">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text)]">Recent Conversions (Last 20)</h2>
            <p className="text-xs text-[var(--text-muted)]">Click any row to reload it into the converter.</p>
          </div>
          {(historyQuery.data?.history?.length ?? 0) > 0 && (
            <button
              type="button"
              onClick={() => clearMutation.mutate()}
              className="rr-btn-secondary flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>

        {(historyQuery.data?.history?.length ?? 0) === 0 ? (
          <div className="rr-muted-panel p-6 text-center text-sm text-[var(--text-muted)]">
            No saved conversions yet. Click &quot;Save to History&quot; above to record a conversion.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border)] text-xs uppercase tracking-wide text-[var(--text-muted)]">
                <tr>
                  <th className="py-2.5 pr-4">Conversion</th>
                  <th className="py-2.5 pr-4">Rate</th>
                  <th className="py-2.5 pr-4">Provider</th>
                  <th className="py-2.5">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {historyQuery.data?.history.map((item) => (
                  <tr
                    key={item.id}
                    onClick={() => {
                      setFrom(item.from);
                      setTo(item.to);
                      setAmountStr(String(item.amount));
                    }}
                    className="cursor-pointer hover:bg-[var(--surface-muted)]"
                  >
                    <td className="py-2.5 pr-4 font-mono tabular-nums">
                      <strong>{formatMoney(item.amount, 2)}</strong> {item.from} →{" "}
                      <strong className="text-positive">{formatMoney(item.converted_amount, precision)}</strong>{" "}
                      {item.to}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-xs tabular-nums text-[var(--text-muted)]">
                      1 {item.from} = {formatRate(item.rate, 6)} {item.to}
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-[var(--text-muted)]">
                      {item.provider || "Live"}
                    </td>
                    <td className="py-2.5 text-xs text-[var(--text-muted)]">{item.rate_date}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

export default function ConvertPage() {
  return (
    <Suspense fallback={<div className="rr-card h-64 animate-pulse" />}>
      <ConvertWorkspace />
    </Suspense>
  );
}
