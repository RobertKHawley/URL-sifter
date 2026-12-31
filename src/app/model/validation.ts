import { thresholdError } from "../../shared/decision";
import {
  filterKind,
  normalizeCategoryValues,
  parseNumberValue,
  ruleNeedsColumn,
} from "../../shared/filterRule";
import { validateLogicRule } from "../../shared/logic";
import { parseRowSelection } from "../../shared/rowSelection";
import type { WorkspaceData } from "../../shared/types";
import { hasPrefilterConditions, queueFromPrefilter } from "./status";
import { prefilterIsStale } from "./signatures";

export function dataIssues(data: WorkspaceData): string[] {
  const issues: string[] = [];
  if (!data.dataset) issues.push("Paste TSV data first.");
  if (data.dataset && data.dataset.rows.length === 0) issues.push("The dataset has no data rows.");
  if (data.urlColumnIndex === null) issues.push("Choose the URL column.");
  if (
    data.urlColumnIndex !== null &&
    data.dataset &&
    (data.urlColumnIndex < 0 || data.urlColumnIndex >= data.dataset.columns.length)
  ) {
    issues.push("The chosen URL column no longer exists.");
  }
  return issues;
}

export function filterIssues(data: WorkspaceData): string[] {
  const issues: string[] = [];
  const labels = new Set<string>();
  const refs = new Set<string>();
  const columns = data.dataset?.columns ?? [];
  if (data.filters.length > 20) issues.push("Use at most 20 row filters per run.");

  for (const filter of data.filters) {
    const prefix = `Filter “${filter.label || "Untitled"}”`;
    const kind = filterKind(filter);
    if (!filter.label.trim()) issues.push("Every filter needs a label.");
    const normalizedLabel = filter.label.trim().toLocaleLowerCase();
    if (normalizedLabel && labels.has(normalizedLabel)) {
      issues.push(`Filter label “${filter.label}” is used more than once.`);
    }
    labels.add(normalizedLabel);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(filter.ref)) {
      issues.push(`${prefix} has an invalid logic reference.`);
    } else if (refs.has(filter.ref)) {
      issues.push(`Filter reference “${filter.ref}” is used more than once.`);
    }
    refs.add(filter.ref);
    if (
      filter.columnIndex < -1 ||
      filter.columnIndex >= columns.length ||
      (filter.columnIndex === -1 && columns.length === 0)
    ) {
      issues.push(`${prefix} points at a column that does not exist.`);
    }
    if (ruleNeedsColumn(filter) && filter.columnIndex < 0) {
      issues.push(`${prefix} needs a specific column.`);
    }
    const savedColumnName = filter.columnName?.trim();
    if (savedColumnName && columns[filter.columnIndex] !== savedColumnName) {
      issues.push(
        `${prefix} targets column “${savedColumnName}”, which is not in this dataset. Choose its column again.`,
      );
    }

    if (kind === "jev") {
      if (!filter.question.trim()) issues.push(`${prefix} needs a yes/no question.`);
      if (filter.thresholdsEnabled !== false) {
        const thresholdIssue = thresholdError(filter.yesThreshold, filter.noThreshold);
        if (thresholdIssue) issues.push(`${prefix}: ${thresholdIssue}`);
      }
      if (!!filter.trueCriteria.trim() !== !!filter.falseCriteria.trim()) {
        issues.push(`${prefix} needs both a true criterion and a false criterion, or neither.`);
      }
      continue;
    }

    if (kind === "number") {
      if (parseNumberValue(filter.numberValue ?? "") === null) {
        issues.push(`${prefix} needs a valid comparison number.`);
      }
      if (
        (filter.numberOperator === "between" || filter.numberOperator === "not_between") &&
        parseNumberValue(filter.numberValue2 ?? "") === null
      ) {
        issues.push(`${prefix} needs a second number for the range.`);
      }
    } else if (kind === "text") {
      if (!(filter.textValue ?? "").trim()) {
        issues.push(`${prefix} needs text to match.`);
      }
    } else if (kind === "category") {
      if (normalizeCategoryValues(filter.categoryValues).length === 0) {
        issues.push(`${prefix} needs at least one selected category value.`);
      }
    }
  }
  return issues;
}

export function targetIssues(data: WorkspaceData): string[] {
  const issues: string[] = [];
  const names = new Set<string>();
  const ids = new Set<string>();
  if (data.targets.length > 8) issues.push("Use at most 8 page targets per run.");
  for (const target of data.targets) {
    const prefix = `Target “${target.name || "Untitled"}”`;
    if (!target.name.trim()) issues.push("Every page target needs a name.");
    const normalized = target.name.trim().toLocaleLowerCase();
    if (normalized && names.has(normalized)) {
      issues.push(`Target name “${target.name}” is used more than once.`);
    }
    names.add(normalized);
    if (!target.description.trim()) {
      issues.push(`${prefix} needs a description of what to find on the page.`);
    }
    if (ids.has(target.id)) issues.push(`${prefix} has a duplicate internal id.`);
    ids.add(target.id);
  }
  return issues;
}

