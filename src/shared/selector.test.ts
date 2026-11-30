import { describe, expect, it } from "vitest";
import { normalizeSelectorMode, selectorModePlan } from "./selector";

describe("selector mode normalization", () => {
  it("keeps all four supported modes", () => {
    expect(normalizeSelectorMode("manual")).toBe("manual");
    expect(normalizeSelectorMode("manual-first")).toBe("manual-first");
    expect(normalizeSelectorMode("automatic")).toBe("automatic");
    expect(normalizeSelectorMode("automatic-first")).toBe("automatic-first");
  });

  it("maps legacy Jev mode and defaults unknown values to automatic-first", () => {
    expect(normalizeSelectorMode("jev")).toBe("automatic");
    expect(normalizeSelectorMode("auto")).toBe("automatic");
    expect(normalizeSelectorMode("jev-first")).toBe("automatic-first");
    expect(normalizeSelectorMode("something-else")).toBe("automatic-first");
    expect(normalizeSelectorMode(undefined)).toBe("automatic-first");
  });

  it("orders manual and automatic attempts according to the mode", () => {
    expect(selectorModePlan("manual")).toEqual({
      manualFirst: true,
      automatic: false,
      manualFallback: false,
    });
    expect(selectorModePlan("manual-first")).toEqual({
      manualFirst: true,
      automatic: true,
      manualFallback: false,
    });
    expect(selectorModePlan("automatic")).toEqual({
      manualFirst: false,
      automatic: true,
      manualFallback: false,
    });
    expect(selectorModePlan("automatic-first")).toEqual({
      manualFirst: false,
      automatic: true,
      manualFallback: true,
    });
  });
});
