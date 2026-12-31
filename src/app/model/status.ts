import { parseHttpUrl } from "../../shared/url";
import { parseRowSelection } from "../../shared/rowSelection";
import type { RowSelection, RowState, WorkspaceData } from "../../shared/types";

export function rowUrl(data: WorkspaceData, rowIndex: number): string {
  if (data.urlColumnIndex === null || !data.dataset) return "";
  return (data.dataset.rows[rowIndex]?.[data.urlColumnIndex] ?? "").trim();
}

export function hasPrefilterConditions(
  data: Pick<WorkspaceData, "filters" | "prefilterExpressions">,
): boolean {
  return data.filters.length > 0 || data.prefilterExpressions.length > 0;
}

export function queueFromPrefilter(
  data: WorkspaceData,
  selection: RowSelection | undefined = data.rowSelection,
): number[] {
  const rowCount = data.dataset?.rows.length ?? 0;
  let eligible: number[];
  if (!hasPrefilterConditions(data)) {
    eligible =
      data.dataset?.rows.flatMap((_, index) =>
        rowUrl(data, index).length > 0 ? [index] : [],
      ) ?? [];
  } else if (selection?.includeExcluded) {
    eligible =
      data.dataset?.rows.flatMap((_, index) =>
        parseHttpUrl(rowUrl(data, index)) ? [index] : [],
      ) ?? [];
  } else {
    eligible = data.rows
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => row.prefilter?.status === "passed")
      .map(({ index }) => index);
  }

  if (!selection?.rows.trim()) return eligible;
  const parsed = parseRowSelection(selection.rows, rowCount);
  if (!parsed.ok) return [];
  const selected = new Set(parsed.indices);
  return eligible.filter((index) => selected.has(index));
}

export type OverallStatusKey =
  | "not_screened"
  | "filtered_out"
  | "invalid_url"
  | "no_url"
  | "duplicate_url"
  | "ready"
  | "queued"
  | "visiting"
  | "blocked"
  | "skipped"
  | "matched"
  | "error"
  | "stopped"
  | "not_run";

export interface OverallStatus {
  key: OverallStatusKey;
  label: string;
  tone: "neutral" | "good" | "bad" | "warn" | "info" | "running";
}

const STATUS_META: Record<OverallStatusKey, OverallStatus> = {
  not_screened: { key: "not_screened", label: "Not screened", tone: "neutral" },
  filtered_out: { key: "filtered_out", label: "Filtered out", tone: "neutral" },
  invalid_url: { key: "invalid_url", label: "Invalid URL", tone: "bad" },
  no_url: { key: "no_url", label: "No URL", tone: "bad" },
  duplicate_url: { key: "duplicate_url", label: "Duplicate URL", tone: "warn" },
  ready: { key: "ready", label: "Ready", tone: "info" },
  queued: { key: "queued", label: "Queued", tone: "info" },
  visiting: { key: "visiting", label: "Visiting", tone: "running" },
  blocked: { key: "blocked", label: "Site interrupted", tone: "warn" },
  skipped: { key: "skipped", label: "Skipped", tone: "warn" },
  matched: { key: "matched", label: "Matched", tone: "good" },
  error: { key: "error", label: "Error", tone: "bad" },
  stopped: { key: "stopped", label: "Stopped", tone: "neutral" },
  not_run: { key: "not_run", label: "Not run", tone: "neutral" },
};

export function overallRowStatus(row: RowState | undefined): OverallStatus {
  if (!row) return STATUS_META.not_screened;
  const page = row.page;
  if (page) {
    switch (page.status) {
      case "not_queued":
        return STATUS_META.not_run;
      case "queued":
        return STATUS_META.queued;
      case "visiting":
        return STATUS_META.visiting;
      case "blocked":
        return STATUS_META.blocked;
      case "skipped":
        return STATUS_META.skipped;
      case "matched":
        return STATUS_META.matched;
      case "error":
        return STATUS_META.error;
      case "stopped":
        return STATUS_META.stopped;
    }
  }

  const prefilter = row.prefilter;
  if (prefilter) {
    switch (prefilter.status) {
      case "invalid_url":
        return STATUS_META.invalid_url;
      case "no_url":
        return STATUS_META.no_url;
      case "duplicate_url":
        return STATUS_META.duplicate_url;
      case "filtered":
        return STATUS_META.filtered_out;
      case "error":
        return STATUS_META.error;
      case "not_run":
        break;
      case "passed":
        break;
    }
  }

  return prefilter?.status === "passed" ? STATUS_META.ready : STATUS_META.not_screened;
}

export function summaryCounts(data: WorkspaceData) {
  const noConditions = !hasPrefilterConditions(data);
  let passed = 0;
  let visited = 0;
  let matched = 0;
  let skipped = 0;
  let errors = 0;
  let queued = 0;

  data.rows.forEach((row, index) => {
    const prefilterPassed = row.prefilter?.status === "passed";
    const queuedWithoutConditions = noConditions && rowUrl(data, index).length > 0;
    const eligible = noConditions ? queuedWithoutConditions : prefilterPassed;
    const pageStatus = row.page?.status;
    const hasPageActivity =
      pageStatus !== undefined &&
      pageStatus !== "not_queued";
    if (!eligible && !hasPageActivity) return;

    if (eligible) passed += 1;
    if (pageStatus === "queued" || pageStatus === "visiting") queued += 1;
    if (pageStatus === "matched") matched += 1;
    if (pageStatus === "skipped") skipped += 1;
    if (pageStatus === "error") errors += 1;
    if (
      pageStatus === "matched" ||
      pageStatus === "skipped" ||
      pageStatus === "error" ||
      pageStatus === "stopped"
    ) {
      visited += 1;
    }
  });

  return {
    total: data.rows.length,
    passed,
    visited,
    matched,
    skipped,
    errors,
    queued,
    notQueued: data.rows.length - passed,
  };
}
