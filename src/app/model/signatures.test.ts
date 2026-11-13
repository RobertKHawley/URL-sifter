import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../shared/constants";
import type { WorkspaceData } from "../../shared/types";
import {
  prefilterIsStale,
  prefilterSignature,
  runIsStale,
  runSignature,
} from "./signatures";

function makeWorkspace(): WorkspaceData {
  return {
    sourceText: "Title\tURL\nEngineer\thttps://example.com/jobs/1",
    dataset: {
      columns: ["Title", "URL"],
      rows: [["Engineer", "https://example.com/jobs/1"]],
    },
    urlColumnIndex: 1,
    dedupeUrls: true,
    filters: [
      {
        id: "f1",
        label: "Engineering",
        columnIndex: 0,
        question: "Is this an engineering role?",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
      },
    ],
    targets: [
      {
        id: "t1",
        name: "Job description",
        description: "The main job description.",
      },
    ],
    checks: [
      {
        id: "c1",
        label: "Remote",
        targetId: "t1",
        question: "Is this fully remote?",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
      },
    ],
    settings: { ...DEFAULT_SETTINGS },
    rows: [{}],
    prefilter: { status: "idle", completed: 0, total: 0 },
    run: { status: "idle", queue: [], index: 0 },
    activeStep: "data",
  };
}

describe("configuration signatures", () => {
  it("changes the prefilter signature when a filter changes", () => {
    const base = makeWorkspace();
    const changed = makeWorkspace();
    changed.filters[0].question = "Is this a senior engineering role?";
    expect(prefilterSignature(changed)).not.toBe(prefilterSignature(base));
  });

  it("changes the run signature when page checks or targets change", () => {
    const base = makeWorkspace();
    const changedCheck = makeWorkspace();
    changedCheck.checks[0].question = "Does this mention remote work?";
    expect(runSignature(changedCheck)).not.toBe(runSignature(base));

    const changedTarget = makeWorkspace();
    changedTarget.targets[0].description = "Responsibilities only.";
    expect(runSignature(changedTarget)).not.toBe(runSignature(base));
  });

  it("ignores timing-only changes for result freshness", () => {
    const base = makeWorkspace();
    const changed = makeWorkspace();
    changed.settings.delayMs = 12_000;
    changed.settings.settleMs = 5_000;
    expect(runSignature(changed)).toBe(runSignature(base));
  });

  it("invalidates results when the model or extraction cap changes", () => {
    const base = makeWorkspace();
    const changedModel = makeWorkspace();
    changedModel.settings.model = "jev-1.14.0";
    expect(prefilterSignature(changedModel)).not.toBe(prefilterSignature(base));
    expect(runSignature(changedModel)).not.toBe(runSignature(base));

    const changedCap = makeWorkspace();
    changedCap.settings.maxTextChars = 12_000;
    expect(runSignature(changedCap)).not.toBe(runSignature(base));
    expect(prefilterSignature(changedCap)).toBe(prefilterSignature(base));
  });

  it("detects stale completed results", () => {
    const workspace = makeWorkspace();
    workspace.prefilter = {
      status: "done",
      completed: 1,
      total: 1,
      configSignature: prefilterSignature(workspace),
    };
    workspace.run = {
      status: "paused_match",
      queue: [0],
      index: 1,
      configSignature: runSignature(workspace),
    };
    expect(prefilterIsStale(workspace)).toBe(false);
    expect(runIsStale(workspace)).toBe(false);

    workspace.filters[0].label = "Changed label";
    expect(prefilterIsStale(workspace)).toBe(true);
    expect(runIsStale(workspace)).toBe(true);
  });
});
