import { useSyncExternalStore } from "react";

export type Theme = "dark" | "light";

const STORAGE_KEY = "sentinel-theme";
const listeners = new Set<() => void>();

function storedTheme(): Theme | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null; // storage disabled (privacy mode)
  }
}

/** Saved choice first, else the operating-system preference, else the dark command-center look. */
export function initialTheme(): Theme {
  const saved = storedTheme();
  if (saved) return saved;
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
}

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

export function applyTheme(theme: Theme, persist = false): void {
  document.documentElement.dataset.theme = theme;
  if (persist) {
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      /* ignore */
    }
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => "dark" as Theme);
  return [theme, () => applyTheme(theme === "dark" ? "light" : "dark", true)];
}

/** Chart colours per theme (SVG attributes cannot use the CSS variables reliably). */
export const CHART_THEME = {
  dark: { grid: "#1e293b", axis: "#334155", tick: "#94a3b8", label: "#cbd5e1", tooltipBg: "#0f172a", tooltipBorder: "#334155", tooltipText: "#efefef", barStroke: "#0f172a" },
  light: { grid: "#e2e8f0", axis: "#cbd5e1", tick: "#475569", label: "#1e293b", tooltipBg: "#ffffff", tooltipBorder: "#cbd5e1", tooltipText: "#0f172a", barStroke: "#ffffff" },
} as const;
