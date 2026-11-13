import { describe, expect, it } from "vitest";
import { parseTsv, TsvError } from "./tsv";

describe("parseTsv", () => {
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
    expect(() => parseTsv("")).toThrow(TsvError);
    expect(() => parseTsv("A\tB")).toThrow("header row and at least one data row");
    expect(() => parseTsv('A\n"unclosed')).toThrow("unclosed quoted cell");
  });
});
