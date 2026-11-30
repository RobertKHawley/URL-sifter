import { formatProbability, resultVerdictLabel } from "../../shared/decision";
import { isRuleFilter } from "../../shared/filterRule";
import { formatLogicValue } from "../../shared/logic";
import type { LogicEvaluation, LogicExpression, WorkspaceData } from "../../shared/types";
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
      header: "__page_text",
      value: (index) => data.rows[index]?.page?.previews?.page ?? "",
    },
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
      value: (index) =>
        expressionSummary(
          data.prefilterExpressions,
          data.rows[index]?.prefilter?.rules,
          data.rows[index]?.prefilter?.rule,
        ),
    },
    {
      header: "__prefilter_rule_pass",
      value: (index) =>
        expressionSummaryPass(
          data.prefilterExpressions,
          data.rows[index]?.prefilter?.rules,
          data.rows[index]?.prefilter?.rule,
        ),
    },
    {
      header: "__page_rule",
      value: (index) =>
        expressionSummary(
          data.pageExpressions,
          data.rows[index]?.page?.rules,
          data.rows[index]?.page?.rule,
        ),
    },
    {
      header: "__page_rule_pass",
      value: (index) =>
        expressionSummaryPass(
          data.pageExpressions,
          data.rows[index]?.page?.rules,
          data.rows[index]?.page?.rule,
        ),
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
    const rule = isRuleFilter(filter);
    extraColumns.push({
      header: `Pre: ${filter.label} (${rule ? "value" : "p"})`,
      value: (index) => {
        const result = data.rows[index]?.prefilter?.checks[filter.id];
        return rule ? (result?.value ?? "") : formatProbability(result?.probability);
      },
    });
    extraColumns.push({
      header: `Pre: ${filter.label} (verdict)`,
      value: (index) =>
        resultVerdictLabel(data.rows[index]?.prefilter?.checks[filter.id], filter.inverted),
    });
  }

  for (const expression of data.prefilterExpressions) {
    extraColumns.push({
      header: `Pre rule: ${expression.name}`,
      value: (index) => {
        const evaluation = data.rows[index]?.prefilter?.rules?.[expression.id];
        return evaluation ? formatLogicValue(evaluation) : "";
      },
    });
    extraColumns.push({
      header: `Pre rule: ${expression.name} (pass)`,
      value: (index) => {
        const evaluation = data.rows[index]?.prefilter?.rules?.[expression.id];
        return evaluation ? String(evaluation.passed) : "";
      },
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

  for (const expression of data.pageExpressions) {
    extraColumns.push({
      header: `Page rule: ${expression.name}`,
      value: (index) => {
        const evaluation = data.rows[index]?.page?.rules?.[expression.id];
        return evaluation ? formatLogicValue(evaluation) : "";
      },
    });
    extraColumns.push({
      header: `Page rule: ${expression.name} (pass)`,
      value: (index) => {
        const evaluation = data.rows[index]?.page?.rules?.[expression.id];
        return evaluation ? String(evaluation.passed) : "";
      },
    });
  }

  for (const target of data.targets) {
    extraColumns.push({
      header: `Target: ${target.name} (selector)`,
      value: (index) => {
        const extraction = data.rows[index]?.page?.extractions[target.id];
        return extraction?.selectors?.length
          ? extraction.selectors.join(" | ")
          : (extraction?.selector ?? "");
      },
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
    extraColumns.push({
      header: `Target: ${target.name} (text)`,
      value: (index) => data.rows[index]?.page?.previews?.[target.id] ?? "",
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

export function toCsv(table: ExportTable): string {
  const lines = [table.headers, ...table.rows].map((row) => row.map(escapeCsvCell).join(","));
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
      prefilterExpressions: data.prefilterExpressions,
      pageExpressions: data.pageExpressions,
      reuseCachedLinks: data.reuseCachedLinks,
      rows:
        data.dataset?.rows.map((cells, index) => ({
          row: index + 1,
          data: Object.fromEntries(columns.map((column, columnIndex) => [column, cells[columnIndex] ?? ""])),
          status: overallRowStatus(data.rows[index]).key,
          prefilter: data.rows[index]?.prefilter ?? null,
          page: data.rows[index]?.page ?? null,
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

function expressionSummary(
  expressions: LogicExpression[],
  rules: Record<string, LogicEvaluation> | undefined,
  legacyRule: LogicEvaluation | undefined,
): string {
  const lines = expressions.flatMap((expression) => {
    const evaluation = rules?.[expression.id];
    return evaluation ? [`${expression.name}: ${formatLogicValue(evaluation)}`] : [];
  });
  if (lines.length > 0) return lines.join("; ");
  return legacyRule ? formatLogicValue(legacyRule) : "";
}

function expressionSummaryPass(
  expressions: LogicExpression[],
  rules: Record<string, LogicEvaluation> | undefined,
  legacyRule: LogicEvaluation | undefined,
): string {
  if (expressions.length === 0) return legacyRule ? String(legacyRule.passed) : "";
  const evaluations = expressions.map((expression) => rules?.[expression.id]);
  if (evaluations.some((evaluation) => evaluation === undefined)) return "";
  return String(evaluations.every((evaluation) => evaluation!.passed));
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

function escapeCsvCell(value: string): string {
  if (!/[,\n\r"]/.test(value)) return value;
  return `"${value.replace(/"/g, '""')}"`;
}
