import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../shared/constants";
import type { Filter, RowState, WorkspaceData } from "../../shared/types";
import {
  overallRowStatus,
  queueFromPrefilter,
  summaryCounts,
} from "./status";

function row(overrides: RowState): RowState {
  return overrides;
}

const gateFilter: Filter = {
  id: "filter_1",
  ref: "f1",
  label: "Gate",
  columnIndex: 0,
  columnName: "URL",
  question: "Is this a valid row?",
  trueCriteria: "",
  falseCriteria: "",
  yesThreshold: 0.7,
  noThreshold: 0.3,
};

function makeWorkspace(rows: RowState[], withFilter = true): WorkspaceData {
  const count = rows.length;
  return {
    sourceText: "x",
    dataset: {
      columns: ["URL"],
      rows: Array.from({ length: count }, (_, index) => [`https://example.com/${index}`]),
    },
    urlColumnIndex: 0,
    dedupeUrls: true,
    filters: withFilter ? [gateFilter] : [],
    targets: [],
    checks: [],
    contexts: [],
    prefilterExpressions: [],
    pageExpressions: [],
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
    expect(
      overallRowStatus({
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

  it("queues and counts every row when there are no prefilter conditions", () => {
    const noConditions = makeWorkspace(
      [
        row({ page: { status: "matched", checks: {}, extractions: {} } }),
        row({ page: { status: "skipped", checks: {}, extractions: {} } }),
        row({}),
        row({}),
      ],
      false,
    );
    noConditions.dataset!.rows[3] = [""];
    expect(queueFromPrefilter(noConditions)).toEqual([0, 1, 2]);
    expect(summaryCounts(noConditions)).toEqual({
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

describe("row selection queue", () => {
  const workspace = makeWorkspace([
    row({ prefilter: { status: "passed", checks: {} } }),
    row({ prefilter: { status: "filtered", checks: {} } }),
    row({ prefilter: { status: "passed", checks: {} } }),
    row({ prefilter: { status: "error", checks: {} } }),
  ]);

  it("intersects selected rows with pre-screen-passed rows by default", () => {
    expect(
      queueFromPrefilter(workspace, { rows: "2-4", includeExcluded: false }),
    ).toEqual([2]);
  });

  it("can include rows excluded by pre-screen when they have a valid URL", () => {
    expect(
      queueFromPrefilter(workspace, { rows: "2-4", includeExcluded: true }),
    ).toEqual([1, 2, 3]);
  });

  it("keeps dataset order regardless of how rows were listed", () => {
    expect(
      queueFromPrefilter(workspace, { rows: "3, 1", includeExcluded: false }),
    ).toEqual([0, 2]);
  });

  it("returns an empty queue for an invalid row selection", () => {
    expect(queueFromPrefilter(workspace, { rows: "nope", includeExcluded: false })).toEqual([]);
  });
});

describe("included pre-screen excluded rows", () => {
  const workspace = makeWorkspace([
    row({
      prefilter: { status: "filtered", checks: {} },
      page: { status: "matched", checks: {}, extractions: {} },
    }),
    row({ prefilter: { status: "filtered", checks: {} } }),
  ]);

  it("shows the page outcome when an excluded row was screened explicitly", () => {
    expect(overallRowStatus(workspace.rows[0]).key).toBe("matched");
    expect(overallRowStatus(workspace.rows[1]).key).toBe("filtered_out");
    expect(summaryCounts(workspace)).toMatchObject({
      total: 2,
      passed: 0,
      visited: 1,
      matched: 1,
      notQueued: 2,
    });
  });
});
