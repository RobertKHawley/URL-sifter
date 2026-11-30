import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../shared/constants";
import type { WorkspaceData } from "../../shared/types";
import { buildExportTable, buildJsonExport, toCsv, toTsv } from "./export";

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
    contexts: [],
    prefilterExpressions: [
      { id: "pe1", name: "Audio gate", expression: "f1", scoreThreshold: 0.5 },
    ],
    pageExpressions: [
      { id: "ce1", name: "Stock gate", expression: "c1", scoreThreshold: 0.5 },
    ],
    reuseCachedLinks: false,
    settings: { ...DEFAULT_SETTINGS },
    rows: [
      {
        prefilter: {
          status: "passed",
          checks: { f1: { probability: 0.92, verdict: "yes", outcome: "pass" } },
          rules: {
            pe1: { kind: "score", value: 0.92, passed: true, threshold: 0.5 },
          },
        },
        page: {
          status: "matched",
          visitedUrl: "https://example.com/1",
          pageTitle: "Aurora Headphones",
          checks: { c1: { probability: 0.81, verdict: "yes", outcome: "pass" } },
          rules: {
            ce1: { kind: "score", value: 0.81, passed: true, threshold: 0.5 },
          },
          extractions: {
            t1: {
              source: "cache",
              selector: "main > section",
              chars: 1200,
              truncated: false,
            },
          },
          previews: {
            t1: "Full target text",
            page: "Full page text",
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
  it("exports local rule filter values instead of probabilities", () => {
    const workspace = makeWorkspace();
    workspace.filters = [
      {
        id: "f_rule",
        ref: "f_rule",
        label: "Price",
        columnIndex: 0,
        kind: "number",
        question: "",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
        numberOperator: "gt",
        numberValue: "100",
      },
    ];
    workspace.prefilterExpressions = [];
    workspace.rows[0]!.prefilter = {
      status: "passed",
      checks: {
        f_rule: {
          outcome: "pass",
          verdict: "yes",
          probability: 1,
          value: "$1,299",
        },
      },
    };

    const table = buildExportTable(workspace);
    expect(table.headers).toEqual(
      expect.arrayContaining(["Pre: Price (value)", "Pre: Price (verdict)"]),
    );
    const valueIndex = table.headers.indexOf("Pre: Price (value)");
    expect(table.rows[0]?.[valueIndex]).toBe("$1,299");
  });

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
        "__page_text",
        "__prefilter_rule",
        "__prefilter_rule_pass",
        "__page_rule",
        "__page_rule_pass",
        "Pre rule: Audio gate",
        "Pre rule: Audio gate (pass)",
        "Page rule: Stock gate",
        "Page rule: Stock gate (pass)",
        "Target: Product overview (selector)",
        "Target: Product overview (source)",
        "Target: Product overview (chars)",
        "Target: Product overview (text)",
      ]),
    );
    expect(table.rows[0]).toEqual(
      expect.arrayContaining([
        "Aurora Headphones",
        "matched",
        "92.0%",
        "Yes",
        "81.0%",
        "Audio gate: 0.92",
        "true",
        "Stock gate: 0.81",
        "true",
        "0.92",
        "true",
        "0.81",
        "true",
        "main > section",
        "cache",
        "1200",
        "Full target text",
        "Full page text",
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

  it("exports the same table as CSV with CSV quoting", () => {
    const table = buildExportTable(makeWorkspace());
    const csv = toCsv(table);
    expect(csv).toContain('"He said ""hi"""');
    expect(csv).toContain('"Line one\nLine two"');
    expect(csv.startsWith("Title,URL,Notes")).toBe(true);
    expect(csv.endsWith("\n")).toBe(true);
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

  it("produces structured JSON with full extracted text", () => {
    const workspace = makeWorkspace();
    const parsed = JSON.parse(buildJsonExport(workspace));
    expect(parsed.app).toBe("url-sifter");
    expect(parsed.rows[0].status).toBe("matched");
    expect(parsed.rows[0].page.previews).toEqual({
      t1: "Full target text",
      page: "Full page text",
    });
    expect(parsed.rows[0].page.checks.c1.probability).toBe(0.81);
    expect(parsed.filters[0].label).toBe("Audio");
    expect(parsed.prefilterExpressions[0].name).toBe("Audio gate");
    expect(parsed.pageExpressions[0].name).toBe("Stock gate");
    expect(parsed.reuseCachedLinks).toBe(false);
  });
});
