import { DEFAULT_SETTINGS } from "./constants";
import type { SelectorMode } from "./types";

const SELECTOR_MODES: SelectorMode[] = [
  "manual",
  "manual-first",
  "automatic",
  "automatic-first",
];

export function normalizeSelectorMode(value: unknown): SelectorMode {
  if (typeof value !== "string") return DEFAULT_SETTINGS.selectorMode;
  const normalized = value.trim().toLocaleLowerCase().replaceAll("_", "-");
  if (normalized === "jev" || normalized === "auto" || normalized === "auto-only") {
    return "automatic";
  }
  if (normalized === "jev-first" || normalized === "auto-first") {
    return "automatic-first";
  }
  return SELECTOR_MODES.includes(normalized as SelectorMode)
    ? (normalized as SelectorMode)
    : DEFAULT_SETTINGS.selectorMode;
}

export interface SelectorModePlan {
  /** Ask the user to pick boxes before any automatic attempt. */
  manualFirst: boolean;
  /** Ask Jev to choose among generated candidate regions. */
  automatic: boolean;
  /** When automatic is unsure, ask the user to pick boxes afterwards. */
  manualFallback: boolean;
}

export function selectorModePlan(mode: SelectorMode): SelectorModePlan {
  switch (mode) {
    case "manual":
      return { manualFirst: true, automatic: false, manualFallback: false };
    case "manual-first":
      return { manualFirst: true, automatic: true, manualFallback: false };
    case "automatic":
      return { manualFirst: false, automatic: true, manualFallback: false };
    case "automatic-first":
      return { manualFirst: false, automatic: true, manualFallback: true };
  }
}
