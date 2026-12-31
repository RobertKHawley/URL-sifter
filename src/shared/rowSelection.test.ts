import { describe, expect, it } from "vitest";
import {
  hasCustomRowSelection,
  normalizeRowSelection,
  parseRowSelection,
} from "./rowSelection";

describe("row selection parsing", () => {
  it("parses ranges and individual numbers into sorted zero-based indices", () => {
    expect(parseRowSelection("3, 1-2, 2", 5)).toEqual({
      ok: true,
      indices: [0, 1, 2],
    });
    expect(parseRowSelection("1 - 2, 5", 5)).toEqual({
      ok: true,
      indices: [0, 1, 4],
    });
  });

  it("selects every row for blank input or 'all'", () => {
    expect(parseRowSelection("", 3)).toEqual({ ok: true, indices: [0, 1, 2] });
    expect(parseRowSelection("all", 3)).toEqual({ ok: true, indices: [0, 1, 2] });
  });

  it("reports invalid tokens, ranges, and out-of-bounds rows", () => {
    expect(parseRowSelection("1,,x", 5)).toMatchObject({ ok: false });
    expect(parseRowSelection("3-1", 5)).toMatchObject({ ok: false });
    expect(parseRowSelection("0", 5)).toMatchObject({ ok: false });
    expect(parseRowSelection("1-6", 5)).toMatchObject({ ok: false });
  });

  it("normalizes empty selections and detects custom ones", () => {
    expect(normalizeRowSelection({ rows: "  ", includeExcluded: false })).toBeUndefined();
    expect(normalizeRowSelection({ rows: " 2 ", includeExcluded: true })).toEqual({
      rows: "2",
      includeExcluded: true,
    });
    expect(hasCustomRowSelection(undefined)).toBe(false);
    expect(hasCustomRowSelection({ rows: "", includeExcluded: true })).toBe(true);
  });
});
