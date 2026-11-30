import { parseHttpUrl } from "./url";

export class DatasetParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatasetParseError";
  }
}

export interface ParsedDataset {
  columns: string[];
  rows: string[][];
}

export type ParsedTsv = ParsedDataset;

export type DatasetInputFormat = "auto" | "csv" | "tsv" | "json";

type Delimiter = "\t" | "," | ";";

/**
 * A small RFC-4180-style parser for delimited data. It supports quoted cells
 * (which may contain separators and newlines) and doubled quotes.
 */
export function parseDelimited(
  input: string,
  delimiter: Delimiter,
  label = "delimited data",
): ParsedDataset {
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.trim()) throw new DatasetParseError("Paste or choose some data first.");

  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let atFieldStart = true;

  const pushField = () => {
    row.push(field);
    field = "";
    atFieldStart = true;
  };

  const pushRow = () => {
    pushField();
    if (row.some((cell) => cell.trim() !== "")) records.push(row);
    row = [];
  };

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];

    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"' && atFieldStart) {
      inQuotes = true;
      atFieldStart = false;
      continue;
    }

    if (char === delimiter) {
      pushField();
      continue;
    }

    if (char === "\n") {
      pushRow();
      continue;
    }

    field += char;
    atFieldStart = false;
  }

  if (inQuotes) throw new DatasetParseError(`The ${label} has an unclosed quoted cell.`);
  if (field.length > 0 || row.length > 0) pushRow();

  if (records.length === 0) {
    throw new DatasetParseError(`No rows were found in the ${label}.`);
  }

  const width = Math.max(...records.map((record) => record.length));
  if (width < 1) throw new DatasetParseError(`No columns were found in the ${label}.`);

  const rawHeader = records[0];
  const columns = dedupeHeaders(
    Array.from({ length: width }, (_, index) => {
      const value = (rawHeader[index] ?? "").trim();
      return value === "" ? `Column ${index + 1}` : value;
    }),
  );

  const rows = records.slice(1).map((record) => {
    const cells = record.slice();
    while (cells.length < width) cells.push("");
    return cells;
  });

  if (rows.length === 0) {
    throw new DatasetParseError(
      `The ${label} needs a header row and at least one data row.`,
    );
  }

  return { columns, rows };
}

/** Parse tab-separated data. */
export function parseTsv(input: string): ParsedDataset {
  return parseDelimited(input, "\t", "TSV data");
}

/** Parse comma-separated data. */
export function parseCsv(input: string): ParsedDataset {
  return parseDelimited(input, ",", "CSV data");
}

export function detectDelimiter(input: string): Delimiter {
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const counts: Record<Delimiter, number> = { "\t": 0, ",": 0, ";": 0 };
  let inQuotes = false;
  let started = false;

  // The header row is the best delimiter signal; data cells can contain
  // unquoted prose commas even in otherwise tab-separated files.
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (inQuotes) {
      if (char === '"') {
        if (text[index + 1] === '"') index += 1;
        else inQuotes = false;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
      started = true;
      continue;
    }
    if (char === "\n") {
      if (started) break;
      continue;
    }
    if (!started && /\s/.test(char)) continue;
    started = true;
    if (char === "\t" || char === "," || char === ";") counts[char] += 1;
  }

  if (counts["\t"] > 0 && counts["\t"] >= counts[","] && counts["\t"] >= counts[";"]) {
    return "\t";
  }
  if (counts[","] > 0 && counts[","] >= counts[";"]) return ",";
  if (counts[";"] > 0) return ";";
  return "\t";
}

export function parseDatasetText(
  input: string,
  format: DatasetInputFormat = "auto",
  label = "data",
): ParsedDataset {
  const trimmed = input.replace(/^\uFEFF/, "").trimStart();
  const looksLikeJson = trimmed.startsWith("[") || trimmed.startsWith("{");

  if (format === "json" || (format === "auto" && looksLikeJson)) {
    return parseJsonDataset(input, label);
  }
  if (format === "csv") return parseCsv(input);
  if (format === "tsv") return parseTsv(input);

  const delimiter = detectDelimiter(input);
  if (delimiter === ",") return parseCsv(input);
  if (delimiter === ";") return parseDelimited(input, ";", "semicolon-delimited data");
  return parseTsv(input);
}

/** Convert parsed data to canonical TSV for local persistence and signatures. */
export function datasetToTsv(dataset: ParsedDataset): string {
  const lines = [dataset.columns, ...dataset.rows].map((row) =>
    row.map(escapeTsvCell).join("\t"),
  );
  return `${lines.join("\n")}\n`;
}

/**
 * Remove later rows whose URL column repeats an earlier normalized http(s)
 * URL. Invalid and empty URL cells are kept so they can still be reported.
 */
