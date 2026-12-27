import Link from "next/link";

export function Footer() {
  return (
    <footer className="mt-12 border-t border-[var(--border)] bg-[var(--surface)]">
      <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-4 py-6 text-xs text-[var(--text-muted)] sm:flex-row sm:items-center sm:px-6 lg:px-8">
        <div>
          <span className="font-semibold text-[var(--text)]">RupeeRates</span>{" "}
          — Mid-market reference rates via ExchangeRate-API &amp; Frankfurter (ECB).
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Link href="/convert" className="hover:text-[var(--text)]">
            Converter
          </Link>
          <Link href="/rates" className="hover:text-[var(--text)]">
            Live Rates
          </Link>
          <Link href="/charts" className="hover:text-[var(--text)]">
            Historical Charts
          </Link>
          <Link href="/about" className="hover:text-[var(--text)]">
            About &amp; Legal
          </Link>
        </div>
      </div>
    </footer>
  );
}
