import Link from "next/link";

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="rr-page-banner p-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-positive">
          Transparency &amp; Documentation
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--text-strong)] sm:text-3xl">
          About RupeeRates
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Transparent mid-market exchange rate tools built for speed, accuracy, and clarity.
        </p>
      </div>

      <section className="rr-card space-y-3 p-6 text-sm leading-relaxed text-[var(--text)]">
        <h2 className="text-base font-semibold">How Currency Conversion Works</h2>
        <p className="text-[var(--text-muted)]">
          RupeeRates fetches full base-currency rate matrices from our primary provider and caches them in
          Redis / memory with HTTP connection pooling and in-flight request deduplication. Changing the
          conversion amount performs instant local arithmetic against the cached mid-market rate—never
          sending redundant external API requests on every keystroke.
        </p>
        <p className="text-[var(--text-muted)]">
          Mid-market rates are reference rates without retail bank or remittance spreads. Actual execution
          rates offered by payment providers or banks may include conversion fees.
        </p>
      </section>

      <section className="rr-card space-y-3 p-6 text-sm leading-relaxed">
        <h2 className="text-base font-semibold">Data Sources</h2>
        <ul className="list-disc space-y-2 pl-5 text-[var(--text-muted)]">
          <li>
            <strong className="text-[var(--text)]">ExchangeRate-API (open.er-api.com):</strong>{" "}
            Primary live rate matrix covering 160+ world currencies with real UTC update timestamps.
          </li>
          <li>
            <strong className="text-[var(--text)]">Frankfurter API (European Central Bank):</strong>{" "}
            Automatic fallback provider for live rates and verified daily historical time series (1D–5Y)
            for 30+ major currencies. RupeeRates never fabricates missing historical series.
          </li>
        </ul>
      </section>

      <section className="rr-card space-y-3 p-6 text-sm leading-relaxed">
        <h2 className="text-base font-semibold">Privacy Policy</h2>
        <p className="text-[var(--text-muted)]">
          Anonymous visitors can convert currencies, inspect charts, and save local preferences without
          creating an account. If you optionally register an account to sync your watchlist, alerts, and
          preferences across devices, passwords are hashed with salted <code className="font-mono text-xs">scrypt</code>{" "}
          and never stored in plain text. No payment credentials or banking logins are collected.
        </p>
      </section>

      <section className="rr-card space-y-3 p-6 text-sm leading-relaxed">
        <h2 className="text-base font-semibold">Terms and Conditions</h2>
        <p className="text-[var(--text-muted)]">
          RupeeRates is provided for informational and analytical purposes only and does not constitute
          financial, investment, or tax advice. Exchange rates fluctuate continuously and should be
          verified with your financial institution before executing transfers.
        </p>
      </section>

      <div className="flex flex-wrap gap-3">
        <Link href="/convert" className="rr-btn-primary px-4 py-2 text-sm">
          Open Converter
        </Link>
        <Link href="/rates" className="rr-btn-secondary px-4 py-2 text-sm">
          Browse Live Rates
        </Link>
      </div>
    </div>
  );
}
