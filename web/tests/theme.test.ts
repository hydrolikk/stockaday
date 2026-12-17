import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, THEME_KEY, THEME_SCRIPT, isTheme } from "@/lib/theme";

/** Runs the <head> script against a fake document and storage. */
function run(saved: string | null, throwing = false) {
  const meta = { content: "", setAttribute(_: string, v: string) { this.content = v; } };
  const doc = { documentElement: { dataset: {} as Record<string, string> }, querySelector: () => meta };
  const storage = { getItem: (k: string) => { if (throwing) throw new Error("blocked"); return k === THEME_KEY ? saved : null; } };
  new Function("document", "localStorage", THEME_SCRIPT)(doc, storage);
  return { theme: doc.documentElement.dataset.theme, meta: meta.content };
}

describe("color themes", () => {
  it("applies the saved theme and its toolbar color", () => {
    expect(run("miami")).toEqual({ theme: "miami", meta: "#430107" });
    expect(run("light")).toEqual({ theme: "light", meta: "#ffffff" });
  });

  it("falls back to dark for nothing saved or an unknown value", () => {
    expect(DEFAULT_THEME).toBe("dark");
    expect(run(null)).toEqual({ theme: "dark", meta: "#191919" });
    expect(run("purple")).toEqual({ theme: "dark", meta: "#191919" });
    expect(run("constructor")).toEqual({ theme: "dark", meta: "#191919" });
  });

  it("does nothing when storage is blocked (the page stays dark)", () => {
    expect(run("miami", true).theme).toBeUndefined();
  });

  it("knows its themes", () => {
    expect(isTheme("miami")).toBe(true);
    expect(isTheme("constructor")).toBe(false);
  });
});
