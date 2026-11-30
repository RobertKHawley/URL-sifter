import {
  DEFAULT_NO_THRESHOLD,
  DEFAULT_SCORE_THRESHOLD,
  DEFAULT_SETTINGS,
  DEFAULT_YES_THRESHOLD,
  MAX_CONTEXT_ENTRY_CHARS,
} from "../../shared/constants";
import {
  filterKind,
  normalizeCategoryMode,
  normalizeCategoryValues,
  normalizeNumberOperator,
  normalizeTextOperator,
} from "../../shared/filterRule";
import type {
  Check,
  ContextEntry,
  ContextMode,
  Filter,
  LogicExpression,
  LogicRule,
  PresetConfig,
  TargetSpec,
  WorkspaceData,
} from "../../shared/types";
import { normalizeSelectorMode } from "../../shared/selector";

export const CONFIG_FILE_VERSION = 1;

export interface PortableConfigFile {
  app: "url-sifter";
  kind: "configuration";
  version: 1;
  name: string;
  exportedAt: string;
  config: PresetConfig;
}

export function configFromWorkspace(data: WorkspaceData): PresetConfig {
  const columns = data.dataset?.columns ?? [];
  return {
    urlColumnIndex: data.urlColumnIndex,
    urlColumnName:
      data.urlColumnIndex !== null ? (columns[data.urlColumnIndex] ?? null) : null,
    dedupeUrls: data.dedupeUrls,
    filters: data.filters.map((filter) => ({
      ...filter,
      columnName:
        filter.columnName?.trim() ||
        (filter.columnIndex >= 0 ? (columns[filter.columnIndex] ?? null) : null),
    })),
    targets: data.targets.map((target) => ({ ...target })),
    checks: data.checks.map((check) => ({ ...check })),
    contexts: data.contexts.map((entry) => ({ ...entry })),
    settings: {
      delayMs: data.settings.delayMs,
      settleMs: data.settings.settleMs,
      maxTextChars: data.settings.maxTextChars,
      onUncertain: data.settings.onUncertain,
      pauseOnMatch: data.settings.pauseOnMatch,
      selectorMode: data.settings.selectorMode,
    },
    prefilterExpressions: data.prefilterExpressions.map((expression) => ({ ...expression })),
    pageExpressions: data.pageExpressions.map((expression) => ({ ...expression })),
    reuseCachedLinks: data.reuseCachedLinks,
  };
}

export function buildConfigFile(
  name: string,
  config: PresetConfig,
  now = Date.now(),
): PortableConfigFile {
  return {
    app: "url-sifter",
    kind: "configuration",
    version: CONFIG_FILE_VERSION,
    name: cleanName(name),
    exportedAt: new Date(now).toISOString(),
    config,
  };
}

export function serializeConfigFile(
  name: string,
  config: PresetConfig,
  now = Date.now(),
): string {
  return JSON.stringify(buildConfigFile(name, config, now), null, 2);
}

export function configFileName(name: string): string {
  const slug = cleanName(name)
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^url-sifter(?:-|$)/, "")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `url-sifter-${slug || "configuration"}.json`;
}

export function parseConfigFile(text: string): { name: string; config: PresetConfig } {
  let raw: unknown;
  try {
    raw = JSON.parse(stripCodeFence(text));
  } catch {
    throw new Error("That file is not valid JSON.");
  }
  if (!isRecord(raw)) throw new Error("That file does not contain a configuration.");
  if (raw.app !== "url-sifter" || raw.kind !== "configuration") {
    throw new Error("That file is not a URL Sifter configuration export.");
  }
  if (raw.version !== CONFIG_FILE_VERSION) {
    throw new Error(
      `Configuration version ${String(raw.version ?? "unknown")} is not supported. Expected version ${CONFIG_FILE_VERSION}.`,
    );
  }
  if (!isRecord(raw.config)) throw new Error("The configuration export has no configuration.");

  return {
    name: cleanName(raw.name, "Imported configuration"),
    config: normalizeConfig(raw.config),
  };
}

