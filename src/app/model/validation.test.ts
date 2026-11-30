import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../shared/constants";
import type { WorkspaceData } from "../../shared/types";
import { screeningIssues, targetIssues } from "./validation";

function makeWorkspace(): WorkspaceData {
  return {
    sourceText: "URL\nhttps://example.com/1",
    dataset: {
      columns: ["URL"],
      rows: [["https://example.com/1"]],
    },
    urlColumnIndex: 0,
    dedupeUrls: true,
    filters: [],
    targets: [],
    checks: [
      {
        id: "check_1",
        ref: "c1",
        label: "Check",
        targetId: "page",
        question: "Is this page relevant?",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
      },
    ],
    contexts: [],
    prefilterExpressions: [],
    pageExpressions: [],
    reuseCachedLinks: false,
    settings: { ...DEFAULT_SETTINGS },
    rows: [{}],
    prefilter: { status: "idle", completed: 0, total: 0 },
    run: { status: "idle", queue: [], index: 0 },
    activeStep: "checks",
  };
}

describe("screening validation", () => {
  it("does not require pre-screening when there are no prefilter conditions", () => {
    expect(screeningIssues(makeWorkspace(), true)).toEqual([]);
  });

  it("requires pre-screening when a filter is configured", () => {
    const workspace = makeWorkspace();
    workspace.filters = [
      {
        id: "filter_1",
        ref: "f1",
        label: "Gate",
        columnIndex: 0,
        columnName: "URL",
        question: "Is this row allowed?",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
      },
    ];
    expect(screeningIssues(workspace, true)).toContain(
      "Pre-screen the rows before starting the page run.",
    );
  });

  it("validates local rule filters without requiring a Jev question", () => {
    const workspace = makeWorkspace();
    workspace.dataset = {
      columns: ["URL", "Price", "Category"],
      rows: [["https://example.com/1", "42", "Audio"]],
    };
    workspace.filters = [
      {
        id: "filter_number",
        ref: "f1",
        label: "Price",
        columnIndex: 1,
        columnName: "Price",
        kind: "number",
        question: "",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
        numberOperator: "gt",
        numberValue: "",
      },
      {
        id: "filter_category",
        ref: "f2",
        label: "Category",
        columnIndex: 2,
        columnName: "Category",
        kind: "category",
        question: "",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
        categoryMode: "include",
        categoryValues: [],
      },
    ];

    expect(screeningIssues(workspace, true)).toEqual(
      expect.arrayContaining([
        "Filter “Price” needs a valid comparison number.",
        "Filter “Category” needs at least one selected category value.",
      ]),
    );
  });

  it("requires a description for every page target", () => {
    const workspace = makeWorkspace();
    workspace.targets = [
      {
        id: "target_1",
        name: "Untitled target",
        description: "",
      },
    ];
    expect(targetIssues(workspace)).toContain(
      "Target “Untitled target” needs a description of what to find on the page.",
    );
  });
});
