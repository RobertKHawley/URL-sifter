import { describe, expect, it } from "vitest";
import {
  evaluateProbability,
  formatProbability,
  outcomeFor,
  pageErrorClaimConfirmed,
  outcomeLabel,
  passesScreen,
  resultVerdictLabel,
  thresholdError,
  verdictFor,
  verdictLabel,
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
      rawProbability: undefined,
      verdict: "yes",
      outcome: "pass",
    });
    expect(evaluateProbability(0.5, { yesThreshold: 0.7, noThreshold: 0.3 }).outcome).toBe(
      "uncertain",
    );
  });

  it("flips the effective probability and verdict when a filter or check is inverted", () => {
    expect(
      evaluateProbability(0.1, {
        yesThreshold: 0.7,
        noThreshold: 0.3,
        inverted: true,
      }),
    ).toEqual({
      probability: 0.9,
      rawProbability: 0.1,
      verdict: "yes",
      outcome: "pass",
    });
    expect(
      evaluateProbability(0.9, {
        yesThreshold: 0.7,
        noThreshold: 0.3,
        inverted: true,
      }).outcome,
    ).toBe("fail");
  });

  it("applies inversion to page-check results before expressions", () => {
    const invertedCheck = { yesThreshold: 0.7, noThreshold: 0.3, inverted: true };
    const invertedYes = evaluateProbability(0.04, invertedCheck);
    expect(invertedYes.probability).toBeCloseTo(0.96);
    expect(invertedYes).toMatchObject({ verdict: "yes", outcome: "pass" });

    const invertedNo = evaluateProbability(0.96, invertedCheck);
    expect(invertedNo.probability).toBeCloseTo(0.04);
    expect(invertedNo).toMatchObject({ verdict: "no", outcome: "fail" });
  });

  it("keeps probabilities but skips threshold verdicts when they are disabled", () => {
    const result = evaluateProbability(0.82, {
      yesThreshold: 0.7,
      noThreshold: 0.3,
      thresholdsEnabled: false,
    });
    expect(result).toEqual({
      probability: 0.82,
      rawProbability: undefined,
      outcome: "unscored",
    });
    expect(outcomeLabel("unscored")).toBe("Threshold off");
    expect(resultVerdictLabel(result)).toBe("Off");
  });

  it("swaps the displayed answer label for inverted checks", () => {
    expect(verdictLabel("yes", true)).toBe("No");
    expect(verdictLabel("no", true)).toBe("Yes");
    expect(verdictLabel("uncertain", true)).toBe("Uncertain");
    expect(verdictLabel(undefined, true)).toBe("—");
  });

  it("formats probabilities", () => {
    expect(formatProbability(0.8234)).toBe("82.3%");
    expect(formatProbability(undefined)).toBe("—");
  });

  it("only confirms a page error claim at the 90% threshold", () => {
    expect(pageErrorClaimConfirmed(0.9)).toBe(true);
    expect(pageErrorClaimConfirmed(0.95)).toBe(true);
    expect(pageErrorClaimConfirmed(0.899)).toBe(false);
    expect(pageErrorClaimConfirmed(0.5)).toBe(false);
  });
});
