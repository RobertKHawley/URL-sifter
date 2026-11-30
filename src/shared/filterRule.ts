import type {
  CategoryMode,
  CheckResult,
  Filter,
  FilterKind,
  NumberOperator,
  TextOperator,
} from "./types";

export const FILTER_KIND_LABELS: Record<FilterKind, string> = {
  jev: "Jev question",
  number: "Numeric comparison",
  text: "Text match",
  category: "Category values",
};

export const NUMBER_OPERATOR_LABELS: Record<NumberOperator, string> = {
  lt: "is less than",
  lte: "is less than or equal to",
  eq: "equals",
  neq: "does not equal",
  gt: "is greater than",
  gte: "is greater than or equal to",
  between: "is between",
  not_between: "is not between",
};

export const TEXT_OPERATOR_LABELS: Record<TextOperator, string> = {
  equals: "is exactly",
  not_equals: "is not exactly",
  contains: "contains",
  not_contains: "does not contain",
  starts_with: "starts with",
  ends_with: "ends with",
};

const FILTER_KINDS: FilterKind[] = ["jev", "number", "text", "category"];
const NUMBER_OPERATORS: NumberOperator[] = [
  "lt",
  "lte",
  "eq",
  "neq",
  "gt",
  "gte",
  "between",
  "not_between",
];
const TEXT_OPERATORS: TextOperator[] = [
  "equals",
  "not_equals",
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
];
const CATEGORY_MODES: CategoryMode[] = ["include", "exclude"];

export function filterKind(filter: Pick<Filter, "kind">): FilterKind {
  return FILTER_KINDS.includes(filter.kind as FilterKind)
    ? (filter.kind as FilterKind)
    : "jev";
}

export function isJevFilter(filter: Pick<Filter, "kind">): boolean {
  return filterKind(filter) === "jev";
}

export function isRuleFilter(filter: Pick<Filter, "kind">): boolean {
  return filterKind(filter) !== "jev";
}

export function ruleNeedsColumn(filter: Pick<Filter, "kind">): boolean {
  const kind = filterKind(filter);
  return kind === "number" || kind === "category";
}

export function normalizeNumberOperator(value: unknown): NumberOperator {
  return NUMBER_OPERATORS.includes(value as NumberOperator)
    ? (value as NumberOperator)
    : "gt";
}

export function normalizeTextOperator(value: unknown): TextOperator {
  return TEXT_OPERATORS.includes(value as TextOperator)
    ? (value as TextOperator)
    : "contains";
}

export function normalizeCategoryMode(value: unknown): CategoryMode {
  return CATEGORY_MODES.includes(value as CategoryMode)
    ? (value as CategoryMode)
    : "include";
}

