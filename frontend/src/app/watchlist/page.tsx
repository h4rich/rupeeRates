"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCircle2, LogOut, Plus, Trash2, User } from "lucide-react";
import { api, getStoredToken, setStoredToken, type UserProfile } from "@/lib/api";
import { currencyFlag, formatRate } from "@/lib/currencies";
import { loadLocalPrefs, saveLocalPrefs } from "@/lib/preferences";
import { CurrencySelect } from "@/components/currency-select";

export default function WatchlistPage() {
  const qc = useQueryClient();
  const [from, setFrom] = useState("INR");
  const [to, setTo] = useState("USD");
  const [prefBase, setPrefBase] = useState("INR");
  const [alertTarget, setAlertTarget] = useState("0.0115");
  const [alertDir, setAlertDir] = useState<"above" | "below">("above");
  const [alertNote, setAlertNote] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  // Optional account sync
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");

  useEffect(() => {
    setPrefBase(loadLocalPrefs().baseCurrency);
    if (getStoredToken()) {
      api
        .me()
        .then(setUser)
        .catch(() => setStoredToken(null));
    }
  }, []);

  const currenciesQuery = useQuery({
    queryKey: ["currencies"],
    queryFn: api.currencies,
    staleTime: 6 * 60 * 60 * 1000,
  });

  const favsQuery = useQuery({
    queryKey: ["favourites", user?.id ?? "anon"],
    queryFn: api.favourites,
  });

  const alertsQuery = useQuery({
    queryKey: ["alerts", user?.id ?? "anon"],
    queryFn: api.alerts,
  });

  const addFav = useMutation({
    mutationFn: () => api.addFavourite(from, to),
    onSuccess: () => {
      setErr("");
      setMsg(`Saved ${from} → ${to} to watchlist.`);
      qc.invalidateQueries({ queryKey: ["favourites"] });
    },
    onError: (e: Error) => setErr(e.message),
  });

  const delFav = useMutation({
    mutationFn: (id: number) => api.deleteFavourite(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["favourites"] }),
  });

  const addAlert = useMutation({
    mutationFn: () =>
      api.createAlert({
        from,
        to,
        target_rate: Number(alertTarget),
        direction: alertDir,
        note: alertNote || undefined,
      }),
    onSuccess: () => {
      setErr("");
      setAlertNote("");
      setMsg(`Created rate alert for ${from} → ${to}.`);
      qc.invalidateQueries({ queryKey: ["alerts"] });
    },
    onError: (e: Error) => setErr(e.message),
  });

  const delAlert = useMutation({
    mutationFn: (id: number) => api.deleteAlert(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["alerts"] }),
  });

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      const res =
        authMode === "login"
          ? await api.login({ email, password })
          : await api.register({ email, full_name: fullName, password });
      setStoredToken(res.access_token);
      setUser(res.user);
      setEmail("");
      setPassword("");
      setFullName("");
      qc.invalidateQueries({ queryKey: ["favourites"] });
      qc.invalidateQueries({ queryKey: ["alerts"] });
      setMsg(`Signed in as ${res.user.full_name}. Preferences sync to PostgreSQL.`);
    } catch (e2) {
      setErr((e2 as Error).message);
    }
  };

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    qc.invalidateQueries({ queryKey: ["favourites"] });
    qc.invalidateQueries({ queryKey: ["alerts"] });
  };

  const handleSaveBase = async (code: string) => {
    setPrefBase(code);
    saveLocalPrefs({ baseCurrency: code });
    if (user) {
      await api.updatePreferences({ base_currency: code }).catch(() => {});
    }
    setMsg(`Default base currency set to ${code}.`);
  };

  const currencies = currenciesQuery.data?.currencies || [];

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="rr-page-banner p-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-positive">
          Personal Workspace
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--text-strong)] sm:text-3xl">
          Favorites, Alerts &amp; Preferences
        </h1>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          Track key pairs, monitor target exchange rates, and sync preferences when signed in.
        </p>
      </div>

      {err && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          {err}
        </div>
      )}
      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          {msg}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          {/* Favorites */}
          <section className="rr-card p-5 space-y-4">
            <h2 className="text-sm font-semibold text-[var(--text)]">Saved Currency Pairs</h2>
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
              <CurrencySelect label="From" value={from} currencies={currencies} onChange={setFrom} />
              <CurrencySelect label="To" value={to} currencies={currencies} onChange={setTo} />
              <button
                type="button"
                onClick={() => addFav.mutate()}
                disabled={addFav.isPending || from === to}
                className="rr-btn-primary flex h-11 items-center justify-center gap-1.5 px-4 text-sm disabled:opacity-50"
              >
                <Plus className="h-4 w-4" /> Save Pair
              </button>
            </div>

            {(favsQuery.data?.favourites?.length ?? 0) === 0 ? (
              <div className="rr-muted-panel p-6 text-center text-sm text-[var(--text-muted)]">
                No favorite pairs yet. Save a pair above to track it here.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {favsQuery.data?.favourites.map((f) => (
                  <div key={f.id} className="rr-muted-panel flex items-center justify-between p-4">
                    <div>
                      <p className="text-sm font-semibold">
                        {currencyFlag(f.from)} {f.from} → {currencyFlag(f.to)} {f.to}
                      </p>
                      <p className="mt-1 font-mono text-base font-bold tabular-nums text-[var(--text)]">
                        {f.rate !== null ? formatRate(f.rate, 6) : "Unavailable"}
                      </p>
                      <div className="mt-1 flex items-center gap-3 text-[11px] text-[var(--text-muted)]">
                        <span>{f.date || "—"}</span>
                        <Link
                          href={`/charts?from=${f.from}&to=${f.to}`}
                          className="font-medium text-[#0B1F3A] hover:underline dark:text-emerald-400"
                        >
                          View chart
                        </Link>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => delFav.mutate(f.id)}
                      aria-label={`Remove ${f.from} to ${f.to}`}
                      className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-red-50 hover:text-negative dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Rate Alerts */}
          <section className="rr-card p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[var(--text-muted)]" />
              <h2 className="text-sm font-semibold text-[var(--text)]">Currency Rate Alerts</h2>
            </div>

            <div className="grid gap-3 sm:grid-cols-4 sm:items-end">
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Direction</label>
                <select
                  value={alertDir}
                  onChange={(e) => setAlertDir(e.target.value as "above" | "below")}
                  className="rr-input h-10 w-full px-2.5 text-sm"
                >
                  <option value="above">At or above</option>
                  <option value="below">At or below</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">
                  Target ({from}/{to})
                </label>
                <input
                  type="number"
                  step="any"
                  value={alertTarget}
                  onChange={(e) => setAlertTarget(e.target.value)}
                  className="rr-input h-10 w-full px-2.5 font-mono text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--text-muted)]">Note (optional)</label>
                <input
                  type="text"
                  value={alertNote}
                  onChange={(e) => setAlertNote(e.target.value)}
                  placeholder="Remittance goal"
                  className="rr-input h-10 w-full px-2.5 text-sm"
                />
              </div>
              <button
                type="button"
                onClick={() => addAlert.mutate()}
                disabled={addAlert.isPending || from === to || !(Number(alertTarget) > 0)}
                className="rr-btn-primary h-10 px-3 text-sm disabled:opacity-50"
              >
                Add Alert
              </button>
            </div>

            {(alertsQuery.data?.alerts?.length ?? 0) === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No active rate alerts. Select a pair above and set your target rate.
              </p>
            ) : (
              <div className="space-y-2">
                {alertsQuery.data?.alerts.map((a) => (
                  <div
                    key={a.id}
                    className="rr-muted-panel flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"
                  >
                    <div>
                      <span className="font-semibold">
                        {a.from}/{a.to}
                      </span>{" "}
                      <span className="text-[var(--text-muted)]">{a.direction}</span>{" "}
                      <span className="font-mono font-bold tabular-nums">{formatRate(a.target_rate, 6)}</span>
                      {a.current_rate !== null && (
                        <span className="ml-2 font-mono text-xs text-[var(--text-muted)]">
                          (Current: {formatRate(a.current_rate, 6)})
                        </span>
                      )}
                      {a.note && <p className="text-xs text-[var(--text-muted)]">{a.note}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      {a.reached ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Reached
                        </span>
                      ) : (
                        <span className="rounded-full bg-[var(--surface)] px-2.5 py-0.5 text-xs text-[var(--text-muted)]">
                          Watching
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => delAlert.mutate(a.id)}
                        aria-label="Delete alert"
                        className="rounded p-1.5 text-[var(--text-muted)] hover:text-negative"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right: Preferences & Optional Account */}
        <div className="space-y-6 lg:col-span-4">
          <section className="rr-card p-5 space-y-3">
            <h2 className="text-sm font-semibold text-[var(--text)]">Preferences</h2>
            <CurrencySelect
              label="Preferred Base Currency"
              value={prefBase}
              currencies={currencies}
              onChange={handleSaveBase}
            />
            <p className="text-xs text-[var(--text-muted)]">
              {user
                ? "Synced to your database account."
                : "Saved locally in your browser. Sign in below to sync across devices."}
            </p>
          </section>

          <section className="rr-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <User className="h-4 w-4 text-[var(--text-muted)]" />
                <h2 className="text-sm font-semibold text-[var(--text)]">
                  {user ? "Account" : "Sync Account (Optional)"}
                </h2>
              </div>
              {user && (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 text-xs font-medium text-negative hover:underline"
                >
                  <LogOut className="h-3.5 w-3.5" /> Sign out
                </button>
              )}
            </div>

            {user ? (
              <div className="rr-muted-panel p-3.5 text-sm">
                <p className="font-semibold">{user.full_name}</p>
                <p className="text-xs text-[var(--text-muted)]">{user.email}</p>
              </div>
            ) : (
              <form onSubmit={handleAuth} className="space-y-3">
                <div className="flex rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-0.5 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => setAuthMode("login")}
                    className={`flex-1 rounded-md py-1.5 ${
                      authMode === "login" ? "bg-[var(--surface)] shadow-sm" : "text-[var(--text-muted)]"
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthMode("register")}
                    className={`flex-1 rounded-md py-1.5 ${
                      authMode === "register" ? "bg-[var(--surface)] shadow-sm" : "text-[var(--text-muted)]"
                    }`}
                  >
                    Register
                  </button>
                </div>

                {authMode === "register" && (
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Full name"
                    className="rr-input h-10 w-full px-3 text-sm"
                  />
                )}
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="rr-input h-10 w-full px-3 text-sm"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (min 8 characters)"
                  className="rr-input h-10 w-full px-3 text-sm"
                />
                <button type="submit" className="rr-btn-primary h-10 w-full text-sm">
                  {authMode === "login" ? "Sign In" : "Create Account"}
                </button>
              </form>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
