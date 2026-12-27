"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpDown, Download, Search } from "lucide-react";
import { api } from "@/lib/api";
import { currencyFlag, formatRate } from "@/lib/currencies";
import { CurrencySelect } from "@/components/currency-select";

function RatesTableView() {
  const params = useSearchParams();
  const [base, setBase] = useState((params.get("base") || "INR").toUpperCase());
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sort, setSort] = useState<"code" | "name" | "rate" | "change">("code");
  const [order, setOrder] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const currenciesQuery = useQuery({
    queryKey: ["currencies"],
    queryFn: api.currencies,
    staleTime: 6 * 60 * 60 * 1000,
  });

  const tableQuery = useQuery({
    queryKey: ["ratesTable", base, debouncedSearch, sort, order, page],
    queryFn: () =>
      api.ratesTable({ base, search: debouncedSearch, sort, order, page, limit: 25 }),
  });

  const toggleSort = (col: "code" | "name" | "rate" | "change") => {
    if (sort === col) {
      setOrder((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSort(col);
      setOrder("asc");
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="rr-page-banner flex flex-col justify-between gap-4 p-6 sm:flex-row sm:items-end">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-positive">
            Global Markets
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--text-strong)] sm:text-3xl">
            Live Exchange Rates
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {tableQuery.data
              ? `${tableQuery.data.total} currencies vs ${base} • Updated ${tableQuery.data.updated_at} (${tableQuery.data.provider})`
              : "Search, sort, and export mid-market rates."}
          </p>
        </div>

        <a
          href={api.exportCsvUrl(base)}
          className="rr-btn-secondary inline-flex items-center justify-center gap-2 px-3.5 py-2 text-sm"
        >
          <Download className="h-4 w-4" />
          <span>Export CSV</span>
        </a>
      </div>

      <section className="rr-card p-5">
        <div className="mb-4 grid gap-3 sm:grid-cols-12 sm:items-end">
          <div className="sm:col-span-4">
            <CurrencySelect
              label="Base Currency"
              value={base}
              currencies={currenciesQuery.data?.currencies || []}
              onChange={(code) => {
                setBase(code);
                setPage(1);
              }}
            />
          </div>
          <div className="sm:col-span-8">
            <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">
              Search Currency
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Filter by code or name (e.g. USD, Euro, Yen)..."
                className="rr-input h-11 w-full pl-9 pr-3 text-sm"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border)] text-xs uppercase tracking-wide text-[var(--text-muted)]">
              <tr>
                <th className="py-3 pr-4">
                  <button
                    type="button"
                    onClick={() => toggleSort("code")}
                    className="inline-flex items-center gap-1 hover:text-[var(--text)]"
                  >
                    Code <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3 pr-4">
                  <button
                    type="button"
                    onClick={() => toggleSort("name")}
                    className="inline-flex items-center gap-1 hover:text-[var(--text)]"
                  >
                    Currency <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3 pr-4 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort("rate")}
                    className="inline-flex items-center gap-1 hover:text-[var(--text)]"
                  >
                    1 {base} = <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="hidden py-3 pr-4 text-right sm:table-cell">Inverse</th>
                <th className="py-3 pr-4 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort("change")}
                    className="inline-flex items-center gap-1 hover:text-[var(--text)]"
                  >
                    1D Change <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {tableQuery.isLoading
                ? Array.from({ length: 10 }).map((_, i) => (
                    <tr key={i}>
                      <td colSpan={6} className="py-3">
                        <div className="h-5 animate-pulse rounded bg-[var(--surface-muted)]" />
                      </td>
                    </tr>
                  ))
                : tableQuery.data?.rates.map((row) => (
                    <tr key={row.code} className="hover:bg-[var(--surface-muted)]">
                      <td className="py-3 pr-4 font-mono font-semibold">
                        <span className="mr-2" aria-hidden="true">
                          {currencyFlag(row.code)}
                        </span>
                        {row.code}
                      </td>
                      <td className="py-3 pr-4 text-[var(--text-muted)]">{row.name}</td>
                      <td className="py-3 pr-4 text-right font-mono font-semibold tabular-nums">
                        {formatRate(row.rate, 6)}
                      </td>
                      <td className="hidden py-3 pr-4 text-right font-mono text-xs tabular-nums text-[var(--text-muted)] sm:table-cell">
                        {formatRate(row.inverse_rate, 4)}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-xs tabular-nums">
                        {row.change_percent === null ? (
                          <span className="text-[var(--text-muted)]">—</span>
                        ) : (
                          <span
                            className={
                              row.change_percent >= 0 ? "text-positive font-semibold" : "text-negative font-semibold"
                            }
                          >
                            {row.change_percent >= 0 ? "+" : ""}
                            {row.change_percent}%
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-2 text-xs font-medium">
                          <Link
                            href={`/convert?from=${base}&to=${row.code}&amount=1000`}
                            className="text-[#0B1F3A] hover:underline dark:text-emerald-400"
                          >
                            Convert
                          </Link>
                          {row.has_history && (
                            <Link
                              href={`/charts?from=${base}&to=${row.code}`}
                              className="text-[var(--text-muted)] hover:text-[var(--text)] hover:underline"
                            >
                              Chart
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>

        {tableQuery.data && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-4 text-xs text-[var(--text-muted)]">
            <span>
              Page <strong className="text-[var(--text)]">{tableQuery.data.page}</strong> of{" "}
              <strong className="text-[var(--text)]">{tableQuery.data.total_pages}</strong>
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rr-btn-secondary px-3 py-1.5 text-xs disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= tableQuery.data.total_pages}
                onClick={() => setPage((p) => p + 1)}
                className="rr-btn-secondary px-3 py-1.5 text-xs disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default function RatesPage() {
  return (
    <Suspense fallback={<div className="rr-card h-96 animate-pulse" />}>
      <RatesTableView />
    </Suspense>
  );
}
