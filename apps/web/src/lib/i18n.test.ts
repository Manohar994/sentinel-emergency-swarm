import { describe, expect, it } from "vitest";
import { setLang, t } from "./i18n";
import { hi } from "./locales/hi";
import { ta } from "./locales/ta";
import { te } from "./locales/te";

describe("interface translations", () => {
  it("translate the same set of strings in every language", () => {
    const keys = Object.keys(hi).sort();
    expect(Object.keys(ta).sort()).toEqual(keys);
    expect(Object.keys(te).sort()).toEqual(keys);
    for (const table of [hi, ta, te]) {
      for (const value of Object.values(table)) expect(value.trim().length).toBeGreaterThan(0);
    }
  });

  it("falls back to English for untranslated text and sets the document language", () => {
    setLang("ta");
    try {
      expect(document.documentElement.lang).toBe("ta");
      expect(t("Overview")).toBe(ta.Overview);
      expect(t("A string with no translation")).toBe("A string with no translation");
    } finally {
      setLang("en");
    }
    expect(t("Overview")).toBe("Overview");
  });
});
