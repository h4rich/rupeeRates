export interface CurrencyItem {
  code: string;
  name: string;
  has_history?: boolean;
}

export interface RatesMatrixData {
  base: string;
  rates: Record<string, number>;
  date: string;
  updated_at: string;
  provider: string;
  count: number;
  cached: boolean;
}

export interface RateTableRow {
  code: string;
  name: string;
  rate: number;
  inverse_rate: number | null;
  change_percent: number | null;
  has_history: boolean;
}

export interface RateTableData {
  base: string;
  date: string;
  updated_at: string;
  provider: string;
  cached: boolean;
  page: number;
  limit: number;
  total: number;
  total_pages: number;
  rates: RateTableRow[];
}

export interface HistoryPoint {
  date: string;
  rate: number;
  indexed?: number;
}

export interface HistoryStats {
  min: number | null;
  max: number | null;
  average: number | null;
  latest: number | null;
  change: number | null;
  change_percent: number | null;
}

export interface RateHistoryData {
  from: string;
  to: string;
  days: number;
  range: string;
  start_date: string;
  end_date: string;
  provider: string;
  series: HistoryPoint[];
  stats: HistoryStats;
  cached: boolean;
}

export interface CompareData {
  base: string;
  days: number;
  date: string;
  updated_at: string;
  provider: string;
  items: Array<{
    code: string;
    name: string;
    rate: number | null;
    stats: HistoryStats | null;
    history_available: boolean;
    series: HistoryPoint[];
  }>;
}

export interface ConversionResult {
  from: string;
  to: string;
  amount: number;
  rate: number;
  converted_amount: number;
  date: string;
  updated_at?: string;
  provider?: string;
  cached: boolean;
  history_id?: number | null;
}

export interface HistoryItem {
  id: number;
  from: string;
  to: string;
  amount: number;
  rate: number;
  converted_amount: number;
  rate_date: string;
  provider?: string;
  cached: boolean;
  created_at: string;
}

export interface FavouriteItem {
  id: number;
  from: string;
  to: string;
  rate: number | null;
  date: string | null;
  updated_at?: string | null;
  provider?: string | null;
  cached: boolean;
  rate_error: string | null;
}

export interface AlertItem {
  id: number;
  from: string;
  to: string;
  target_rate: number;
  direction: "above" | "below";
  note: string | null;
  is_active: boolean;
  current_rate: number | null;
  reached: boolean;
  created_at: string;
}

export interface UserProfile {
  id: number;
  email: string;
  full_name: string;
  created_at: string;
}

export interface HealthData {
  status: string;
  version: string;
  database: string;
  database_dialect: string;
  cache: { entries: number; hits: number; misses: number; ttl_seconds: number; backend: string };
  ai: { configured: boolean; model: string };
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "";

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem("rr_token");
}

export function setStoredToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) window.localStorage.setItem("rr_token", token);
  else window.localStorage.removeItem("rr_token");
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  let payload: { success?: boolean; data?: T; error?: { message?: string } } | null = null;
  try {
    payload = await res.json();
  } catch {
    throw new Error(`Server returned an unexpected response (HTTP ${res.status}).`);
  }
  if (!res.ok || !payload?.success || payload.data === undefined) {
    throw new Error(payload?.error?.message || `Request failed (${res.status}).`);
  }
  return payload.data;
}

export const api = {
  health: () => request<HealthData>("/api/health"),
  currencies: () =>
    request<{ currencies: CurrencyItem[]; count: number; provider: string; cached: boolean }>(
      "/api/currencies"
    ),
  matrix: (base: string) =>
    request<RatesMatrixData>(`/api/rates/matrix?base=${encodeURIComponent(base)}`),
  ratesTable: (params: {
    base: string;
    search?: string;
    sort?: string;
    order?: string;
    page?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams({
      base: params.base,
      search: params.search || "",
      sort: params.sort || "code",
      order: params.order || "asc",
      page: String(params.page || 1),
      limit: String(params.limit || 25),
    });
    return request<RateTableData>(`/api/rates/table?${qs.toString()}`);
  },
  exportCsvUrl: (base: string) =>
    `${API_BASE}/api/rates/export.csv?base=${encodeURIComponent(base)}`,
  convert: (from: string, to: string, amount: number, save = true) => {
    const qs = new URLSearchParams({
      from,
      to,
      amount: String(amount),
      save: String(save),
    });
    return request<ConversionResult>(`/api/convert?${qs.toString()}`);
  },
  history: (from: string, to: string, range = "1M") => {
    const qs = new URLSearchParams({ from, to, range });
    return request<RateHistoryData>(`/api/rates/history?${qs.toString()}`);
  },
  compare: (base: string, targets: string[], days = 30) => {
    const qs = new URLSearchParams({
      base,
      targets: targets.join(","),
      days: String(days),
    });
    return request<CompareData>(`/api/rates/compare?${qs.toString()}`);
  },
  favourites: () => request<{ favourites: FavouriteItem[]; count: number }>("/api/favourites"),
  addFavourite: (from: string, to: string) =>
    request<FavouriteItem>("/api/favourites", {
      method: "POST",
      body: JSON.stringify({ from, to }),
    }),
  deleteFavourite: (id: number) =>
    request<{ deleted_id: number }>(`/api/favourites/${id}`, { method: "DELETE" }),
  conversionHistory: () =>
    request<{ history: HistoryItem[]; count: number }>("/api/history"),
  clearHistory: () => request<{ deleted_count: number }>("/api/history", { method: "DELETE" }),
  alerts: () => request<{ alerts: AlertItem[]; count: number }>("/api/alerts"),
  createAlert: (body: {
    from: string;
    to: string;
    target_rate: number;
    direction: "above" | "below";
    note?: string;
  }) => request<AlertItem>("/api/alerts", { method: "POST", body: JSON.stringify(body) }),
  deleteAlert: (id: number) =>
    request<{ deleted_id: number }>(`/api/alerts/${id}`, { method: "DELETE" }),
  register: (body: { email: string; full_name: string; password: string }) =>
    request<{ user: UserProfile; access_token: string }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  login: (body: { email: string; password: string }) =>
    request<{ user: UserProfile; access_token: string }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  me: () => request<UserProfile>("/api/auth/me"),
  updatePreferences: (body: {
    base_currency?: string;
    theme?: "light" | "dark";
    decimal_precision?: number;
  }) => request("/api/preferences", { method: "PUT", body: JSON.stringify(body) }),
};
