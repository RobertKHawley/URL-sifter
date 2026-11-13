import { formatProbability, resultVerdictLabel } from "../../shared/decision";
import { formatLogicValue } from "../../shared/logic";
import type { WorkspaceData } from "../../shared/types";
import { overallRowStatus, rowUrl } from "../model/status";
import { prefilterSignature, runSignature } from "../model/signatures";

export interface ExportTable {
  headers: string[];
  rows: string[][];
}

interface ExtraColumn {
  header: string;
  value: (rowIndex: number) => string;
}

export function buildExportTable(data: WorkspaceData): ExportTable {
  if (!data.dataset) return { headers: [], rows: [] };

  const extraColumns: ExtraColumn[] = [
    { header: "__row", value: (index) => String(index + 1) },
    { header: "__status", value: (index) => overallRowStatus(data.rows[index]).key },
    { header: "__status_label", value: (index) => overallRowStatus(data.rows[index]).label },
    { header: "__url", value: (index) => rowUrl(data, index) },
    { header: "__prefilter_status", value: (index) => data.rows[index]?.prefilter?.status ?? "" },
    { header: "__page_status", value: (index) => data.rows[index]?.page?.status ?? "" },
    { header: "__visited_url", value: (index) => data.rows[index]?.page?.visitedUrl ?? "" },
    { header: "__page_title", value: (index) => data.rows[index]?.page?.pageTitle ?? "" },
    {
      header: "__cache_status",
      value: (index) =>
        data.rows[index]?.cachedLink?.status ??
        (data.rows[index]?.page?.cached ? "reused" : ""),
    },
    {
      header: "__cache_checked_at",
      value: (index) => {
        const checkedAt = data.rows[index]?.cachedLink?.cachedAt;
        return checkedAt === undefined ? "" : new Date(checkedAt).toISOString();
      },
    },
    {
      header: "__prefilter_rule",
      value: (index) => {
        const rule = data.rows[index]?.prefilter?.rule;
        return rule ? formatLogicValue(rule) : "";
      },
    },
    {
      header: "__prefilter_rule_pass",
      value: (index) => {
        const rule = data.rows[index]?.prefilter?.rule;
        return rule ? String(rule.passed) : "";
      },
    },
    {
      header: "__page_rule",
      value: (index) => {
        const rule = data.rows[index]?.page?.rule;
        return rule ? formatLogicValue(rule) : "";
      },
    },
    {
      header: "__page_rule_pass",
      value: (index) => {
        const rule = data.rows[index]?.page?.rule;
        return rule ? String(rule.passed) : "";
      },
    },
    {
      header: "__note",
      value: (index) =>
        [
          data.rows[index]?.prefilter?.error,
          data.rows[index]?.page?.error,
          data.rows[index]?.page?.note,
        ]
          .filter(Boolean)
          .join(" | "),
    },
  ];

  for (const filter of data.filters) {
    extraColumns.push({
      header: `Pre: ${filter.label} (p)`,
      value: (index) => formatProbability(data.rows[index]?.prefilter?.checks[filter.id]?.probability),
    });
    extraColumns.push({
      header: `Pre: ${filter.label} (verdict)`,
      value: (index) =>
        resultVerdictLabel(data.rows[index]?.prefilter?.checks[filter.id], filter.inverted),
    });
  }

  for (const check of data.checks) {
    extraColumns.push({
      header: `Page: ${check.label} (p)`,
      value: (index) => formatProbability(data.rows[index]?.page?.checks[check.id]?.probability),
    });
    extraColumns.push({
      header: `Page: ${check.label} (verdict)`,
      value: (index) =>
        resultVerdictLabel(data.rows[index]?.page?.checks[check.id], check.inverted),
    });
  }

  for (const target of data.targets) {
    extraColumns.push({
      header: `Target: ${target.name} (selector)`,
      value: (index) => data.rows[index]?.page?.extractions[target.id]?.selector ?? "",
    });
    extraColumns.push({
      header: `Target: ${target.name} (source)`,
      value: (index) => data.rows[index]?.page?.extractions[target.id]?.source ?? "",
    });
    extraColumns.push({
      header: `Target: ${target.name} (chars)`,
      value: (index) => {
        const chars = data.rows[index]?.page?.extractions[target.id]?.chars;
        return chars === undefined ? "" : String(chars);
      },
    });
  }

  const headers = uniqueHeaders([
    ...data.dataset.columns,
    ...extraColumns.map((column) => column.header),
  ]);
  const rows = data.dataset.rows.map((cells, index) => [
    ...data.dataset!.columns.map((_, columnIndex) => cells[columnIndex] ?? ""),
    ...extraColumns.map((column) => column.value(index)),
  ]);

  return { headers, rows };
}

export function toTsv(table: ExportTable): string {
  const lines = [table.headers, ...table.rows].map((row) => row.map(escapeTsvCell).join("\t"));
  return `${lines.join("\n")}\n`;
}

export function buildJsonExport(data: WorkspaceData): string {
  const columns = data.dataset?.columns ?? [];
  return JSON.stringify(
    {
      app: "url-sifter",
      version: 2,
      exportedAt: new Date().toISOString(),
      prefilterSignature: data.dataset ? prefilterSignature(data) : null,
      runSignature: data.dataset ? runSignature(data) : null,
      columns,
      prefilterRule: data.prefilterRule,
      pageRule: data.pageRule,
      reuseCachedLinks: data.reuseCachedLinks,
      rows:
        data.dataset?.rows.map((cells, index) => ({
          row: index + 1,
          data: Object.fromEntries(columns.map((column, columnIndex) => [column, cells[columnIndex] ?? ""])),
          status: overallRowStatus(data.rows[index]).key,
          prefilter: data.rows[index]?.prefilter ?? null,
          page: data.rows[index]?.page
            ? { ...data.rows[index].page, previews: undefined }
            : null,
        })) ?? [],
      filters: data.filters,
      targets: data.targets,
      checks: data.checks,
      settings: data.settings,
      prefilterProgress: data.prefilter,
      runProgress: data.run,
    },
    null,
    2,
  );
}

function uniqueHeaders(headers: string[]): string[] {
  const counts = new Map<string, number>();
  return headers.map((header) => {
    const base = header.trim() || "Column";
    const key = base.toLocaleLowerCase();
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function escapeTsvCell(value: string): string {
  if (!/[\t\n\r"]/.test(value)) return value;
  return `"${value.replace(/"/g, '""')}"`;
}