function normalizeConfig(config: Record<string, unknown>): PresetConfig {
  const source = config;
  return {
    urlColumnIndex:
      typeof source.urlColumnIndex === "number" &&
      Number.isFinite(source.urlColumnIndex) &&
      source.urlColumnIndex >= 0
        ? Math.trunc(source.urlColumnIndex)
        : null,
    urlColumnName:
      typeof source.urlColumnName === "string" && source.urlColumnName.trim()
        ? source.urlColumnName.trim()
        : null,
    dedupeUrls: source.dedupeUrls === undefined ? true : source.dedupeUrls === true,
    filters: normalizeList(source.filters, "filter", normalizeFilter),
    targets: normalizeList(source.targets, "target", normalizeTarget),
    checks: normalizeList(source.checks, "check", normalizeCheck),
    contexts: Array.isArray(source.contexts)
      ? normalizeList(source.contexts, "context", normalizeContextEntry)
      : undefined,
    settings: normalizeSettings(source.settings),
    prefilterExpressions: Array.isArray(source.prefilterExpressions)
      ? normalizeList(source.prefilterExpressions, "pre-screen expression", normalizeExpression)
      : undefined,
    pageExpressions: Array.isArray(source.pageExpressions)
      ? normalizeList(source.pageExpressions, "page expression", normalizeExpression)
      : undefined,
    prefilterRule: normalizeLegacyRule(source.prefilterRule),
    pageRule: normalizeLegacyRule(source.pageRule),
    reuseCachedLinks: source.reuseCachedLinks === true,
  };
}

function normalizeSettings(value: unknown): PresetConfig["settings"] {
  const source = isRecord(value) ? value : {};
  return {
    delayMs: finiteNumber(source.delayMs, DEFAULT_SETTINGS.delayMs),
    settleMs: finiteNumber(source.settleMs, DEFAULT_SETTINGS.settleMs),
    maxTextChars: finiteNumber(source.maxTextChars, DEFAULT_SETTINGS.maxTextChars),
    onUncertain: source.onUncertain === "pass" ? "pass" : "skip",
    pauseOnMatch:
      source.pauseOnMatch === undefined ? DEFAULT_SETTINGS.pauseOnMatch : source.pauseOnMatch === true,
    selectorMode: normalizeSelectorMode(source.selectorMode),
  };
}

function normalizeContextMode(
  mode: unknown,
  context: string,
  contextIds: string[],
): ContextMode {
  if (mode === "saved" && contextIds.length > 0) return "saved";
  if (mode === "custom" && context.trim()) return "custom";
  if (mode === "none") return "none";
  if (contextIds.length > 0) return "saved";
  return context.trim() ? "custom" : "none";
}

function normalizeContextIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [
    ...new Set(
      value
        .filter((id): id is string => typeof id === "string" && Boolean(id.trim()))
        .map((id) => id.trim()),
    ),
  ];
}

function normalizeFilter(value: unknown, index: number): Filter | null {
  if (!isRecord(value)) return null;
  const context = stringValue(value.context);
  const contextIds = normalizeContextIds(value.contextIds);
  const kind = filterKind({ kind: value.kind as Filter["kind"] });
  return {
    id: stringValue(value.id, `filter_import_${index + 1}`),
    ref: stringValue(value.ref, `f${index + 1}`),
    label: stringValue(value.label, `Filter ${index + 1}`),
    columnIndex:
      typeof value.columnIndex === "number" && Number.isFinite(value.columnIndex)
        ? Math.trunc(value.columnIndex)
        : -1,
    columnName:
      typeof value.columnName === "string" && value.columnName.trim()
        ? value.columnName.trim()
        : null,
    kind,
    question: stringValue(value.question),
    contextMode: normalizeContextMode(value.contextMode, context, contextIds),
    context,
    contextIds,
    trueCriteria: stringValue(value.trueCriteria),
    falseCriteria: stringValue(value.falseCriteria),
    yesThreshold: finiteNumber(value.yesThreshold, DEFAULT_YES_THRESHOLD),
    noThreshold: finiteNumber(value.noThreshold, DEFAULT_NO_THRESHOLD),
    inverted: value.inverted === true,
    thresholdsEnabled: value.thresholdsEnabled !== false,
    numberOperator: normalizeNumberOperator(value.numberOperator),
    numberValue: stringValue(value.numberValue),
    numberValue2: stringValue(value.numberValue2),
    textOperator: normalizeTextOperator(value.textOperator),
    textValue: stringValue(value.textValue),
    textCaseSensitive: value.textCaseSensitive === true,
    categoryMode: normalizeCategoryMode(value.categoryMode),
    categoryValues: normalizeCategoryValues(value.categoryValues),
  };
}

