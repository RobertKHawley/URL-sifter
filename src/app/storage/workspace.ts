import type { PersistedWorkspace, WorkspaceData } from "../../shared/types";
import { WORKSPACE_RECORD_KEY, WORKSPACE_STORE } from "../../shared/constants";
import { idbGet, idbPut } from "./db";

export function toPersistedWorkspace(state: WorkspaceData, now = Date.now()): PersistedWorkspace {
  return {
    version: 2,
    savedAt: now,
    sourceText: state.sourceText,
    urlColumnIndex: state.urlColumnIndex,
    dedupeUrls: state.dedupeUrls,
    filters: state.filters,
    targets: state.targets,
    checks: state.checks,
    contexts: state.contexts,
    prefilterExpressions: state.prefilterExpressions,
    pageExpressions: state.pageExpressions,
    reuseCachedLinks: state.reuseCachedLinks,
    settings: state.settings,
    rowSelection: state.rowSelection,
    rows: state.rows.map((row) => ({
      ...row,
      page: row.page ? { ...row.page } : undefined,
    })),
    prefilter: state.prefilter,
    run: state.run,
    activeStep: state.activeStep,
  };
}

export async function loadPersistedWorkspace(): Promise<PersistedWorkspace | null> {
  const value = await idbGet<PersistedWorkspace>(WORKSPACE_STORE, WORKSPACE_RECORD_KEY);
  if (
    !value ||
    (value.version !== 1 && value.version !== 2) ||
    typeof value.sourceText !== "string"
  ) {
    return null;
  }
  return value;
}

export async function savePersistedWorkspace(state: WorkspaceData): Promise<void> {
  await idbPut(WORKSPACE_STORE, WORKSPACE_RECORD_KEY, toPersistedWorkspace(state));
}
