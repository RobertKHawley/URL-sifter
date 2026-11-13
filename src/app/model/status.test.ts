import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../shared/constants";
import type { RowState, WorkspaceData } from "../../shared/types";
import {
  overallRowStatus,
  queueFromPrefilter,
  summaryCounts,
} from "./status";

function row(overrides: RowState): RowState {
  return overrides;
}

function makeWorkspace(rows: RowState[]): WorkspaceData {
  const count = rows.length;
  return {
    sourceText: "x",
    dataset: {
      columns: ["URL"],
      rows: Array.from({ length: count }, (_, index) => [`https://example.com/${index}`]),
    },
    urlColumnIndex: 0,
    dedupeUrls: true,
    filters: [],
    targets: [],
    checks: [],
    prefilterRule: { expression: "", scoreThreshold: 1 },
    pageRule: { expression: "", scoreThreshold: 1 },
    reuseCachedLinks: false,
    settings: { ...DEFAULT_SETTINGS },
    rows,
    prefilter: { status: "idle", completed: 0, total: 0 },
    run: { status: "idle", queue: [], index: 0 },
    activeStep: "data",
  };
}

describe("row status", () => {
  it("describes unscreened, filtered, invalid, and duplicate rows", () => {
    expect(overallRowStatus(undefined).key).toBe("not_screened");
    expect(overallRowStatus({ prefilter: { status: "filtered", checks: {} } }).key).toBe(
      "filtered_out",
    );
    expect(overallRowStatus({ prefilter: { status: "invalid_url", checks: {} } }).key).toBe(
      "invalid_url",
    );
    expect(overallRowStatus({ prefilter: { status: "duplicate_url", checks: {} } }).key).toBe(
      "duplicate_url",
    );
  });

  it("describes passed rows before and after a page visit", () => {
    expect(
      overallRowStatus({ prefilter: { status: "passed", checks: {} } }).key,
    ).toBe("ready");
    expect(
      overallRowStatus({
        prefilter: { status: "passed", checks: {} },
        page: { status: "queued", checks: {}, extractions: {} },
      }).key,
    ).toBe("queued");
    expect(
      overallRowStatus({
        prefilter: { status: "passed", checks: {} },
        page: { status: "matched", checks: {}, extractions: {} },
      }).key,
    ).toBe("matched");
  });
});

describe("queue and summary", () => {
  const workspace = makeWorkspace([
    row({ prefilter: { status: "passed", checks: {} }, page: { status: "matched", checks: {}, extractions: {} } }),
    row({ prefilter: { status: "filtered", checks: {} } }),
    row({ prefilter: { status: "passed", checks: {} }, page: { status: "skipped", checks: {}, extractions: {} } }),
    row({ prefilter: { status: "passed", checks: {} } }),
  ]);

  it("queues passed rows in dataset order", () => {
    expect(queueFromPrefilter(workspace)).toEqual([0, 2, 3]);
  });

  it("counts outcomes", () => {
    expect(summaryCounts(workspace)).toEqual({
      total: 4,
      passed: 3,
      visited: 2,
      matched: 1,
      skipped: 1,
      errors: 0,
      queued: 0,
      notQueued: 1,
    });
  });
});