export function checkIssues(data: WorkspaceData): string[] {
  const issues: string[] = [];
  if (data.checks.length === 0) issues.push("Add at least one page check.");
  if (data.checks.length > 20) issues.push("Use at most 20 page checks per run.");
  const labels = new Set<string>();
  const refs = new Set<string>();
  const targetIds = new Set(["page", ...data.targets.map((target) => target.id)]);

  for (const check of data.checks) {
    const prefix = `Check “${check.label || "Untitled"}”`;
    if (!check.label.trim()) issues.push("Every page check needs a label.");
    const normalizedLabel = check.label.trim().toLocaleLowerCase();
    if (normalizedLabel && labels.has(normalizedLabel)) {
      issues.push(`Check label “${check.label}” is used more than once.`);
    }
    labels.add(normalizedLabel);
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(check.ref)) {
      issues.push(`${prefix} has an invalid logic reference.`);
    } else if (refs.has(check.ref)) {
      issues.push(`Check reference “${check.ref}” is used more than once.`);
    }
    refs.add(check.ref);
    if (!check.question.trim()) issues.push(`${prefix} needs a yes/no question.`);
    if (!targetIds.has(check.targetId)) {
      issues.push(`${prefix} points at a target that no longer exists.`);
    }
    if (check.thresholdsEnabled !== false) {
      const thresholdIssue = thresholdError(check.yesThreshold, check.noThreshold);
      if (thresholdIssue) issues.push(`${prefix}: ${thresholdIssue}`);
    }
    if (!!check.trueCriteria.trim() !== !!check.falseCriteria.trim()) {
      issues.push(`${prefix} needs both a true criterion and a false criterion, or neither.`);
    }
  }
  return issues;
}

function expressionIssues(
  expressions: WorkspaceData["prefilterExpressions"],
  refs: string[],
  stage: string,
): string[] {
  const issues: string[] = [];
  if (expressions.length > 10) issues.push(`Use at most 10 ${stage} expressions per run.`);
  const names = new Set<string>();
  const ids = new Set<string>();

  for (const expression of expressions) {
    const prefix = `${stage} expression “${expression.name || "Untitled"}”`;
    if (!expression.name.trim()) issues.push(`Every ${stage} expression needs a name.`);
    const normalizedName = expression.name.trim().toLocaleLowerCase();
    if (normalizedName && names.has(normalizedName)) {
      issues.push(`${stage} expression name “${expression.name}” is used more than once.`);
    }
    names.add(normalizedName);
    if (ids.has(expression.id)) issues.push(`${prefix} has a duplicate internal id.`);
    ids.add(expression.id);
    const error = validateLogicRule(
      expression,
      refs,
      `${stage} expression “${expression.name || "Untitled"}”`,
    );
    if (error) issues.push(error);
  }
  return issues;
}

export function logicIssues(data: WorkspaceData): string[] {
  return [
    ...expressionIssues(
      data.prefilterExpressions,
      data.filters.map((filter) => filter.ref),
      "pre-screen",
    ),
    ...expressionIssues(
      data.pageExpressions,
      data.checks.map((check) => check.ref),
      "page",
    ),
  ];
}

export function settingsIssues(data: WorkspaceData): string[] {
  const issues: string[] = [];
  if (!data.settings.model.trim()) issues.push("Choose a TypeSafe model.");
  if (!data.settings.baseUrl.trim()) issues.push("Choose a TypeSafe base URL.");
  if (
    !Number.isFinite(data.settings.delayMs) ||
    data.settings.delayMs < 0 ||
    data.settings.delayMs > 60_000
  ) {
    issues.push("The delay must be between 0 and 60,000 ms.");
  }
  if (
    !Number.isFinite(data.settings.settleMs) ||
    data.settings.settleMs < 0 ||
    data.settings.settleMs > 30_000
  ) {
    issues.push("The settle time must be between 0 and 30,000 ms.");
  }
  if (
    !Number.isFinite(data.settings.maxTextChars) ||
    data.settings.maxTextChars < 1000 ||
    data.settings.maxTextChars > 60_000
  ) {
    issues.push("Max text per target must be between 1,000 and 60,000 characters.");
  }
  return issues;
}

export function prefilterIssues(data: WorkspaceData): string[] {
  return [
    ...dataIssues(data),
    ...filterIssues(data),
    ...logicIssues(data),
    ...settingsIssues(data),
  ];
}

export function screeningIssues(data: WorkspaceData, hasApiKey: boolean): string[] {
  const issues = [
    ...dataIssues(data),
    ...filterIssues(data),
    ...targetIssues(data),
    ...checkIssues(data),
    ...logicIssues(data),
    ...settingsIssues(data),
  ];

  if (!hasApiKey) issues.push("Add your TypeSafe API key in Settings.");
  if (data.rowSelection?.rows.trim()) {
    const parsed = parseRowSelection(
      data.rowSelection.rows,
      data.dataset?.rows.length ?? 0,
    );
    if (!parsed.ok) issues.push(`Rows to screen: ${parsed.error}`);
  }
  if (hasPrefilterConditions(data)) {
    if (prefilterIsStale(data)) {
      issues.push("The pre-screen settings changed after pre-screening. Re-run pre-screening.");
    }
    if (data.prefilter.status !== "done") {
      issues.push("Pre-screen the rows before starting the page run.");
    }
    if (
      data.prefilter.status === "done" &&
      !prefilterIsStale(data) &&
      queueFromPrefilter(data).length === 0
    ) {
      issues.push("No rows passed pre-screening.");
    }
  }
  if (data.run.status === "running") issues.push("A screening run is already in progress.");
  return issues;
}

export function hasPageResults(data: WorkspaceData): boolean {
  return data.rows.some((row) => row.page && row.page.status !== "not_queued");
}
