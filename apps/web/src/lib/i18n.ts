import { useSyncExternalStore } from "react";
import { hi } from "./locales/hi";
import { ta } from "./locales/ta";
import { te } from "./locales/te";

/**
 * Interface translations. Keys are the English UI strings, so English needs no table and any
 * string without a translation falls back to English. Scenario data and the agents' generated
 * explanations stay in English (they come from the deterministic engine).
 */
export type Lang = "en" | "hi" | "ta" | "te";

export const LANGUAGES: Array<{ code: Lang; name: string }> = [
  { code: "en", name: "English" },
  { code: "hi", name: "हिन्दी" },
  { code: "ta", name: "தமிழ்" },
  { code: "te", name: "తెలుగు" },
];

type Table = Record<string, string>;

const TABLES: Record<Exclude<Lang, "en">, Table> = { hi, ta, te };
const STORAGE_KEY = "sentinel-lang";
const listeners = new Set<() => void>();
let current: Lang = "en";

function isLang(value: unknown): value is Lang {
  return value === "en" || value === "hi" || value === "ta" || value === "te";
}

/** Saved choice, else English (the scenario and agent explanations are English). */
export function initialLang(): Lang {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {
    /* storage disabled */
  }
  return "en";
}

export function setLang(lang: Lang, persist = false): void {
  current = lang;
  document.documentElement.lang = lang;
  if (persist) {
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      /* ignore */
    }
  }
  for (const listener of listeners) listener();
}

/** Translate an English UI string into the current language (falls back to English). */
export function t(text: string): string {
  if (current === "en") return text;
  return TABLES[current][text] ?? text;
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => "en" as Lang,
  );
}
