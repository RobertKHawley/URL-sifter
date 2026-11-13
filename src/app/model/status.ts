import type { RowState, WorkspaceData } from "../../shared/types";

export function rowUrl(data: WorkspaceData, rowIndex: number): string {
  if (data.urlColumnIndex === null || !data.dataset) return "";
  return (data.dataset.rows[rowIndex]?.[data.urlColumnIndex] ?? "").trim();
}

export function queueFromPrefilter(data: WorkspaceData): number[] {
  return data.rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => row.prefilter?.status === "passed")
    .map(({ index }) => index);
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
  skipped: { key: "skipped", label: "Skipped", tone: "warn" },
  matched: { key: "matched", label: "Matched", tone: "good" },
  error: { key: "error", label: "Error", tone: "bad" },
  stopped: { key: "stopped", label: "Stopped", tone: "neutral" },
  not_run: { key: "not_run", label: "Not run", tone: "neutral" },
};

export function overallRowStatus(row: RowState | undefined): OverallStatus {
  if (!row) return STATUS_META.not_screened;
  const prefilter = row.prefilter;
  if (!prefilter) return STATUS_META.not_screened;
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
      return STATUS_META.not_screened;
    case "passed":
      break;
  }

  const page = row.page;
  if (!page) return STATUS_META.ready;
  switch (page.status) {
    case "not_queued":
      return STATUS_META.not_run;
    case "queued":
      return STATUS_META.queued;
    case "visiting":
      return STATUS_META.visiting;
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

export function summaryCounts(data: WorkspaceData) {
  let passed = 0;
  let visited = 0;
  let matched = 0;
  let skipped = 0;
  let errors = 0;
  let queued = 0;

  data.rows.forEach((row) => {
    if (row.prefilter?.status === "passed") {
      passed += 1;
      if (row.page?.status === "queued" || row.page?.status === "visiting") queued += 1;
      if (row.page?.status === "matched") matched += 1;
      if (row.page?.status === "skipped") skipped += 1;
      if (row.page?.status === "error") errors += 1;
      if (
        row.page?.status === "matched" ||
        row.page?.status === "skipped" ||
        row.page?.status === "error" ||
        row.page?.status === "stopped"
      ) {
        visited += 1;
      }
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
