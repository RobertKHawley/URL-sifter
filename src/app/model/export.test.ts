import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../shared/constants";
import type { WorkspaceData } from "../../shared/types";
import { buildExportTable, buildJsonExport, toTsv } from "./export";

function makeWorkspace(): WorkspaceData {
  return {
    sourceText: "Title\tURL\tNotes\nRemote Engineer\thttps://example.com/1\tHe said \"hi\"\nOnsite\thttps://example.com/2\tLine one",
    dataset: {
      columns: ["Title", "URL", "Notes"],
      rows: [
        ["Remote Engineer", "https://example.com/1", 'He said "hi"'],
        ["Onsite", "https://example.com/2", "Line one\nLine two"],
      ],
    },
    urlColumnIndex: 1,
    dedupeUrls: true,
    filters: [
      {
        id: "f1",
        label: "Remote",
        columnIndex: 0,
        question: "Is this remote?",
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
        description: "The main description.",
      },
    ],
    checks: [
      {
        id: "c1",
        label: "Remote check",
        targetId: "t1",
        question: "Is this fully remote?",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
      },
    ],
    settings: { ...DEFAULT_SETTINGS },
    rows: [
      {
        prefilter: {
          status: "passed",
          checks: { f1: { probability: 0.92, verdict: "yes", outcome: "pass" } },
        },
        page: {
          status: "matched",
          visitedUrl: "https://example.com/1",
          pageTitle: "Remote Engineer",
          checks: { c1: { probability: 0.81, verdict: "yes", outcome: "pass" } },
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
        "Pre: Remote (p)",
        "Pre: Remote (verdict)",
        "Page: Remote check (p)",
        "Page: Remote check (verdict)",
        "Target: Job description (selector)",
        "Target: Job description (source)",
        "Target: Job description (chars)",
      ]),
    );
    expect(table.rows[0]).toEqual(
      expect.arrayContaining([
        "Remote Engineer",
        "matched",
        "92.0%",
        "Yes",
        "81.0%",
        "main > section",
        "cache",
        "1200",
      ]),
    );
    expect(table.rows[1]).toEqual(
      expect.arrayContaining(["filtered_out", "8.0%", "No"]),
    );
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
    expect(parsed.app).toBe("job-listing-sifter");
    expect(parsed.rows[0].status).toBe("matched");
    expect(parsed.rows[0].page.previews).toBeUndefined();
    expect(parsed.rows[0].page.checks.c1.probability).toBe(0.81);
    expect(parsed.filters[0].label).toBe("Remote");
  });
});
