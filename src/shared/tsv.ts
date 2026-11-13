export class TsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TsvError";
  }
}

export interface ParsedTsv {
  columns: string[];
  rows: string[][];
}

/**
 * A small RFC-4180-style parser for tab-separated data. It supports quoted
 * cells (which may contain tabs and newlines) and doubled quotes.
 */
export function parseTsv(input: string): ParsedTsv {
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.trim()) throw new TsvError("Paste some TSV data first.");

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

    if (char === "\t") {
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

  if (inQuotes) throw new TsvError("The pasted TSV has an unclosed quoted cell.");
  if (field.length > 0 || row.length > 0) pushRow();

  if (records.length === 0) throw new TsvError("No rows were found in the pasted data.");

  const width = Math.max(...records.map((record) => record.length));
  if (width < 1) throw new TsvError("No columns were found in the pasted data.");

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
    throw new TsvError("The TSV needs a header row and at least one data row.");
  }

  return { columns, rows };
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
