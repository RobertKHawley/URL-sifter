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
    sourceText: "Title\tURL\nAurora Headphones\thttps://example.com/pages/1",
    dataset: {
      columns: ["Title", "URL"],
      rows: [["Aurora Headphones", "https://example.com/pages/1"]],
    },
    urlColumnIndex: 1,
    dedupeUrls: true,
    filters: [
      {
        id: "f1",
        ref: "f1",
        label: "Audio",
        columnIndex: 0,
        question: "Is this an audio product?",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
      },
    ],
    targets: [
      {
        id: "t1",
        name: "Product overview",
        description: "The main product overview.",
      },
    ],
    checks: [
      {
        id: "c1",
        ref: "c1",
        label: "In stock",
        targetId: "t1",
        question: "Is this item in stock?",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
      },
    ],
    contexts: [],
    prefilterExpressions: [
      { id: "pe1", name: "Audio gate", expression: "", scoreThreshold: 0 },
    ],
    pageExpressions: [
      { id: "pe2", name: "Stock gate", expression: "", scoreThreshold: 0 },
    ],
    reuseCachedLinks: false,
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
    changed.filters[0].question = "Is this a lighting product?";
    expect(prefilterSignature(changed)).not.toBe(prefilterSignature(base));
  });

  it("changes the run signature when page checks or targets change", () => {
    const base = makeWorkspace();
    const changedCheck = makeWorkspace();
    changedCheck.checks[0].question = "Does this mention stock?";
    expect(runSignature(changedCheck)).not.toBe(runSignature(base));

    const changedTarget = makeWorkspace();
    changedTarget.targets[0].description = "Responsibilities only.";
    expect(runSignature(changedTarget)).not.toBe(runSignature(base));
  });

  it("invalidates results when inversion, expressions, or cache policy change", () => {
    const base = makeWorkspace();
    const inverted = makeWorkspace();
    inverted.filters[0].inverted = true;
    expect(prefilterSignature(inverted)).not.toBe(prefilterSignature(base));

    const changedFilterRule = makeWorkspace();
    changedFilterRule.prefilterExpressions[0]!.expression = "f1 > 0.8";
    expect(prefilterSignature(changedFilterRule)).not.toBe(prefilterSignature(base));

    const changedPageRule = makeWorkspace();
    changedPageRule.pageExpressions[0]!.expression = "c1 > 0.8";
    expect(runSignature(changedPageRule)).not.toBe(runSignature(base));

    const renamedExpression = makeWorkspace();
    renamedExpression.pageExpressions[0]!.name = "Renamed gate";
    expect(runSignature(renamedExpression)).not.toBe(runSignature(base));

    const invertedCheck = makeWorkspace();
    invertedCheck.checks[0].inverted = true;
    expect(runSignature(invertedCheck)).not.toBe(runSignature(base));

    const thresholdsOff = makeWorkspace();
    thresholdsOff.filters[0].thresholdsEnabled = false;
    thresholdsOff.checks[0].thresholdsEnabled = false;
    expect(prefilterSignature(thresholdsOff)).not.toBe(prefilterSignature(base));
    expect(runSignature(thresholdsOff)).not.toBe(runSignature(base));

    const reuse = makeWorkspace();
    reuse.reuseCachedLinks = true;
    expect(prefilterSignature(reuse)).not.toBe(prefilterSignature(base));
    expect(runSignature(reuse)).not.toBe(runSignature(base));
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

  it("invalidates results when reusable context text changes", () => {
    const base = makeWorkspace();
    base.contexts = [
      {
        id: "ctx_1",
        name: "Policy",
        text: "Original policy text.",
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    const changed = makeWorkspace();
    changed.contexts = [
      {
        id: "ctx_1",
        name: "Policy",
        text: "Updated policy text.",
        createdAt: 1,
        updatedAt: 2,
      },
    ];
    expect(prefilterSignature(changed)).not.toBe(prefilterSignature(base));
    expect(runSignature(changed)).not.toBe(runSignature(base));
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
