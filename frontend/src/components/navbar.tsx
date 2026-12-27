"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeftRight,
  BarChart3,
  GitCompareArrows,
  Home,
  Info,
  Menu,
  Moon,
  Star,
  Sun,
  Table2,
  X,
} from "lucide-react";
import { useState } from "react";
import { EASE_OUT_EXPO } from "@/components/motion";
import { useTheme } from "@/components/providers";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: Home },
  { href: "/convert", label: "Convert", icon: ArrowLeftRight },
  { href: "/rates", label: "Live Rates", icon: Table2 },
  { href: "/charts", label: "Charts", icon: BarChart3 },
  { href: "/compare", label: "Compare", icon: GitCompareArrows },
  { href: "/watchlist", label: "Watchlist", icon: Star },
  { href: "/about", label: "About", icon: Info },
];

export function Navbar() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--surface)]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/" prefetch className="group flex shrink-0 items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0B1F3A] text-sm font-bold text-white shadow-sm transition-transform duration-150 group-hover:scale-105 group-active:scale-95 dark:bg-emerald-600">
            ₹
          </div>
          <div className="flex flex-col leading-none">
            <span className="text-[15px] font-bold tracking-tight text-[var(--text-strong)]">
              RupeeRates
            </span>
            <span className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[var(--text-muted)]">
              FX Platform
            </span>
          </div>
        </Link>

        <nav
          className="hidden items-center gap-0.5 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] p-1 lg:flex"
          aria-label="Primary"
        >
          {NAV_ITEMS.map((item) => {
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                className={`relative rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors duration-150 ${
                  active
                    ? "text-[var(--text-strong)] dark:text-white"
                    : "text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="active-nav-pill"
                    transition={{ type: "spring", stiffness: 460, damping: 36 }}
                    className="absolute inset-0 -z-0 rounded-full bg-[var(--surface)] shadow-sm ring-1 ring-black/5 dark:bg-[#0B1F3A] dark:ring-white/10"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <Link
            href="/rates"
            prefetch
            className="hidden items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97] sm:inline-flex dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Live Rates
          </Link>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] transition-all duration-150 hover:border-[#94a3b8] hover:text-[var(--text-strong)] active:scale-95"
          >
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle navigation menu"
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] transition-transform active:scale-95 lg:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {mobileOpen && (
          <motion.nav
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
            className="border-t border-[var(--border)] bg-[var(--surface)] px-4 py-3 lg:hidden"
            aria-label="Mobile"
          >
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active =
                  item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors active:scale-[0.98] ${
                      active
                        ? "bg-[#0B1F3A] text-white dark:bg-emerald-600/20 dark:text-emerald-300"
                        : "text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text-strong)]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