function normalizeTarget(value: unknown, index: number): TargetSpec | null {
  if (!isRecord(value)) return null;
  return {
    id: stringValue(value.id, `target_import_${index + 1}`),
    name: stringValue(value.name, `Target ${index + 1}`),
    description: stringValue(value.description),
  };
}

function normalizeCheck(value: unknown, index: number): Check | null {
  if (!isRecord(value)) return null;
  const context = stringValue(value.context);
  const contextIds = normalizeContextIds(value.contextIds);
  return {
    id: stringValue(value.id, `check_import_${index + 1}`),
    ref: stringValue(value.ref, `c${index + 1}`),
    label: stringValue(value.label, `Check ${index + 1}`),
    targetId: stringValue(value.targetId, "page"),
    question: stringValue(value.question),
    contextMode: normalizeContextMode(value.contextMode, context, contextIds),
    context,
    contextIds,
    trueCriteria: stringValue(value.trueCriteria),
    falseCriteria: stringValue(value.falseCriteria),
    yesThreshold: finiteNumber(value.yesThreshold, DEFAULT_YES_THRESHOLD),
    noThreshold: finiteNumber(value.noThreshold, DEFAULT_NO_THRESHOLD),
    inverted: value.inverted === true,
    thresholdsEnabled: value.thresholdsEnabled !== false,
  };
}

function normalizeContextEntry(value: unknown, index: number): ContextEntry | null {
  if (!isRecord(value)) return null;
  const text = stringValue(value.text);
  if (!text.trim()) return null;
  const now = Date.now();
  return {
    id: stringValue(value.id, `context_import_${index + 1}`),
    name: stringValue(value.name, `Context ${index + 1}`).trim().slice(0, 80) ||
      `Context ${index + 1}`,
    text: text.slice(0, MAX_CONTEXT_ENTRY_CHARS),
    createdAt: timestampValue(value.createdAt, now),
    updatedAt: timestampValue(value.updatedAt, now),
  };
}

function normalizeExpression(value: unknown, index: number): LogicExpression | null {
  if (!isRecord(value)) return null;
  return {
    id: stringValue(value.id, `expression_import_${index + 1}`),
    name: stringValue(value.name, `Expression ${index + 1}`),
    expression: stringValue(value.expression),
    scoreThreshold: finiteNumber(value.scoreThreshold, DEFAULT_SCORE_THRESHOLD),
  };
}

function normalizeLegacyRule(value: unknown): LogicRule | undefined {
  if (!isRecord(value)) return undefined;
  return {
    expression: stringValue(value.expression),
    scoreThreshold: finiteNumber(value.scoreThreshold, DEFAULT_SCORE_THRESHOLD),
  };
}

function normalizeList<T>(
  value: unknown,
  label: string,
  normalize: (item: unknown, index: number) => T | null,
): T[] {
  if (!Array.isArray(value)) throw new Error(`The configuration is missing its ${label} list.`);
  return value.map((item, index) => {
    const normalized = normalize(item, index);
    if (!normalized) {
      throw new Error(`The configuration has an invalid ${label} entry at position ${index + 1}.`);
    }
    return normalized;
  });
}

function stripCodeFence(value: string): string {
  const trimmed = value.replace(/^\uFEFF/, "").trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced?.[1]?.trim() ?? trimmed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function timestampValue(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return fallback;
}

function cleanName(value: unknown, fallback = "Screening configuration"): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim().slice(0, 80);
  return trimmed || fallback;
}
