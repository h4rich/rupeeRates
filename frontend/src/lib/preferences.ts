const PREFS_KEY = "rr_local_prefs";

export interface LocalPrefs {
  baseCurrency: string;
  precision: number;
  theme: "light" | "dark";
}

export const DEFAULT_PREFS: LocalPrefs = {
  baseCurrency: "INR",
  precision: 4,
  theme: "light",
};

export function loadLocalPrefs(): LocalPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    return {
      baseCurrency: typeof parsed.baseCurrency === "string" ? parsed.baseCurrency : "INR",
      precision:
        typeof parsed.precision === "number" && parsed.precision >= 2 && parsed.precision <= 6
          ? parsed.precision
          : 4,
      theme: parsed.theme === "dark" ? "dark" : "light",
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveLocalPrefs(next: Partial<LocalPrefs>): LocalPrefs {
  const merged = { ...loadLocalPrefs(), ...next };
  if (typeof window !== "undefined") {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(merged));
  }
  return merged;
}
