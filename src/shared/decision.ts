import { PAGE_ERROR_YES_THRESHOLD } from "./constants";
import type { CheckOutcome, CheckResult, UncertainPolicy, Verdict } from "./types";

export function pageErrorClaimConfirmed(probability: number): boolean {
  return probability >= PAGE_ERROR_YES_THRESHOLD;
}

export function verdictFor(probability: number, yesThreshold: number, noThreshold: number): Verdict {
  if (probability >= yesThreshold) return "yes";
  if (probability <= noThreshold) return "no";
  return "uncertain";
}

export function outcomeFor(
  probability: number,
  yesThreshold: number,
  noThreshold: number,
): "pass" | "fail" | "uncertain" {
  const verdict = verdictFor(probability, yesThreshold, noThreshold);
  if (verdict === "yes") return "pass";
  if (verdict === "no") return "fail";
  return "uncertain";
}

export function passesScreen(outcome: CheckOutcome, onUncertain: UncertainPolicy): boolean {
  return outcome === "pass" || (outcome === "uncertain" && onUncertain === "pass");
}

export function thresholdError(yesThreshold: number, noThreshold: number): string | null {
  if (!Number.isFinite(yesThreshold) || !Number.isFinite(noThreshold)) {
    return "Thresholds must be numbers.";
  }
  if (yesThreshold < 0 || yesThreshold > 1 || noThreshold < 0 || noThreshold > 1) {
    return "Thresholds must be between 0 and 1.";
  }
  if (yesThreshold <= noThreshold) {
    return "The yes threshold must be above the no threshold.";
  }
  return null;
}

export function evaluateProbability(
  rawProbability: number,
  check: {
    yesThreshold: number;
    noThreshold: number;
    inverted?: boolean;
    thresholdsEnabled?: boolean;
  },
): CheckResult {
  const probability = check.inverted ? 1 - rawProbability : rawProbability;
  const rawProbabilityValue = check.inverted ? rawProbability : undefined;
  if (check.thresholdsEnabled === false) {
    return {
      probability,
      rawProbability: rawProbabilityValue,
      outcome: "unscored",
    };
  }
  const verdict = verdictFor(probability, check.yesThreshold, check.noThreshold);
  return {
    probability,
    rawProbability: rawProbabilityValue,
    verdict,
    outcome: verdict === "yes" ? "pass" : verdict === "no" ? "fail" : "uncertain",
  };
}

export function formatProbability(probability: number | undefined): string {
  if (probability === undefined || !Number.isFinite(probability)) return "—";
  return `${(probability * 100).toFixed(1)}%`;
}

export function outcomeLabel(outcome: CheckOutcome): string {
  switch (outcome) {
    case "pass":
      return "Pass";
    case "fail":
      return "Fail";
    case "uncertain":
      return "Uncertain";
    case "unscored":
      return "Threshold off";
    case "error":
      return "Error";
    default:
      return "Not run";
  }
}

export function verdictLabel(verdict: Verdict | undefined, inverted = false): string {
  if (inverted) {
    if (verdict === "yes") verdict = "no";
    else if (verdict === "no") verdict = "yes";
  }
  switch (verdict) {
    case "yes":
      return "Yes";
    case "no":
      return "No";
    case "uncertain":
      return "Uncertain";
    default:
      return "—";
  }
}

export function resultVerdictLabel(
  result: CheckResult | undefined,
  inverted = false,
): string {
  if (result?.outcome === "unscored") return "Off";
  return verdictLabel(result?.verdict, inverted);
}
