const CURRENCY_COUNTRY_OVERRIDES: Record<string, string> = {
  EUR: "EU",
  USD: "US",
  GBP: "GB",
  INR: "IN",
  JPY: "JP",
  AUD: "AU",
  CAD: "CA",
  CHF: "CH",
  CNY: "CN",
  SGD: "SG",
  AED: "AE",
  SAR: "SA",
  HKD: "HK",
  NZD: "NZ",
  SEK: "SE",
  NOK: "NO",
  DKK: "DK",
  ZAR: "ZA",
  KRW: "KR",
  BRL: "BR",
  MXN: "MX",
  TRY: "TR",
  THB: "TH",
  MYR: "MY",
  IDR: "ID",
  PHP: "PH",
  PLN: "PL",
  CZK: "CZ",
  HUF: "HU",
  ILS: "IL",
  RON: "RO",
  ISK: "IS",
  PKR: "PK",
  BDT: "BD",
  LKR: "LK",
  NPR: "NP",
  QAR: "QA",
  KWD: "KW",
  OMR: "OM",
  BHD: "BH",
  VND: "VN",
  TWD: "TW",
  EGP: "EG",
  NGN: "NG",
  KES: "KE",
};

export function currencyFlag(code: string): string {
  const upper = (code || "").toUpperCase();
  if (upper.length !== 3) return "🌐";
  const region = CURRENCY_COUNTRY_OVERRIDES[upper] || upper.slice(0, 2);
  if (!/^[A-Z]{2}$/.test(region)) return "🌐";
  const base = 127397;
  return String.fromCodePoint(region.charCodeAt(0) + base, region.charCodeAt(1) + base);
}

export function formatRate(rate: number | null | undefined, precision = 4): string {
  if (typeof rate !== "number" || !Number.isFinite(rate)) return "—";
  if (rate >= 1000) return rate.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (rate >= 1) return rate.toFixed(Math.min(precision, 4));
  return rate.toFixed(Math.max(precision, 6));
}

export function formatMoney(amount: number | null | undefined, decimals = 2): string {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "—";
  return amount.toLocaleString("en-IN", {
    minimumFractionDigits: Math.min(decimals, 2),
    maximumFractionDigits: amount < 1 && amount > 0 ? 6 : decimals,
  });
}

export function formatShortDate(isoDate: string): string {
  if (!isoDate) return "";
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export const POPULAR_CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "JPY", "AUD", "CAD", "CHF"];

export const POPULAR_PAIRS = [
  { from: "INR", to: "USD" },
  { from: "INR", to: "EUR" },
  { from: "INR", to: "GBP" },
  { from: "INR", to: "AED" },
  { from: "USD", to: "INR" },
  { from: "EUR", to: "USD" },
];
