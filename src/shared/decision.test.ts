import { describe, expect, it } from "vitest";
import {
  evaluateProbability,
  formatProbability,
  outcomeFor,
  passesScreen,
  thresholdError,
  verdictFor,
} from "./decision";

describe("decision helpers", () => {
  it("thresholds probabilities into yes, uncertain, and no", () => {
    expect(verdictFor(0.9, 0.7, 0.3)).toBe("yes");
    expect(verdictFor(0.7, 0.7, 0.3)).toBe("yes");
    expect(verdictFor(0.5, 0.7, 0.3)).toBe("uncertain");
    expect(verdictFor(0.3, 0.7, 0.3)).toBe("no");
    expect(verdictFor(0.1, 0.7, 0.3)).toBe("no");
  });

  it("maps verdicts to check outcomes", () => {
    expect(outcomeFor(0.9, 0.7, 0.3)).toBe("pass");
    expect(outcomeFor(0.5, 0.7, 0.3)).toBe("uncertain");
    expect(outcomeFor(0.1, 0.7, 0.3)).toBe("fail");
  });

  it("lets the run policy decide whether uncertain passes", () => {
    expect(passesScreen("pass", "skip")).toBe(true);
    expect(passesScreen("fail", "pass")).toBe(false);
    expect(passesScreen("uncertain", "skip")).toBe(false);
    expect(passesScreen("uncertain", "pass")).toBe(true);
    expect(passesScreen("error", "pass")).toBe(false);
  });

  it("validates threshold ordering and ranges", () => {
    expect(thresholdError(0.7, 0.3)).toBeNull();
    expect(thresholdError(0.3, 0.7)).toContain("above");
    expect(thresholdError(1.2, 0.3)).toContain("between 0 and 1");
    expect(thresholdError(Number.NaN, 0.3)).toContain("numbers");
  });

  it("builds full check results", () => {
    expect(evaluateProbability(0.82, { yesThreshold: 0.7, noThreshold: 0.3 })).toEqual({
      probability: 0.82,
      verdict: "yes",
      outcome: "pass",
    });
    expect(evaluateProbability(0.5, { yesThreshold: 0.7, noThreshold: 0.3 }).outcome).toBe(
      "uncertain",
    );
  });

  it("formats probabilities", () => {
    expect(formatProbability(0.8234)).toBe("82.3%");
    expect(formatProbability(undefined)).toBe("—");
  });
});
