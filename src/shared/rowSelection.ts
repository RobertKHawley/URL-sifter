import type { RowSelection } from "./types";

export type ParsedRowSelection =
  | { ok: true; indices: number[] }
  | { ok: false; error: string };

/**
 * Parse 1-based row numbers and ranges (for example "1-20, 35, 40-50").
 * Blank input and "all" select every row in the dataset.
 */
export function parseRowSelection(
  value: string,
  rowCount: number,
): ParsedRowSelection {
  const trimmed = value.trim();
  if (!trimmed || /^all$/i.test(trimmed)) {
    return {
      ok: true,
      indices: Array.from({ length: Math.max(0, rowCount) }, (_, index) => index),
    };
  }

  const normalized = trimmed.replace(/\s*-\s*/g, "-");
  const tokens = normalized.split(/[\s,;]+/).filter(Boolean);
  const picked = new Set<number>();

  for (const token of tokens) {
    const match = token.match(/^(\d+)(?:-(\d+))?$/);
    if (!match) {
      return { ok: false, error: `“${token}” is not a row number or range.` };
    }
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      return { ok: false, error: `“${token}” is not a valid row range.` };
    }
    if (rowCount <= 0 || start < 1 || end < 1 || start > rowCount || end > rowCount) {
      return {
        ok: false,
        error:
          rowCount > 0
            ? `Rows must be between 1 and ${rowCount.toLocaleString()}.`
            : "There are no rows to select.",
      };
    }
    if (start > end) {
      return { ok: false, error: `Row range ${start}-${end} runs backwards.` };
    }
    for (let row = start; row <= end; row += 1) picked.add(row - 1);
  }

  return { ok: true, indices: [...picked].sort((first, second) => first - second) };
}

export function hasCustomRowSelection(selection: RowSelection | undefined): boolean {
  return Boolean(selection && (selection.rows.trim() || selection.includeExcluded));
}

export function normalizeRowSelection(
  selection: RowSelection | undefined,
): RowSelection | undefined {
  if (!selection) return undefined;
  const rows = selection.rows.trim();
  const includeExcluded = Boolean(selection.includeExcluded);
  if (!rows && !includeExcluded) return undefined;
  return { rows, includeExcluded };
}
