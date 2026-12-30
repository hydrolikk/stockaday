import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BOARD_NAME_PATTERN, JOIN_CODE_PATTERN, checkBoardName, newJoinCode } from "@/lib/boardRules";

describe("private leaderboard names", () => {
  it("are trimmed, squeezed and 3 to 40 characters", () => {
    expect(checkBoardName("  Friday   Night Calls ")).toEqual({ ok: true, value: "Friday Night Calls" });
    expect(checkBoardName("ab")).toMatchObject({ ok: false, error: "Use 3 to 40 characters." });
    expect(checkBoardName("x".repeat(41))).toMatchObject({ ok: false });
  });

  it("take a few punctuation marks", () => {
    expect(checkBoardName("Bob's Bulls & Bears!").ok).toBe(true);
    expect(checkBoardName("v2.0 club").ok).toBe(true);
    expect(checkBoardName("-dash first").ok).toBe(false);
    expect(checkBoardName("emoji 🚀 board").ok).toBe(false);
    expect(checkBoardName("<script>").ok).toBe(false);
  });

  it("refuse names that pass for the site", () => {
    expect(checkBoardName("Official picks")).toMatchObject({ ok: false });
    expect(checkBoardName("Stock A Day staff")).toMatchObject({ ok: false });
    expect(checkBoardName("Stock_A_Day club")).toMatchObject({ ok: false });
    expect(checkBoardName("Adm1n picks")).toMatchObject({ ok: false });
    expect(checkBoardName("Support & resistance")).toMatchObject({ ok: false });
    expect(checkBoardName("Officially Bullish")).toMatchObject({ ok: true });
  });

  it("match the database's pattern", () => {
    const sql = readFileSync(path.resolve(__dirname, "../../db/migrations/0019_private_boards.sql"), "utf8");
    expect(sql).toContain(`name ~ '${BOARD_NAME_PATTERN.source.replace("'", "''")}'`);
  });
});

describe("join codes", () => {
  it("are 12 characters without look-alikes", () => {
    const code = newJoinCode();
    expect(code).toMatch(JOIN_CODE_PATTERN);
    expect(code).not.toMatch(/[01lo]/);
    expect(newJoinCode(() => new Uint8Array(12))).toBe("aaaaaaaaaaaa");
    expect(newJoinCode()).not.toBe(code);
  });
});
