import { create } from "zustand";
import {
  DEFAULT_NO_THRESHOLD,
  DEFAULT_SCORE_THRESHOLD,
  DEFAULT_SETTINGS,
  DEFAULT_YES_THRESHOLD,
  MAX_CONTEXT_ENTRIES,
  MAX_CONTEXT_ENTRY_CHARS,
} from "../../shared/constants";
import { dedupeDatasetRows, parseTsv } from "../../shared/dataset";
import { normalizeLogicExpressions } from "../../shared/logic";
import { normalizeSelectorMode } from "../../shared/selector";
import type {
  CachedLinkReuse,
  Check,
  ContextEntry,
  Dataset,
  Filter,
  LogicExpression,
  OperationProgress,
  PersistedWorkspace,
  PresetConfig,
  QuestionContext,
  RowState,
  RunState,
  ScreeningPreset,
  Settings,
  StepId,
  TargetSpec,
  WorkspaceData,
} from "../../shared/types";

let counter = 0;

export function makeId(prefix: string): string {
  counter += 1;
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${counter}`;
}

export function emptyProgress(): OperationProgress {
  return { status: "idle", completed: 0, total: 0 };
}

export function emptyRun(): RunState {
  return { status: "idle", queue: [], index: 0 };
}

function clearedScreeningResults(
  state: Pick<WorkspaceData, "rows">,
): Pick<WorkspaceData, "rows" | "prefilter" | "run"> {
  return clearedResultsForRowCount(state.rows.length);
}

function clearedResultsForRowCount(
  rowCount: number,
): Pick<WorkspaceData, "rows" | "prefilter" | "run"> {
  return {
    rows: Array.from({ length: rowCount }, () => ({})),
    prefilter: emptyProgress(),
    run: emptyRun(),
  };
}

/** Recover the full, pre-deduplication table from the original source text. */
function fullDatasetFor(
  state: Pick<WorkspaceData, "sourceText" | "dataset">,
): Dataset | null {
  if (state.sourceText.trim()) {
    try {
      return parseTsv(state.sourceText);
    } catch {
      // Fall through to the current dataset.
    }
  }
  return state.dataset;
}

function datasetForSettings(
  source: Pick<WorkspaceData, "sourceText" | "dataset">,
  urlColumnIndex: number | null,
  dedupeUrls: boolean,
): Dataset | null {
  const full = fullDatasetFor(source);
  if (!full || !dedupeUrls || urlColumnIndex === null) return full;
  return dedupeDatasetRows(full, urlColumnIndex).dataset;
}

function sameDataset(first: Dataset | null, second: Dataset | null): boolean {
  if (first === second) return true;
  if (!first || !second) return false;
  if (first.columns.length !== second.columns.length) return false;
  if (first.rows.length !== second.rows.length) return false;
  if (first.columns.some((column, index) => column !== second.columns[index])) return false;
  return first.rows.every((row, rowIndex) =>
    row.every((cell, cellIndex) => cell === (second.rows[rowIndex]?.[cellIndex] ?? "")),
  );
}

export function emptyWorkspace(): WorkspaceData {
  return {
    sourceText: "",
    dataset: null,
    urlColumnIndex: null,
    dedupeUrls: true,
    filters: [],
    targets: [],
    checks: [],
    contexts: [],
    prefilterExpressions: [],
    pageExpressions: [],
    reuseCachedLinks: false,
    settings: { ...DEFAULT_SETTINGS },
    rows: [],
    prefilter: emptyProgress(),
    run: emptyRun(),
    activeStep: "data",
  };
}

function nextRef(prefix: "f" | "c", items: Array<{ ref?: string }>): string {
  const refs = new Set(items.map((item) => item.ref));
  let index = 1;
  while (refs.has(`${prefix}${index}`)) index += 1;
  return `${prefix}${index}`;
}

function newFilter(index: number, columns: string[], filters: Filter[]): Filter {
  const columnIndex = columns.length > 0 ? 0 : -1;
  return {
    id: makeId("filter"),
    ref: nextRef("f", filters),
    label: `Filter ${index + 1}`,
    columnIndex,
    columnName: columnIndex >= 0 ? (columns[columnIndex] ?? null) : null,
    kind: "jev",
    question: "",
    context: "",
    contextMode: "none",
    contextIds: [],
    trueCriteria: "",
    falseCriteria: "",
    yesThreshold: DEFAULT_YES_THRESHOLD,
    noThreshold: DEFAULT_NO_THRESHOLD,
    inverted: false,
    thresholdsEnabled: true,
    numberOperator: "gt",
    numberValue: "",
    numberValue2: "",
    textOperator: "contains",
    textValue: "",
    textCaseSensitive: false,
    categoryMode: "include",
    categoryValues: [],
  };
}

function newTarget(index: number): TargetSpec {
  return {
    id: makeId("target"),
    name: `Target ${index + 1}`,
    description: "",
  };
}

function newCheck(index: number, checks: Check[]): Check {
  return {
    id: makeId("check"),
    ref: nextRef("c", checks),
    label: `Check ${index + 1}`,
    targetId: "page",
    question: "",
    context: "",
    contextMode: "none",
    contextIds: [],
    trueCriteria: "",
    falseCriteria: "",
    yesThreshold: DEFAULT_YES_THRESHOLD,
    noThreshold: DEFAULT_NO_THRESHOLD,
    inverted: false,
    thresholdsEnabled: true,
  };
}

function newExpression(expressions: LogicExpression[]): LogicExpression {
  const used = new Set(expressions.map((expression) => expression.name.trim().toLocaleLowerCase()));
  let number = 1;
  while (used.has(`expression ${number}`)) number += 1;
  return {
    id: makeId("expression"),
    name: `Expression ${number}`,
    expression: "",
    scoreThreshold: DEFAULT_SCORE_THRESHOLD,
  };
}

function duplicateLabel(label: string, existing: string[], fallback: string): string {
  const base = label.trim() || fallback;
  const used = new Set(
    existing.map((item) => item.trim().toLocaleLowerCase()).filter(Boolean),
  );
  let candidate = `${base} copy`;
  let number = 2;
  while (used.has(candidate.toLocaleLowerCase())) {
    candidate = `${base} copy ${number}`;
    number += 1;
  }
  return candidate;
}

function moveById<T extends { id: string }>(items: T[], id: string, direction: -1 | 1): T[] {
  const index = items.findIndex((item) => item.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= items.length) return items;
  const next = items.slice();
  const current = next[index]!;
  next[index] = next[target]!;
  next[target] = current;
  return next;
}

function resolveUrlColumn(
  columnName: string | null | undefined,
  savedIndex: number | null,
  columns: string[],
): number | null {
  const name = columnName?.trim();
  if (name) {
    const index = columns.indexOf(name);
    return index >= 0 ? index : null;
  }
  if (savedIndex !== null && savedIndex >= 0 && savedIndex < columns.length) {
    return savedIndex;
  }
  return null;
}

function resolveFilterColumns(
  filters: Filter[],
  targetColumns: string[],
  fallbackColumns: string[] = targetColumns,
): Filter[] {
  return filters.map((filter) => {
    const savedName =
      filter.columnName?.trim() ||
      (filter.columnIndex >= 0
        ? (fallbackColumns[filter.columnIndex] ?? "").trim()
        : "");
    if (!savedName) {
      return { ...filter, columnIndex: -1, columnName: null };
    }
    const index = targetColumns.indexOf(savedName);
    return {
      ...filter,
      columnIndex: index >= 0 ? index : -1,
      columnName: savedName,
    };
  });
}

function migrateRefs<T extends { ref?: string }>(
  items: T[],
  prefix: "f" | "c",
): Array<T & { ref: string }> {
  const used = new Set<string>();
  return items.map((item) => {
    let ref =
      typeof item.ref === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(item.ref)
        ? item.ref
        : `${prefix}1`;
    let suffix = 1;
    while (used.has(ref)) {
      suffix += 1;
      ref = `${prefix}${suffix}`;
    }
    used.add(ref);
    return { ...item, ref };
  });
}

function rebindContextReferences<T extends QuestionContext>(
  items: T[],
  contexts: ContextEntry[],
): T[] {
  const available = new Set(contexts.map((entry) => entry.id));
  return items.map((item) => {
    if (!item.contextIds?.length) return item;
    const contextIds = item.contextIds.filter((id) => available.has(id));
    if (contextIds.length === item.contextIds.length) return item;
    return {
      ...item,
      contextIds,
      contextMode:
        item.contextMode === "saved" && contextIds.length === 0
          ? "none"
          : item.contextMode,
    };
  });
}

function removeContextReference<T extends QuestionContext>(item: T, id: string): T {
  if (!item.contextIds?.includes(id)) return item;
  const contextIds = item.contextIds.filter((candidate) => candidate !== id);
  return {
    ...item,
    contextIds,
    contextMode:
      item.contextMode === "saved" && contextIds.length === 0
        ? "none"
        : item.contextMode,
  };
}

function uniqueContextName(name: string, contexts: ContextEntry[]): string {
  const used = new Set(contexts.map((entry) => entry.name.trim().toLocaleLowerCase()));
  let candidate = name;
  let suffix = 2;
  while (used.has(candidate.toLocaleLowerCase())) {
    candidate = `${name} ${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function normalizeContextEntries(value: unknown): ContextEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: ContextEntry[] = [];
  const ids = new Set<string>();
  value.forEach((item, index) => {
    if (!item || typeof item !== "object") return;
    const source = item as Partial<ContextEntry>;
    if (typeof source.text !== "string" || !source.text.trim()) return;
    let id =
      typeof source.id === "string" && source.id.trim()
        ? source.id.trim()
        : `context_restored_${index + 1}`;
    while (ids.has(id)) id = `${id}_${index + 1}`;
    ids.add(id);
    const now = Date.now();
    entries.push({
      id,
      name:
        typeof source.name === "string" && source.name.trim()
          ? source.name.trim().slice(0, 80)
          : `Context ${index + 1}`,
      text: source.text.slice(0, MAX_CONTEXT_ENTRY_CHARS),
      createdAt: typeof source.createdAt === "number" ? source.createdAt : now,
      updatedAt: typeof source.updatedAt === "number" ? source.updatedAt : now,
    });
  });
  return entries.slice(0, MAX_CONTEXT_ENTRIES);
}

function updateRow(
  rows: RowState[],
  index: number,
  updater: (row: RowState) => RowState,
): RowState[] {
  if (index < 0 || index >= rows.length) return rows;
  const next = rows.slice();
  next[index] = updater(next[index] ?? {});
  return next;
}

interface WorkspaceStore extends WorkspaceData {
  hydrated: boolean;
  hydrate: (record: PersistedWorkspace | null, dataset: Dataset | null) => void;
  setActiveStep: (step: StepId) => void;
  applyDataset: (sourceText: string, dataset: Dataset) => void;
  clearDataset: () => void;
  clearWorkspace: () => void;
  setUrlColumnIndex: (index: number | null) => void;
  setDedupeUrls: (value: boolean) => void;
  addFilter: () => void;
  updateFilter: (id: string, patch: Partial<Filter>) => void;
  removeFilter: (id: string) => void;
  moveFilter: (id: string, direction: -1 | 1) => void;
  duplicateFilter: (id: string) => void;
  addTarget: () => void;
  updateTarget: (id: string, patch: Partial<TargetSpec>) => void;
  removeTarget: (id: string) => void;
  addCheck: () => void;
  updateCheck: (id: string, patch: Partial<Check>) => void;
  removeCheck: (id: string) => void;
  moveCheck: (id: string, direction: -1 | 1) => void;
  duplicateCheck: (id: string) => void;
  addContext: (input: { name: string; text: string }) => void;
  updateContext: (id: string, patch: { name?: string; text?: string }) => void;
  removeContext: (id: string) => void;
  addPrefilterExpression: () => void;
  updatePrefilterExpression: (id: string, patch: Partial<LogicExpression>) => void;
  removePrefilterExpression: (id: string) => void;
  movePrefilterExpression: (id: string, direction: -1 | 1) => void;
  duplicatePrefilterExpression: (id: string) => void;
  addPageExpression: () => void;
  updatePageExpression: (id: string, patch: Partial<LogicExpression>) => void;
  removePageExpression: (id: string) => void;
  movePageExpression: (id: string, direction: -1 | 1) => void;
  duplicatePageExpression: (id: string) => void;
  setReuseCachedLinks: (value: boolean) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  applyConfig: (config: PresetConfig) => void;
  applyPreset: (preset: ScreeningPreset) => void;
  resetResults: () => void;
  startPrefilter: (total: number, signature: string) => void;
  updatePrefilterProgress: (patch: Partial<OperationProgress>) => void;
  finishPrefilter: (status: OperationProgress["status"], error?: string) => void;
  setPrefilterRow: (index: number, row: RowState["prefilter"]) => void;
  setCachedLink: (index: number, cachedLink: CachedLinkReuse | undefined) => void;
  preparePageRun: (queue: number[], signature: string) => void;
  updateRun: (patch: Partial<RunState>) => void;
  setPageRow: (index: number, page: RowState["page"]) => void;
  updatePageRow: (index: number, updater: (page: NonNullable<RowState["page"]>) => NonNullable<RowState["page"]>) => void;
  resetPageRow: (index: number) => void;
}

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => ({
  ...emptyWorkspace(),
  hydrated: false,

  hydrate: (record, dataset) => {
    if (!record) {
      set({ ...emptyWorkspace(), hydrated: true });
      return;
    }

    const resolvedUrlColumn =
      record.urlColumnIndex !== null &&
      dataset &&
      record.urlColumnIndex >= 0 &&
      record.urlColumnIndex < dataset.columns.length
        ? record.urlColumnIndex
        : null;
    const dedupeUrls = record.dedupeUrls ?? true;
    const hydratedDataset =
      dataset && dedupeUrls && resolvedUrlColumn !== null
        ? dedupeDatasetRows(dataset, resolvedUrlColumn).dataset
        : dataset;
    const rowCount = hydratedDataset?.rows.length ?? 0;
    const rows = Array.from({ length: rowCount }, (_, index) => record.rows[index] ?? ({} as RowState));
    const run: RunState = { ...emptyRun(), ...record.run };
    run.retryingRow = undefined;
    if (run.status === "running") {
      run.status = "paused_user";
      run.currentRow = undefined;
      run.note = "The extension tab was closed while screening. Click Continue to resume.";
    }
    for (let index = 0; index < rows.length; index += 1) {
      if (rows[index]?.page?.status === "visiting") {
        rows[index] = {
          ...rows[index],
          page: { ...rows[index].page!, status: "queued" },
        };
      }
    }
    run.queue = Array.isArray(run.queue)
      ? run.queue.filter((index) => Number.isInteger(index) && index >= 0 && index < rowCount)
      : [];

    const prefilter: OperationProgress = { ...emptyProgress(), ...record.prefilter };
    if (prefilter.status === "running") {
      prefilter.status = "cancelled";
      prefilter.error = "Pre-screening was interrupted when the extension tab closed.";
    }

    const prefilterExpressions = normalizeLogicExpressions(
      record.prefilterExpressions,
      record.prefilterRule,
      "expr_prefilter_legacy",
    );
    const pageExpressions = normalizeLogicExpressions(
      record.pageExpressions,
      record.pageRule,
      "expr_page_legacy",
    );
    const contexts = normalizeContextEntries(record.contexts);
    const filters = rebindContextReferences(
      resolveFilterColumns(
        Array.isArray(record.filters) ? migrateRefs(record.filters, "f") : [],
        hydratedDataset?.columns ?? [],
      ),
      contexts,
    );
    const migratedRows = rows.map((row) => {
      let next = row;
      if (
        !Array.isArray(record.prefilterExpressions) &&
        prefilterExpressions.length === 1 &&
        row.prefilter?.rule &&
        !row.prefilter.rules
      ) {
        next = {
          ...next,
          prefilter: {
            ...row.prefilter,
            rules: { [prefilterExpressions[0]!.id]: row.prefilter.rule },
          },
        };
      }
      if (
        !Array.isArray(record.pageExpressions) &&
        pageExpressions.length === 1 &&
        row.page?.rule &&
        !row.page.rules
      ) {
        next = {
          ...next,
          page: {
            ...next.page!,
            rules: { [pageExpressions[0]!.id]: row.page.rule },
          },
        };
      }
      return next;
    });

    set({
      ...emptyWorkspace(),
      sourceText: record.sourceText,
      dataset: hydratedDataset,
      urlColumnIndex: resolvedUrlColumn,
      dedupeUrls,
      filters,
      targets: Array.isArray(record.targets) ? record.targets : [],
      checks: Array.isArray(record.checks)
        ? rebindContextReferences(migrateRefs(record.checks, "c"), contexts)
        : [],
      contexts,
      prefilterExpressions,
      pageExpressions,
      reuseCachedLinks: record.reuseCachedLinks ?? false,
      settings: {
        ...DEFAULT_SETTINGS,
        ...record.settings,
        selectorMode: normalizeSelectorMode(record.settings?.selectorMode),
      },
      rows: migratedRows,
      prefilter,
      run,
      activeStep: hydratedDataset ? (record.activeStep ?? "data") : "data",
      hydrated: true,
    });
  },

  setActiveStep: (activeStep) => set({ activeStep }),

  applyDataset: (sourceText, dataset) => {
    const state = get();
    const previousColumns = state.dataset?.columns ?? [];
    const previousUrlName =
      state.urlColumnIndex !== null
        ? (previousColumns[state.urlColumnIndex]?.trim() ?? null)
        : null;
    const urlColumnIndex = resolveUrlColumn(previousUrlName, null, dataset.columns);
    const nextDataset =
      state.dedupeUrls && urlColumnIndex !== null
        ? dedupeDatasetRows(dataset, urlColumnIndex).dataset
        : dataset;
    set({
      sourceText,
      dataset: nextDataset,
      urlColumnIndex,
      filters: resolveFilterColumns(state.filters, dataset.columns, previousColumns),
      rows: nextDataset.rows.map(() => ({})),
      prefilter: emptyProgress(),
      run: emptyRun(),
      activeStep: "data",
    });
  },

  clearDataset: () =>
    set({
      sourceText: "",
      dataset: null,
      urlColumnIndex: null,
      filters: [],
      prefilterExpressions: [],
      rows: [],
      prefilter: emptyProgress(),
      run: emptyRun(),
      activeStep: "data",
    }),

  clearWorkspace: () =>
    set((state) => ({
      ...emptyWorkspace(),
      settings: { ...state.settings },
      hydrated: true,
    })),

  setUrlColumnIndex: (urlColumnIndex) =>
    set((state) => {
      const dataset = datasetForSettings(state, urlColumnIndex, state.dedupeUrls);
      return {
        urlColumnIndex,
        dataset,
        ...clearedResultsForRowCount(dataset?.rows.length ?? 0),
      };
    }),
  setDedupeUrls: (dedupeUrls) =>
    set((state) => {
      const dataset = datasetForSettings(state, state.urlColumnIndex, dedupeUrls);
      return {
        dedupeUrls,
        dataset,
        ...clearedResultsForRowCount(dataset?.rows.length ?? 0),
      };
    }),

  addFilter: () => {
    const { filters, dataset } = get();
    set((state) => ({
      filters: [
        ...filters,
        newFilter(filters.length, dataset?.columns ?? [], filters),
      ],
      ...clearedScreeningResults(state),
    }));
  },

  updateFilter: (id, patch) =>
    set((state) => {
      const columns = state.dataset?.columns ?? [];
      const nextPatch: Partial<Filter> = { ...patch };
      if (patch.columnIndex !== undefined) {
        nextPatch.columnName =
          patch.columnIndex >= 0 ? (columns[patch.columnIndex] ?? null) : null;
      }
      return {
        filters: state.filters.map((filter) =>
          filter.id === id ? { ...filter, ...nextPatch } : filter,
        ),
        ...clearedScreeningResults(state),
      };
    }),

  removeFilter: (id) =>
    set((state) => ({
      filters: state.filters.filter((filter) => filter.id !== id),
      ...clearedScreeningResults(state),
    })),

  moveFilter: (id, direction) =>
    set((state) => ({
      filters: moveById(state.filters, id, direction),
      ...clearedScreeningResults(state),
    })),

  duplicateFilter: (id) => {
    const { filters } = get();
    const index = filters.findIndex((filter) => filter.id === id);
    const source = filters[index];
    if (!source) return;
    const copy: Filter = {
      ...source,
      id: makeId("filter"),
      ref: nextRef("f", filters),
      label: duplicateLabel(
        source.label,
        filters.map((filter) => filter.label),
        `Filter ${filters.length + 1}`,
      ),
    };
    const next = filters.slice();
    next.splice(index + 1, 0, copy);
    set((state) => ({ filters: next, ...clearedScreeningResults(state) }));
  },

  addTarget: () => {
    const { targets } = get();
    set({ targets: [...targets, newTarget(targets.length)] });
  },

  updateTarget: (id, patch) =>
    set((state) => ({
      targets: state.targets.map((target) => (target.id === id ? { ...target, ...patch } : target)),
    })),

  removeTarget: (id) =>
    set((state) => ({
      targets: state.targets.filter((target) => target.id !== id),
      checks: state.checks.map((check) =>
        check.targetId === id ? { ...check, targetId: "page" } : check,
      ),
    })),

  addCheck: () => {
    const { checks } = get();
    set({ checks: [...checks, newCheck(checks.length, checks)] });
  },

  updateCheck: (id, patch) =>
    set((state) => ({
      checks: state.checks.map((check) => (check.id === id ? { ...check, ...patch } : check)),
    })),

  removeCheck: (id) =>
    set((state) => ({ checks: state.checks.filter((check) => check.id !== id) })),

  moveCheck: (id, direction) =>
    set((state) => ({ checks: moveById(state.checks, id, direction) })),

  duplicateCheck: (id) => {
    const { checks } = get();
    const index = checks.findIndex((check) => check.id === id);
    const source = checks[index];
    if (!source) return;
    const copy: Check = {
      ...source,
      id: makeId("check"),
      ref: nextRef("c", checks),
      label: duplicateLabel(
        source.label,
        checks.map((check) => check.label),
        "Check copy",
      ),
    };
    const next = checks.slice();
    next.splice(index + 1, 0, copy);
    set({ checks: next });
  },

  addContext: (input) => {
    const name = input.name.trim().slice(0, 80);
    const text = input.text.trim().slice(0, MAX_CONTEXT_ENTRY_CHARS);
    if (!name || !text) return;
    const now = Date.now();
    set((state) => {
      if (state.contexts.length >= MAX_CONTEXT_ENTRIES) return state;
      return {
        contexts: [
          ...state.contexts,
          {
            id: makeId("context"),
            name: uniqueContextName(name, state.contexts),
            text,
            createdAt: now,
            updatedAt: now,
          },
        ],
      };
    });
  },

  updateContext: (id, patch) =>
    set((state) => ({
      contexts: state.contexts.map((entry) =>
        entry.id === id
          ? {
              ...entry,
              name:
                patch.name === undefined
                  ? entry.name
                  : patch.name.trim().slice(0, 80) || entry.name,
              text:
                patch.text === undefined
                  ? entry.text
                  : patch.text.slice(0, MAX_CONTEXT_ENTRY_CHARS),
              updatedAt: Date.now(),
            }
          : entry,
      ),
    })),

  removeContext: (id) =>
    set((state) => ({
      contexts: state.contexts.filter((entry) => entry.id !== id),
      filters: state.filters.map((filter) => removeContextReference(filter, id)),
      checks: state.checks.map((check) => removeContextReference(check, id)),
    })),

  addPrefilterExpression: () =>
    set((state) => ({
      prefilterExpressions: [...state.prefilterExpressions, newExpression(state.prefilterExpressions)],
      ...clearedScreeningResults(state),
    })),

  updatePrefilterExpression: (id, patch) =>
    set((state) => ({
      prefilterExpressions: state.prefilterExpressions.map((expression) =>
        expression.id === id ? { ...expression, ...patch } : expression,
      ),
      ...clearedScreeningResults(state),
    })),

  removePrefilterExpression: (id) =>
    set((state) => ({
      prefilterExpressions: state.prefilterExpressions.filter(
        (expression) => expression.id !== id,
      ),
      ...clearedScreeningResults(state),
    })),

  movePrefilterExpression: (id, direction) =>
    set((state) => ({
      prefilterExpressions: moveById(state.prefilterExpressions, id, direction),
      ...clearedScreeningResults(state),
    })),

  duplicatePrefilterExpression: (id) => {
    const { prefilterExpressions } = get();
    const index = prefilterExpressions.findIndex((expression) => expression.id === id);
    const source = prefilterExpressions[index];
    if (!source) return;
    const copy: LogicExpression = {
      ...source,
      id: makeId("expression"),
      name: duplicateLabel(
        source.name,
        prefilterExpressions.map((expression) => expression.name),
        "Expression copy",
      ),
    };
    const next = prefilterExpressions.slice();
    next.splice(index + 1, 0, copy);
    set((state) => ({
      prefilterExpressions: next,
      ...clearedScreeningResults(state),
    }));
  },

  addPageExpression: () =>
    set((state) => ({
      pageExpressions: [...state.pageExpressions, newExpression(state.pageExpressions)],
    })),

  updatePageExpression: (id, patch) =>
    set((state) => ({
      pageExpressions: state.pageExpressions.map((expression) =>
        expression.id === id ? { ...expression, ...patch } : expression,
      ),
    })),

  removePageExpression: (id) =>
    set((state) => ({
      pageExpressions: state.pageExpressions.filter((expression) => expression.id !== id),
    })),

  movePageExpression: (id, direction) =>
    set((state) => ({
      pageExpressions: moveById(state.pageExpressions, id, direction),
    })),

  duplicatePageExpression: (id) => {
    const { pageExpressions } = get();
    const index = pageExpressions.findIndex((expression) => expression.id === id);
    const source = pageExpressions[index];
    if (!source) return;
    const copy: LogicExpression = {
      ...source,
      id: makeId("expression"),
      name: duplicateLabel(
        source.name,
        pageExpressions.map((expression) => expression.name),
        "Expression copy",
      ),
    };
    const next = pageExpressions.slice();
    next.splice(index + 1, 0, copy);
    set({ pageExpressions: next });
  },

  setReuseCachedLinks: (reuseCachedLinks) =>
    set((state) => ({ reuseCachedLinks, ...clearedScreeningResults(state) })),

  updateSettings: (patch) =>
    set((state) => {
      const changesPrefilter = ["baseUrl", "model", "onUncertain"].some(
        (key) => key in patch,
      );
      return {
        settings: { ...state.settings, ...patch },
        ...(changesPrefilter ? clearedScreeningResults(state) : {}),
      };
    }),

  applyConfig: (config) => {
    const state = get();
    const columns = state.dataset?.columns ?? [];
    const contexts = normalizeContextEntries(config.contexts ?? state.contexts);
    const urlColumnIndex = resolveUrlColumn(
      config.urlColumnName,
      config.urlColumnIndex,
      columns,
    );
    const dedupeUrls = config.dedupeUrls ?? true;
    const nextDataset = datasetForSettings(state, urlColumnIndex, dedupeUrls);
    const datasetChanged = !sameDataset(nextDataset, state.dataset);
    set({
      dataset: nextDataset,
      urlColumnIndex,
      dedupeUrls,
      ...(datasetChanged
        ? clearedResultsForRowCount(nextDataset?.rows.length ?? 0)
        : {}),
      filters: rebindContextReferences(
        resolveFilterColumns(
          migrateRefs(config.filters, "f"),
          columns,
        ),
        contexts,
      ),
      targets: config.targets.map((target) => ({ ...target })),
      checks: rebindContextReferences(migrateRefs(config.checks, "c"), contexts),
      contexts,
      prefilterExpressions: normalizeLogicExpressions(
        config.prefilterExpressions,
        config.prefilterRule,
        "expr_prefilter_preset_legacy",
      ),
      pageExpressions: normalizeLogicExpressions(
        config.pageExpressions,
        config.pageRule,
        "expr_page_preset_legacy",
      ),
      reuseCachedLinks: config.reuseCachedLinks ?? false,
      settings: {
        ...state.settings,
        delayMs: config.settings.delayMs,
        settleMs: config.settings.settleMs,
        maxTextChars: config.settings.maxTextChars,
        onUncertain: config.settings.onUncertain,
        pauseOnMatch: config.settings.pauseOnMatch ?? true,
        selectorMode: normalizeSelectorMode(
          config.settings.selectorMode ?? DEFAULT_SETTINGS.selectorMode,
        ),
      },
    });
  },

  applyPreset: (preset) => get().applyConfig(preset.config),

  resetResults: () => set((state) => clearedScreeningResults(state)),

  startPrefilter: (total, configSignature) =>
    set((state) => ({
      rows: state.rows.map(() => ({})),
      prefilter: {
        status: "running",
        completed: 0,
        total,
        startedAt: Date.now(),
        configSignature,
      },
      run: emptyRun(),
      activeStep: "prefilter",
    })),

  updatePrefilterProgress: (patch) =>
    set((state) => ({ prefilter: { ...state.prefilter, ...patch } })),

  finishPrefilter: (status, error) =>
    set((state) => ({
      prefilter: {
        ...state.prefilter,
        status,
        error,
        finishedAt: status === "running" ? undefined : Date.now(),
      },
    })),

  setPrefilterRow: (index, prefilter) =>
    set((state) => ({
      rows: updateRow(state.rows, index, (row) => ({ ...row, prefilter })),
      prefilter: {
        ...state.prefilter,
        completed: Math.min(state.prefilter.total, state.prefilter.completed + 1),
      },
    })),

  setCachedLink: (index, cachedLink) =>
    set((state) => ({
      rows: updateRow(state.rows, index, (row) => ({ ...row, cachedLink })),
    })),

  preparePageRun: (queue, configSignature) => {
    const queueSet = new Set(queue);
    const rows = get().rows.map((row, index) => {
      if (!queueSet.has(index)) return { ...row, page: undefined };
      return {
        ...row,
        page: { status: "queued" as const, checks: {}, extractions: {} },
      };
    });
    set({
      rows,
      run: {
        status: "running",
        queue,
        index: 0,
        startedAt: Date.now(),
        configSignature,
        runnerTabId: get().run.runnerTabId,
      },
      activeStep: "screen",
    });
  },

  updateRun: (patch) => set((state) => ({ run: { ...state.run, ...patch } })),

  setPageRow: (index, page) =>
    set((state) => ({ rows: updateRow(state.rows, index, (row) => ({ ...row, page })) })),

  updatePageRow: (index, updater) =>
    set((state) => ({
      rows: updateRow(state.rows, index, (row) => {
        const current = row.page ?? { status: "queued" as const, checks: {}, extractions: {} };
        return { ...row, page: updater(current) };
      }),
    })),

  resetPageRow: (index) =>
    set((state) => ({
      rows: updateRow(state.rows, index, (row) => ({
        ...row,
        page: { status: "queued", checks: {}, extractions: {} },
      })),
    })),
}));