export function normalizeCategoryValues(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

/** Read the first number in a cell, tolerating currency symbols and thousands separators. */
export function parseNumberValue(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const withoutSeparators = trimmed.replace(/,/g, "");
  const direct = Number(withoutSeparators);
  if (Number.isFinite(direct)) return direct;
  const match = withoutSeparators.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : null;
}

export function filterCellValue(
  filter: Pick<Filter, "columnIndex" | "kind">,
  row: string[],
  columns: string[],
): string {
  if (filter.columnIndex >= 0 && filter.columnIndex < columns.length) {
    return (row[filter.columnIndex] ?? "").trim();
  }
  return row
    .map((cell) => cell.trim())
    .filter(Boolean)
    .join(" ");
}

function summarizeValue(value: string, maxLength = 240): string {
  const flattened = value.replace(/\s+/g, " ").trim();
  return flattened.length > maxLength ? `${flattened.slice(0, maxLength)}…` : flattened;
}

function resultFor(
  filter: Pick<Filter, "inverted">,
  passed: boolean,
  value: string,
): CheckResult {
  const effective = filter.inverted ? !passed : passed;
  return {
    probability: effective ? 1 : 0,
    verdict: effective ? "yes" : "no",
    outcome: effective ? "pass" : "fail",
    value: summarizeValue(value),
  };
}

function errorResult(message: string, value = ""): CheckResult {
  return {
    outcome: "error",
    error: message,
    value: summarizeValue(value),
  };
}

export function evaluateFilterRule(
  filter: Filter,
  row: string[],
  columns: string[],
): CheckResult {
  const kind = filterKind(filter);
  const cell = filterCellValue(filter, row, columns);

  if (kind === "number") {
    const expected = parseNumberValue(filter.numberValue ?? "");
    if (expected === null) {
      return errorResult("This numeric filter needs a valid comparison value.", cell);
    }
    const actual = parseNumberValue(cell);
    if (actual === null) {
      return resultFor(filter, false, cell);
    }
    const operator = normalizeNumberOperator(filter.numberOperator);
    const second = parseNumberValue(filter.numberValue2 ?? "");
    let passed = false;
    switch (operator) {
      case "lt":
        passed = actual < expected;
        break;
      case "lte":
        passed = actual <= expected;
        break;
      case "eq":
        passed = actual === expected;
        break;
      case "neq":
        passed = actual !== expected;
        break;
      case "gt":
        passed = actual > expected;
        break;
      case "gte":
        passed = actual >= expected;
        break;
      case "between":
      case "not_between": {
        if (second === null) {
          return errorResult("This between filter needs a second comparison value.", cell);
        }
        const low = Math.min(expected, second);
        const high = Math.max(expected, second);
        const inside = actual >= low && actual <= high;
        passed = operator === "between" ? inside : !inside;
        break;
      }
    }
    return resultFor(filter, passed, cell);
  }

  if (kind === "text") {
    const operator = normalizeTextOperator(filter.textOperator);
    const needle = filter.textValue ?? "";
    if (!needle.trim()) {
      return errorResult("This text filter needs text to match.", cell);
    }
    const haystack = filter.textCaseSensitive ? cell : cell.toLocaleLowerCase();
    const expected = filter.textCaseSensitive ? needle : needle.toLocaleLowerCase();
    let passed = false;
    switch (operator) {
      case "equals":
        passed = haystack === expected;
        break;
      case "not_equals":
        passed = haystack !== expected;
        break;
      case "contains":
        passed = haystack.includes(expected);
        break;
      case "not_contains":
        passed = !haystack.includes(expected);
        break;
      case "starts_with":
        passed = haystack.startsWith(expected);
        break;
      case "ends_with":
        passed = haystack.endsWith(expected);
        break;
    }
    return resultFor(filter, passed, cell);
  }

  if (kind === "category") {
    const selected = normalizeCategoryValues(filter.categoryValues);
    if (selected.length === 0) {
      return errorResult("This category filter needs at least one selected value.", cell);
    }
    const matches = selected.includes(cell);
    const mode = normalizeCategoryMode(filter.categoryMode);
    return resultFor(filter, mode === "include" ? matches : !matches, cell);
  }

  return errorResult("This filter is not a local rule.");
}

export function filterRuleSummary(filter: Filter): string {
  const kind = filterKind(filter);
  if (kind === "number") {
    const operator = NUMBER_OPERATOR_LABELS[normalizeNumberOperator(filter.numberOperator)];
    const second = filter.numberValue2?.trim();
    return `${operator} ${filter.numberValue?.trim() || "…"}${
      second ? ` and ${second}` : ""
    }`;
  }
  if (kind === "text") {
    const operator = TEXT_OPERATOR_LABELS[normalizeTextOperator(filter.textOperator)];
    return `${operator} “${filter.textValue?.trim() || "…"}”`;
  }
  if (kind === "category") {
    const values = normalizeCategoryValues(filter.categoryValues);
    const verb = normalizeCategoryMode(filter.categoryMode) === "include" ? "keep" : "remove";
    return `${verb}: ${values.length > 0 ? values.join(", ") : "…"}`;
  }
  return "";
}
