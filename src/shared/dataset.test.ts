import { describe, expect, it } from "vitest";
import {
  DatasetParseError,
  datasetToTsv,
  dedupeDatasetRows,
  detectDelimiter,
  parseCsv,
  parseDatasetText,
  parseTsv,
  uniqueColumnValues,
} from "./dataset";

describe("dataset parsing", () => {
  it("parses a normal TSV with a header", () => {
    const parsed = parseTsv("Title\tURL\nAurora Headphones\thttps://example.com/pages/1\nStudio Monitor\thttps://example.com/pages/2");
    expect(parsed.columns).toEqual(["Title", "URL"]);
    expect(parsed.rows).toEqual([
      ["Aurora Headphones", "https://example.com/pages/1"],
      ["Studio Monitor", "https://example.com/pages/2"],
    ]);
  });

  it("handles quoted cells, tabs, newlines, and doubled quotes", () => {
    const input = 'Company\tNotes\n"Acme\tInc"\t"Line one\nLine two ""quoted"""';
    const parsed = parseTsv(input);
    expect(parsed.columns).toEqual(["Company", "Notes"]);
    expect(parsed.rows).toEqual([['Acme\tInc', 'Line one\nLine two "quoted"']]);
  });

  it("parses CSV with quoted commas and newlines", () => {
    const input = 'Name,Notes,URL\n"A, Inc","Line one\nLine two ""quoted""",https://example.com/1';
    expect(parseCsv(input)).toEqual({
      columns: ["Name", "Notes", "URL"],
      rows: [['A, Inc', 'Line one\nLine two "quoted"', "https://example.com/1"]],
    });
  });

  it("handles CRLF and a BOM", () => {
    const parsed = parseTsv("\uFEFFA\tB\r\n1\t2\r\n");
    expect(parsed.columns).toEqual(["A", "B"]);
    expect(parsed.rows).toEqual([["1", "2"]]);
  });

  it("deduplicates and fills empty headers", () => {
    const parsed = parseTsv("Name\tName\t\nA\tB\tC");
    expect(parsed.columns).toEqual(["Name", "Name (2)", "Column 3"]);
  });

  it("extends the header when data rows have extra columns", () => {
    const parsed = parseTsv("A\tB\n1\t2\t3");
    expect(parsed.columns).toEqual(["A", "B", "Column 3"]);
    expect(parsed.rows).toEqual([["1", "2", "3"]]);
  });

  it("pads short rows and drops fully blank rows", () => {
    const parsed = parseTsv("A\tB\n1\n\t\n3\t4");
    expect(parsed.rows).toEqual([
      ["1", ""],
      ["3", "4"],
    ]);
  });

  it("rejects empty data, header-only data, and unclosed quotes", () => {
    expect(() => parseTsv("")).toThrow(DatasetParseError);
    expect(() => parseTsv("A\tB")).toThrow("header row and at least one data row");
    expect(() => parseTsv('A\n"unclosed')).toThrow("unclosed quoted cell");
  });

  it("detects tab, comma, and semicolon delimiters", () => {
    expect(detectDelimiter("A\tB\n1\t2")).toBe("\t");
    expect(detectDelimiter("A,B\n1,2")).toBe(",");
    expect(detectDelimiter("A;B\n1;2")).toBe(";");
    expect(detectDelimiter('A,B\n"one, two",3')).toBe(",");
  });

  it("auto-detects pasted CSV and semicolon-delimited data", () => {
    expect(parseDatasetText("Name,URL\nAurora,https://example.com/1").columns).toEqual([
      "Name",
      "URL",
    ]);
    expect(parseDatasetText("Name;URL\nAurora;https://example.com/1").rows).toEqual([
      ["Aurora", "https://example.com/1"],
    ]);
  });

  it("parses JSON arrays of objects and arrays", () => {
    expect(
      parseDatasetText(
        JSON.stringify([
          { Name: "Aurora", URL: "https://example.com/1" },
          { Name: "Studio", Category: "Audio", URL: "https://example.com/2" },
        ]),
      ),
    ).toEqual({
      columns: ["Name", "URL", "Category"],
      rows: [
        ["Aurora", "https://example.com/1", ""],
        ["Studio", "https://example.com/2", "Audio"],
      ],
    });

    expect(
      parseDatasetText(
        JSON.stringify([
          ["Name", "URL"],
          ["Aurora", "https://example.com/1"],
        ]),
      ),
    ).toEqual({
      columns: ["Name", "URL"],
      rows: [["Aurora", "https://example.com/1"]],
    });
  });

  it("parses JSON objects with columns and rows", () => {
    expect(
      parseDatasetText(
        JSON.stringify({
          columns: ["Name", "URL"],
          rows: [["Aurora", "https://example.com/1"], { Name: "Studio", URL: "https://example.com/2" }],
        }),
        "json",
      ),
    ).toEqual({
      columns: ["Name", "URL"],
      rows: [
        ["Aurora", "https://example.com/1"],
        ["Studio", "https://example.com/2"],
      ],
    });
  });

  it("rejects invalid JSON and JSON without data rows", () => {
    expect(() => parseDatasetText("{not json", "json")).toThrow("not valid JSON");
    expect(() => parseDatasetText(JSON.stringify([{ Name: "Only header" }]), "json")).not.toThrow();
    expect(() => parseDatasetText(JSON.stringify([["Name", "URL"]]), "json")).toThrow(
      "header row and at least one data row",
    );
  });

  it("round-trips parsed data through canonical TSV", () => {
    const parsed = {
      columns: ["Name", "Notes"],
      rows: [["A\tB", 'line one\nline two "quoted"']],
    };
    expect(parseTsv(datasetToTsv(parsed))).toEqual(parsed);
  });

  it("removes later rows with the same normalized URL", () => {
    const dataset = {
      columns: ["Name", "URL"],
      rows: [
        ["First", "https://example.com/item#top"],
        ["Second", "https://EXAMPLE.com/item"],
        ["Third", "https://example.com/other"],
        ["Blank", ""],
      ],
    };
    const result = dedupeDatasetRows(dataset, 1);
    expect(result.removed).toBe(1);
    expect(result.dataset.rows.map((row) => row[0])).toEqual(["First", "Third", "Blank"]);
  });

  it("lists unique column values in first-seen order", () => {
    const rows = [
      ["Audio", "x"],
      ["Lighting", "y"],
      ["Audio", "z"],
      ["", "w"],
    ];
    expect(uniqueColumnValues(rows, 0)).toEqual(["Audio", "Lighting"]);
    expect(uniqueColumnValues(rows, -1)).toEqual([]);
  });
});