export function dedupeDatasetRows(
  dataset: ParsedDataset,
  urlColumnIndex: number | null,
): { dataset: ParsedDataset; removed: number } {
  if (urlColumnIndex === null) return { dataset, removed: 0 };
  const seen = new Set<string>();
  const rows: string[][] = [];
  for (const row of dataset.rows) {
    const value = (row[urlColumnIndex] ?? "").trim();
    const parsed = parseHttpUrl(value);
    if (parsed) {
      if (seen.has(parsed.normalized)) continue;
      seen.add(parsed.normalized);
    }
    rows.push(row);
  }
  return {
    dataset: rows.length === dataset.rows.length ? dataset : { ...dataset, rows },
    removed: dataset.rows.length - rows.length,
  };
}

/** Values already present in a column, in first-seen order. */
export function uniqueColumnValues(
  rows: readonly (readonly string[])[],
  columnIndex: number,
  limit = 500,
): string[] {
  if (columnIndex < 0) return [];
  const seen = new Set<string>();
  const values: string[] = [];
  for (const row of rows) {
    const value = (row[columnIndex] ?? "").trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    values.push(value);
    if (values.length >= limit) break;
  }
  return values;
}

function parseJsonDataset(input: string, label: string): ParsedDataset {
  let value: unknown;
  try {
    value = JSON.parse(input.replace(/^\uFEFF/, ""));
  } catch {
    throw new DatasetParseError(`The ${label} is not valid JSON.`);
  }
  return datasetFromJson(value);
}

function datasetFromJson(value: unknown): ParsedDataset {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      throw new DatasetParseError("The JSON data does not contain any rows.");
    }
    if (value.every(isRecord)) {
      return recordsToDataset(value as Record<string, unknown>[]);
    }
    if (value.every(Array.isArray)) {
      return rowArraysToDataset(value as unknown[][]);
    }
    throw new DatasetParseError(
      "The JSON data must be an array of objects, an array of arrays, or an object with columns and rows.",
    );
  }

  if (isRecord(value)) {
    if (Array.isArray(value.columns) && Array.isArray(value.rows)) {
      return columnsAndRowsToDataset(value.columns, value.rows);
    }
    if (Array.isArray(value.rows)) {
      if (!value.rows.every(isRecord)) {
        throw new DatasetParseError("The JSON rows must be objects or arrays.");
      }
      return recordsToDataset(value.rows as Record<string, unknown>[]);
    }
    const keys = Object.keys(value);
    if (keys.length > 0) return recordsToDataset([value]);
  }

  throw new DatasetParseError(
    "The JSON data must be an array of objects, an array of arrays, or an object with columns and rows.",
  );
}

function recordsToDataset(records: Record<string, unknown>[]): ParsedDataset {
  if (records.length === 0) {
    throw new DatasetParseError("The JSON data does not contain any rows.");
  }
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const record of records) {
    for (const key of Object.keys(record)) {
      if (seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
  }
  if (keys.length === 0) {
    throw new DatasetParseError("The JSON objects have no fields to use as columns.");
  }
  const columns = normalizeHeaders(keys);
  const rows = records.map((record) => keys.map((key) => cellToText(record[key])));
  return { columns, rows };
}

function rowArraysToDataset(rows: unknown[][]): ParsedDataset {
  if (rows.length < 2) {
    throw new DatasetParseError("The JSON data needs a header row and at least one data row.");
  }
  const width = Math.max(...rows.map((row) => row.length));
  if (width < 1) throw new DatasetParseError("The JSON data has no columns.");
  const columns = normalizeHeaders(
    Array.from({ length: width }, (_, index) => cellToText(rows[0]?.[index]).trim()),
  );
  return {
    columns,
    rows: rows.slice(1).map((row) =>
      Array.from({ length: width }, (_, index) => cellToText(row[index])),
    ),
  };
}

function columnsAndRowsToDataset(columnsValue: unknown[], rowsValue: unknown[]): ParsedDataset {
  if (columnsValue.length === 0) {
    throw new DatasetParseError("The JSON data has no columns.");
  }
  if (rowsValue.length === 0) {
    throw new DatasetParseError("The JSON data does not contain any rows.");
  }
  const columns = normalizeHeaders(columnsValue.map((value) => cellToText(value).trim()));
  const keys = columnsValue.map((value) => cellToText(value));
  const rows = rowsValue.map((row) => {
    if (Array.isArray(row)) {
      return Array.from({ length: columns.length }, (_, index) => cellToText(row[index]));
    }
    if (isRecord(row)) {
      return keys.map((key) => cellToText(row[key]));
    }
    throw new DatasetParseError("The JSON rows must be arrays or objects.");
  });
  return { columns, rows };
}

function normalizeHeaders(headers: string[]): string[] {
  return dedupeHeaders(
    headers.map((header, index) => {
      const trimmed = header.trim();
      return trimmed === "" ? `Column ${index + 1}` : trimmed;
    }),
  );
}

function dedupeHeaders(headers: string[]): string[] {
  const counts = new Map<string, number>();
  return headers.map((header) => {
    const key = header.toLocaleLowerCase();
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count === 1 ? header : `${header} (${count})`;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cellToText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function escapeTsvCell(value: string): string {
  if (!/[\t\n\r"]/.test(value)) return value;
  return `"${value.replace(/"/g, '""')}"`;
}
