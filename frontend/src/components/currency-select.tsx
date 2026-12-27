"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { CurrencyItem } from "@/lib/api";
import { currencyFlag } from "@/lib/currencies";
import { EASE_OUT_EXPO } from "@/components/motion";

interface CurrencySelectProps {
  label?: string;
  value: string;
  currencies: CurrencyItem[];
  onChange: (code: string) => void;
  disabled?: boolean;
}

export function CurrencySelect({
  label,
  value,
  currencies,
  onChange,
  disabled,
}: CurrencySelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = useMemo(
    () => currencies.find((c) => c.code === value),
    [currencies, value]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return currencies.slice(0, 120);
    return currencies
      .filter((c) => c.code.toLowerCase().includes(q) || c.name.toLowerCase().includes(q))
      .slice(0, 80);
  }, [currencies, query]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 0);
    } else {
      setQuery("");
    }
  }, [open]);

  return (
    <div ref={ref} className="relative min-w-0">
      {label && (
        <label className="mb-1.5 block text-xs font-medium text-[var(--text-muted)]">
          {label}
        </label>
      )}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="rr-input flex h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm active:scale-[0.99] disabled:opacity-60"
      >
        <span className="flex min-w-0 items-center gap-2">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={value}
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.85 }}
              transition={{ duration: 0.14, ease: EASE_OUT_EXPO }}
              className="text-base leading-none"
              aria-hidden="true"
            >
              {currencyFlag(value)}
            </motion.span>
          </AnimatePresence>
          <span className="font-mono text-xs font-semibold text-[var(--text-strong)]">
            {value}
          </span>
          {selected && (
            <span className="truncate text-xs text-[var(--text-muted)]">
              {selected.name}
            </span>
          )}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[var(--text-muted)] transition-transform duration-150 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
            className="absolute left-0 right-0 z-50 mt-1.5 origin-top rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-xl"
          >
            <div className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2">
              <Search className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search code or currency name..."
                className="w-full bg-transparent text-sm text-[var(--text)] outline-none placeholder:text-[var(--text-muted)]"
              />
            </div>
            <ul className="max-h-64 overflow-y-auto py-1" role="listbox">
              {filtered.length === 0 ? (
                <li className="px-3 py-3 text-center text-xs text-[var(--text-muted)]">
                  No currencies match &quot;{query}&quot;
                </li>
              ) : (
                filtered.map((c) => (
                  <li key={c.code}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={c.code === value}
                      onClick={() => {
                        onChange(c.code);
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-[var(--surface-muted)] ${
                        c.code === value ? "bg-[var(--surface-muted)] font-semibold" : ""
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span className="text-base leading-none" aria-hidden="true">
                          {currencyFlag(c.code)}
                        </span>
                        <span className="font-mono text-xs font-semibold">{c.code}</span>
                        <span className="truncate text-xs text-[var(--text-muted)]">
                          {c.name}
                        </span>
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
