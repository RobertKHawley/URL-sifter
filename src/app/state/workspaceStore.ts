import { create } from "zustand";
import {
  DEFAULT_NO_THRESHOLD,
  DEFAULT_SETTINGS,
  DEFAULT_YES_THRESHOLD,
} from "../../shared/constants";
import { defaultLogicRule, normalizeLogicRule } from "../../shared/logic";
import type {
  CachedLinkReuse,
  Check,
  Dataset,
  Filter,
  OperationProgress,
  PersistedWorkspace,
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

export function emptyWorkspace(): WorkspaceData {
  return {
    sourceText: "",
    dataset: null,
    urlColumnIndex: null,
    dedupeUrls: true,
    filters: [],
    targets: [],
    checks: [],
    prefilterRule: defaultLogicRule(),
    pageRule: defaultLogicRule(),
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

function newFilter(index: number, columnCount: number, filters: Filter[]): Filter {
  return {
    id: makeId("filter"),
    ref: nextRef("f", filters),
    label: `Filter ${index + 1}`,
    columnIndex: columnCount > 0 ? 0 : -1,
    question: "",
    trueCriteria: "",
    falseCriteria: "",
    yesThreshold: DEFAULT_YES_THRESHOLD,
    noThreshold: DEFAULT_NO_THRESHOLD,
    inverted: false,
    thresholdsEnabled: true,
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
    trueCriteria: "",
    falseCriteria: "",
    yesThreshold: DEFAULT_YES_THRESHOLD,
    noThreshold: DEFAULT_NO_THRESHOLD,
    inverted: false,
    thresholdsEnabled: true,
  };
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
  setUrlColumnIndex: (index: number | null) => void;
  setDedupeUrls: (value: boolean) => void;
  addFilter: () => void;
  updateFilter: (id: string, patch: Partial<Filter>) => void;
  removeFilter: (id: string) => void;
  addTarget: () => void;
  updateTarget: (id: string, patch: Partial<TargetSpec>) => void;
  removeTarget: (id: string) => void;
  addCheck: () => void;
  updateCheck: (id: string, patch: Partial<Check>) => void;
  removeCheck: (id: string) => void;
  updatePrefilterRule: (patch: Partial<WorkspaceData["prefilterRule"]>) => void;
  updatePageRule: (patch: Partial<WorkspaceData["pageRule"]>) => void;
  setReuseCachedLinks: (value: boolean) => void;
  updateSettings: (patch: Partial<Settings>) => void;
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

    const rowCount = dataset?.rows.length ?? 0;
    const rows = Array.from({ length: rowCount }, (_, index) => record.rows[index] ?? ({} as RowState));
    const run: RunState = { ...emptyRun(), ...record.run };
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

    set({
      ...emptyWorkspace(),
      sourceText: record.sourceText,
      dataset,
      urlColumnIndex:
        record.urlColumnIndex !== null &&
        dataset &&
        record.urlColumnIndex >= 0 &&
        record.urlColumnIndex < dataset.columns.length
          ? record.urlColumnIndex
          : null,
      dedupeUrls: record.dedupeUrls ?? true,
      filters: Array.isArray(record.filters) ? migrateRefs(record.filters, "f") : [],
      targets: Array.isArray(record.targets) ? record.targets : [],
      checks: Array.isArray(record.checks) ? migrateRefs(record.checks, "c") : [],
      prefilterRule: normalizeLogicRule(record.prefilterRule),
      pageRule: normalizeLogicRule(record.pageRule),
      reuseCachedLinks: record.reuseCachedLinks ?? false,
      settings: { ...DEFAULT_SETTINGS, ...record.settings },
      rows,
      prefilter,
      run,
      activeStep: dataset ? (record.activeStep ?? "data") : "data",
      hydrated: true,
    });
  },

  setActiveStep: (activeStep) => set({ activeStep }),

  applyDataset: (sourceText, dataset) => {
    set({
      sourceText,
      dataset,
      urlColumnIndex: null,
      filters: [],
      rows: dataset.rows.map(() => ({})),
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
      rows: [],
      prefilter: emptyProgress(),
      run: emptyRun(),
      activeStep: "data",
    }),

  setUrlColumnIndex: (urlColumnIndex) => set({ urlColumnIndex }),
  setDedupeUrls: (dedupeUrls) => set({ dedupeUrls }),

  addFilter: () => {
    const { filters, dataset } = get();
    set({
      filters: [
        ...filters,
        newFilter(filters.length, dataset?.columns.length ?? 0, filters),
      ],
    });
  },

  updateFilter: (id, patch) =>
    set((state) => ({
      filters: state.filters.map((filter) => (filter.id === id ? { ...filter, ...patch } : filter)),
    })),

  removeFilter: (id) =>
    set((state) => ({ filters: state.filters.filter((filter) => filter.id !== id) })),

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

  updatePrefilterRule: (patch) =>
    set((state) => ({ prefilterRule: { ...state.prefilterRule, ...patch } })),

  updatePageRule: (patch) =>
    set((state) => ({ pageRule: { ...state.pageRule, ...patch } })),

  setReuseCachedLinks: (reuseCachedLinks) => set({ reuseCachedLinks }),

  updateSettings: (patch) =>
    set((state) => ({ settings: { ...state.settings, ...patch } })),

  applyPreset: (preset) => {
    const state = get();
    const config = preset.config;
    const columns = state.dataset?.columns ?? [];
    let urlColumnIndex = state.urlColumnIndex;
    if (config.urlColumnName && columns.includes(config.urlColumnName)) {
      urlColumnIndex = columns.indexOf(config.urlColumnName);
    } else if (
      config.urlColumnIndex !== null &&
      config.urlColumnIndex >= 0 &&
      config.urlColumnIndex < columns.length
    ) {
      urlColumnIndex = config.urlColumnIndex;
    }
    set({
      urlColumnIndex,
      dedupeUrls: config.dedupeUrls ?? true,
      filters: migrateRefs(config.filters, "f"),
      targets: config.targets.map((target) => ({ ...target })),
      checks: migrateRefs(config.checks, "c"),
      prefilterRule: normalizeLogicRule(config.prefilterRule),
      pageRule: normalizeLogicRule(config.pageRule),
      reuseCachedLinks: config.reuseCachedLinks ?? false,
      settings: {
        ...state.settings,
        delayMs: config.settings.delayMs,
        settleMs: config.settings.settleMs,
        maxTextChars: config.settings.maxTextChars,
        onUncertain: config.settings.onUncertain,
        pauseOnMatch: config.settings.pauseOnMatch ?? true,
      },
    });
  },

  resetResults: () =>
    set((state) => ({
      rows: state.rows.map(() => ({})),
      prefilter: emptyProgress(),
      run: emptyRun(),
    })),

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
