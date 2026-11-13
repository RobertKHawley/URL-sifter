import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../shared/constants";
import type { WorkspaceData } from "../../shared/types";
import { buildExportTable, buildJsonExport, toTsv } from "./export";

function makeWorkspace(): WorkspaceData {
  return {
    sourceText: "Title\tURL\tNotes\nAurora Headphones\thttps://example.com/1\tHe said \"hi\"\nStudio Monitor\thttps://example.com/2\tLine one",
    dataset: {
      columns: ["Title", "URL", "Notes"],
      rows: [
        ["Aurora Headphones", "https://example.com/1", 'He said "hi"'],
        ["Studio Monitor", "https://example.com/2", "Line one\nLine two"],
      ],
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
        description: "The main description.",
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
    prefilterRule: { expression: "", scoreThreshold: 1 },
    pageRule: { expression: "", scoreThreshold: 1 },
    reuseCachedLinks: false,
    settings: { ...DEFAULT_SETTINGS },
    rows: [
      {
        prefilter: {
          status: "passed",
          checks: { f1: { probability: 0.92, verdict: "yes", outcome: "pass" } },
          rule: { kind: "score", value: 0.92, passed: true, threshold: 0.7 },
        },
        page: {
          status: "matched",
          visitedUrl: "https://example.com/1",
          pageTitle: "Aurora Headphones",
          checks: { c1: { probability: 0.81, verdict: "yes", outcome: "pass" } },
          rule: { kind: "score", value: 0.81, passed: true, threshold: 0.7 },
          extractions: {
            t1: {
              source: "cache",
              selector: "main > section",
              chars: 1200,
              truncated: false,
            },
          },
          note: "All page checks passed.",
        },
      },
      {
        prefilter: {
          status: "filtered",
          checks: { f1: { probability: 0.08, verdict: "no", outcome: "fail" } },
        },
      },
    ],
    prefilter: { status: "done", completed: 2, total: 2 },
    run: { status: "paused_match", queue: [0], index: 1 },
    activeStep: "results",
  };
}

describe("export", () => {
  it("builds the augmented table with one pair of columns per check", () => {
    const table = buildExportTable(makeWorkspace());
    expect(table.headers).toEqual(
      expect.arrayContaining([
        "Title",
        "URL",
        "Notes",
        "__status",
        "__url",
        "Pre: Audio (p)",
        "Pre: Audio (verdict)",
        "Page: In stock (p)",
        "Page: In stock (verdict)",
        "__cache_status",
        "__prefilter_rule",
        "__prefilter_rule_pass",
        "__page_rule",
        "__page_rule_pass",
        "Target: Product overview (selector)",
        "Target: Product overview (source)",
        "Target: Product overview (chars)",
      ]),
    );
    expect(table.rows[0]).toEqual(
      expect.arrayContaining([
        "Aurora Headphones",
        "matched",
        "92.0%",
        "Yes",
        "81.0%",
        "0.92",
        "true",
        "0.81",
        "true",
        "main > section",
        "cache",
        "1200",
      ]),
    );
    expect(table.rows[1]).toEqual(
      expect.arrayContaining(["filtered_out", "8.0%", "No"]),
    );
  });

  it("swaps the exported verdict label for inverted checks", () => {
    const workspace = makeWorkspace();
    workspace.filters[0].inverted = true;
    workspace.checks[0].inverted = true;
    const table = buildExportTable(workspace);
    expect(table.rows[0]).toEqual(
      expect.arrayContaining(["92.0%", "No", "81.0%", "No"]),
    );
    expect(table.rows[1]).toEqual(expect.arrayContaining(["8.0%", "Yes"]));
  });

  it("exports Off for checks whose thresholds are disabled", () => {
    const workspace = makeWorkspace();
    workspace.checks[0].thresholdsEnabled = false;
    workspace.rows[0].page!.checks.c1 = { probability: 0.81, outcome: "unscored" };
    const table = buildExportTable(workspace);
    expect(table.rows[0]).toEqual(expect.arrayContaining(["81.0%", "Off"]));
  });

  it("escapes tabs, newlines, and quotes in TSV output", () => {
    const table = buildExportTable(makeWorkspace());
    const tsv = toTsv(table);
    expect(tsv).toContain('"He said ""hi"""');
    expect(tsv).toContain('"Line one\nLine two"');
    expect(tsv.endsWith("\n")).toBe(true);
  });

  it("deduplicates a colliding original header", () => {
    const workspace = makeWorkspace();
    workspace.dataset!.columns.push("__status");
    workspace.dataset!.rows.forEach((row) => row.push("original"));
    const table = buildExportTable(workspace);
    expect(table.headers).toContain("__status (2)");
    expect(
      table.headers.filter((header) => header === "__status" || header === "__status (2)"),
    ).toHaveLength(2);
  });

  it("produces structured JSON without extracted text previews", () => {
    const workspace = makeWorkspace();
    workspace.rows[0].page!.previews = { t1: "A long preview" };
    const parsed = JSON.parse(buildJsonExport(workspace));
    expect(parsed.app).toBe("url-sifter");
    expect(parsed.rows[0].status).toBe("matched");
    expect(parsed.rows[0].page.previews).toBeUndefined();
    expect(parsed.rows[0].page.checks.c1.probability).toBe(0.81);
    expect(parsed.filters[0].label).toBe("Audio");
    expect(parsed.pageRule).toEqual({ expression: "", scoreThreshold: 1 });
    expect(parsed.reuseCachedLinks).toBe(false);
  });
});
