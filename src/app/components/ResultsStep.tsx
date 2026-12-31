import { useMemo, useState } from "react";
import { formatProbability, resultVerdictLabel } from "../../shared/decision";
import { isRuleFilter } from "../../shared/filterRule";
import { parseHttpUrl } from "../../shared/url";
import type { PageResult, RowState, WorkspaceData } from "../../shared/types";
import {
  buildExportTable,
  buildJsonExport,
  toCsv,
  toTsv,
} from "../model/export";
import { markPageAsError, retryPageVisit, skipPageManually } from "../engine/screeningController";
import { prefilterIsStale, runIsStale } from "../model/signatures";
import { overallRowStatus, summaryCounts } from "../model/status";
import { useWorkspaceStore } from "../state/workspaceStore";
import { ExpressionResults } from "./ExpressionResults";
import {
  ColumnResizeHandle,
  RowResizeHandle,
  useResizableTable,
} from "./tableResize";
import {
  AlertIcon,
  ChartIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  ExternalIcon,
  RefreshIcon,
  SearchIcon,
  SpinnerIcon,
} from "./icons";
import {
  Badge,
  Button,
  Callout,
  Card,
  Details,
  EmptyState,
  OutcomeBadge,
  StatusBadge,
} from "./ui";

type ResultFilter = "all" | "matched" | "skipped" | "filtered" | "problems" | "unvisited";
type ExportFormat = "tsv" | "csv" | "json";

export function ResultsStep() {
  const state = useWorkspaceStore();
  const {
    dataset,
    rows,
    filters,
    targets,
    checks,
    prefilterExpressions,
    pageExpressions,
    urlColumnIndex,
    run,
    updateRun,
  } = state;
  const [filter, setFilter] = useState<ResultFilter>("all");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState(50);
  const [exportFormat, setExportFormat] = useState<ExportFormat>("tsv");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const showPageExpressions = pageExpressions.length > 0;
  const resizable = useResizableTable(
    dataset ? dataset.columns.length + (showPageExpressions ? 5 : 4) : 0,
    state.sourceText,
  );

  const table = useMemo(() => buildExportTable(state as WorkspaceData), [state]);
  const summary = summaryCounts(state as WorkspaceData);

  const filteredRows = useMemo(() => {
    if (!dataset) return [];
    const query = search.trim().toLocaleLowerCase();
    return dataset.rows
      .map((cells, index) => ({ cells, index, status: overallRowStatus(rows[index]) }))
      .filter(({ cells, index, status }) => {
        if (!matchesFilter(filter, status.key)) return false;
        if (!query) return true;
        const haystack = [
          ...cells,
          status.label,
          rows[index]?.page?.pageTitle,
          rows[index]?.page?.visitedUrl,
        ]
          .filter(Boolean)
          .join(" ")
          .toLocaleLowerCase();
        return haystack.includes(query);
      });
  }, [dataset, filter, rows, search]);

  if (!dataset) {
    return (
      <Card>
        <Callout tone="warning" title="No data to export">
          Add a dataset first.
        </Callout>
      </Card>
    );
  }

  const exportText = (format: ExportFormat): string => {
    if (format === "json") return buildJsonExport(state as WorkspaceData);
    if (format === "csv") return toCsv(table);
    return toTsv(table);
  };

  const download = (text: string, extension: ExportFormat, type: string) => {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `url-screening-${new Date().toISOString().slice(0, 10)}.${extension}`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownload = () => {
    const type =
      exportFormat === "json"
        ? "application/json"
        : exportFormat === "csv"
          ? "text/csv"
          : "text/tab-separated-values";
    download(exportText(exportFormat), exportFormat, type);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportText(exportFormat));
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 2000);
    } catch {
      setCopyState("error");
    }
  };

  const prefilterStale = prefilterIsStale(state as WorkspaceData);
  const pageRunStale = runIsStale(state as WorkspaceData);
  const retryBusy = run.retryingRow !== undefined;
  const retryAllowed = run.status !== "running" && !retryBusy;

  const retryRow = (rowIndex: number) => {
    if (run.status === "running" || run.retryingRow !== undefined) return;
    void retryPageVisit(rowIndex);
  };

  const markRowError = (rowIndex: number) => {
    if (run.status === "running" || run.retryingRow !== undefined) return;
    if (
      !window.confirm(
        "Mark this listing as an error? Its cached selector and cached link outcome will be removed.",
      )
    ) {
      return;
    }
    void markPageAsError(rowIndex);
  };

  return (
    <div className="step-stack">
      <Card className="hero-card hero-card--compact">
        <div className="hero-copy">
          <Badge tone="info">Step 5</Badge>
          <h2>Results are part of the original data</h2>
          <p>
            Every filter decision and page check adds a column. Download or copy the augmented
            table as TSV or CSV, or take the JSON for further processing.
          </p>
        </div>
        <div className="hero-mark">
          <ChartIcon size={40} />
        </div>
      </Card>

      {prefilterStale ? (
        <Callout tone="warning" title="Pre-screen results are stale">
          The filters, expressions, cache policy, URL column, data, or TypeSafe model changed after
          pre-screening. Re-run pre-screening if you need results that match the current
          configuration.
        </Callout>
      ) : null}
      {pageRunStale ? (
        <Callout tone="warning" title="Page results are stale">
          Targets, checks, expressions, thresholds, the cache policy, or the TypeSafe model changed
          after the page run. Start a new run to refresh them.
        </Callout>
      ) : null}
      {run.retryError ? (
        <Callout
          tone="error"
          title="Could not retry the page"
          action={
            <Button
              size="sm"
              variant="ghost"
              onClick={() => updateRun({ retryError: undefined })}
            >
              Dismiss
            </Button>
          }
        >
          <span className="pre-wrap">{run.retryError}</span>
        </Callout>
      ) : null}

      <div className="stat-grid stat-grid--6">
        <div className="stat-card">
          <span className="stat-label">Rows</span>
          <strong>{summary.total}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Passed pre-screen</span>
          <strong>{summary.passed}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Page screened</span>
          <strong>{summary.visited}</strong>
        </div>
        <div className="stat-card stat-card--good">
          <span className="stat-label">Matches</span>
          <strong>{summary.matched}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Skipped</span>
          <strong>{summary.skipped}</strong>
        </div>
        <div className="stat-card stat-card--bad">
          <span className="stat-label">Errors</span>
          <strong>{summary.errors}</strong>
        </div>
      </div>

      <Card>
        <div className="card-heading results-toolbar">
          <div>
            <h3>Augmented data</h3>
            <p>
              {filteredRows.length.toLocaleString()} of {summary.total.toLocaleString()} rows shown.
              Exports include every row.
            </p>
          </div>
          <div className="button-row">
            <label className="export-format">
              <span>Format</span>
              <select
                className="select"
                value={exportFormat}
                onChange={(event) => {
                  setExportFormat(event.target.value as ExportFormat);
                  setCopyState("idle");
                }}
              >
                <option value="tsv">TSV</option>
                <option value="csv">CSV</option>
                <option value="json">JSON</option>
              </select>
            </label>
            <Button onClick={handleDownload}>
              <DownloadIcon size={16} /> Download {exportFormat.toUpperCase()}
            </Button>
            <Button variant="ghost" onClick={() => void handleCopy()}>
              {copyState === "copied" ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
              {copyState === "copied" ? "Copied" : `Copy ${exportFormat.toUpperCase()}`}
            </Button>
          </div>
        </div>

        <div className="results-controls">
          <div className="filter-tabs" role="tablist" aria-label="Result filters">
            {(
              [
                ["all", "All"],
                ["matched", "Matches"],
                ["skipped", "Skipped"],
                ["filtered", "Filtered out"],
                ["problems", "Problems"],
                ["unvisited", "Unvisited"],
              ] as Array<[ResultFilter, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={`filter-tab ${filter === value ? "active" : ""}`}
                onClick={() => {
                  setFilter(value);
                  setVisibleCount(50);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <label className="search-field">
            <SearchIcon size={17} />
            <input
              className="input"
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setVisibleCount(50);
              }}
              placeholder="Search rows, URLs, or titles"
            />
          </label>
        </div>

        {filteredRows.length === 0 ? (
          <EmptyState icon={<ChartIcon size={30} />} title="No rows match this view">
            Try another filter or clear the search.
          </EmptyState>
        ) : (
          <div className="table-scroll table-scroll--results">
            <table
              ref={resizable.tableRef}
              style={resizable.tableStyle}
              className="data-table results-table data-table--resizable"
            >
              {resizable.colgroup}
              <thead>
                <tr>
                  <th className="row-number">
                    #
                    <ColumnResizeHandle index={0} onStart={resizable.startColumnResize} />
                  </th>
                  <th>
                    Status
                    <ColumnResizeHandle index={1} onStart={resizable.startColumnResize} />
                  </th>
                  <th>
                    Checks
                    <ColumnResizeHandle index={2} onStart={resizable.startColumnResize} />
                  </th>
                  {showPageExpressions ? (
                    <th>
                      Expressions
                      <ColumnResizeHandle index={3} onStart={resizable.startColumnResize} />
                    </th>
                  ) : null}
                  {dataset.columns.map((column, index) => (
                    <th key={`${column}_${index}`} className={index === urlColumnIndex ? "url-column" : ""}>
                      {column}
                      <ColumnResizeHandle
                        index={3 + (showPageExpressions ? 1 : 0) + index}
                        onStart={resizable.startColumnResize}
                      />
                    </th>
                  ))}
                  <th>
                    Actions
                    <ColumnResizeHandle
                      index={dataset.columns.length + 3 + (showPageExpressions ? 1 : 0)}
                      onStart={resizable.startColumnResize}
                    />
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.slice(0, visibleCount).map(({ cells, index, status }) => {
                  const row = rows[index];
                  const isExpanded = expanded === index;
                  return (
                    <ResultRow
                      key={index}
                      rowIndex={index}
                      cells={cells}
                      columns={dataset.columns}
                      urlColumnIndex={urlColumnIndex}
                      row={row}
                      status={status}
                      checks={checks}
                      expanded={isExpanded}
                      onToggle={() => setExpanded(isExpanded ? null : index)}
                      filters={filters}
                      targets={targets}
                      prefilterExpressions={prefilterExpressions}
                      pageExpressions={pageExpressions}
                      onRetry={() => retryRow(index)}
                      onMarkError={() => markRowError(index)}
                      retrying={run.retryingRow === index}
                      retryAllowed={retryAllowed}
                      resizable={resizable}
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {visibleCount < filteredRows.length ? (
          <div className="load-more">
            <Button variant="ghost" onClick={() => setVisibleCount((count) => count + 100)}>
              <ChevronDownIcon size={16} /> Show more
            </Button>
          </div>
        ) : null}

        {copyState === "error" ? (
          <Callout tone="error" title="Could not copy">
            Clipboard access was denied. Use Download instead.
          </Callout>
        ) : null}
      </Card>

      <Details summary="What each appended column means">
        <ul className="help-list">
          <li>
            <code>__status</code> is the final row state: filtered out, matched, skipped, error, and so
            on.
          </li>
          <li>
            <code>Pre: … (p)</code> is the effective probability for the row filter, and{" "}
            <code>Pre: … (verdict)</code> is its thresholded answer.
          </li>
          <li>
            <code>Page: … (p)</code> and <code>Page: … (verdict)</code> are the same for page
            checks.
          </li>
          <li>
            <code>__prefilter_rule</code> and <code>__page_rule</code> summarize every named
            expression; the matching <code>_pass</code> columns record whether all of them passed.
            Each expression also exports its own value and pass columns. A flipped filter or check
            uses its effective probability, so <code>1 - Jev</code>.
          </li>
          <li>
            A verdict of <code>Off</code> means thresholds were disabled for that filter or check.
            Its probability column is still exported.
          </li>
          <li>
            <code>__cache_status</code> shows whether the row reused a previously cached link
            outcome, and <code>__cache_checked_at</code> records when it was cached.
          </li>
          <li>
            <code>Target: …</code> columns record the cached CSS selector, extraction source,
            character count, and full extracted text for each configured target.{" "}
            <code>__page_text</code> contains the full-page extraction when one was used.
          </li>
        </ul>
      </Details>
    </div>
  );
}

function ResultRow({
  rowIndex,
  cells,
  columns,
  urlColumnIndex,
  row,
  status,
  checks,
  expanded,
  onToggle,
  filters,
  targets,
  prefilterExpressions,
  pageExpressions,
  onRetry,
  onMarkError,
  retrying,
  retryAllowed,
  resizable,
}: {
  rowIndex: number;
  cells: string[];
  columns: string[];
  urlColumnIndex: number | null;
  row: RowState | undefined;
  status: ReturnType<typeof overallRowStatus>;
  checks: WorkspaceData["checks"];
  expanded: boolean;
  onToggle: () => void;
  filters: WorkspaceData["filters"];
  targets: WorkspaceData["targets"];
  prefilterExpressions: WorkspaceData["prefilterExpressions"];
  pageExpressions: WorkspaceData["pageExpressions"];
  onRetry: () => void;
  onMarkError: () => void;
  retrying: boolean;
  retryAllowed: boolean;
  resizable: ReturnType<typeof useResizableTable>;
}) {
  const page = row?.page;
  const hasUrl = urlColumnIndex !== null && Boolean(cells[urlColumnIndex]?.trim());
  const visibleChecks = page
    ? checks.filter((check) => {
        const result = page.checks[check.id];
        return result && result.outcome !== "unscored";
      })
    : [];
  return (
    <>
      <tr
        className={`result-row ${resizable.rowClassName(rowIndex)}`.trim()}
        style={resizable.rowStyle(rowIndex)}
        onClick={onToggle}
        title="Open row details"
      >
        <td className="row-number">
          {rowIndex + 1}
          <RowResizeHandle rowKey={rowIndex} onStart={resizable.startRowResize} />
        </td>
        <td>
          <StatusBadge status={status} />
        </td>
        <td>
          <div className="mini-checks">
            {visibleChecks.length > 0
              ? visibleChecks.map((check) => {
                  const result = page?.checks[check.id];
                  return (
                    <Badge
                      key={check.id}
                      tone={
                        !result
                          ? "neutral"
                          : result.outcome === "pass"
                            ? "good"
                            : result.outcome === "fail"
                              ? "bad"
                              : result.outcome === "uncertain"
                                ? "warn"
                                : "bad"
                      }
                      title={
                        result?.probability === undefined
                          ? check.label
                          : `${check.label}: ${formatProbability(result.probability)}`
                      }
                    >
                      {check.label}
                    </Badge>
                  );
                })
              : <span className="subtle">—</span>}
          </div>
        </td>
        {pageExpressions.length > 0 ? (
          <td>
            <ExpressionResults
              expressions={pageExpressions}
              rules={page?.rules}
              legacyRule={page?.rule}
            />
          </td>
        ) : null}
        {columns.map((_, columnIndex) => (
          <td key={columnIndex} className={columnIndex === urlColumnIndex ? "url-cell" : ""}>
            {cells[columnIndex] || "—"}
          </td>
        ))}
        <td>
          <div className="row-actions">
            <button
              className="icon-button"
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onRetry();
              }}
              disabled={!hasUrl || !retryAllowed}
              aria-label={`Retry visit and evaluation for row ${rowIndex + 1}`}
              title={
                hasUrl
                  ? "Visit this URL again and rerun its page checks"
                  : "This row has no URL"
              }
            >
              {retrying ? <SpinnerIcon size={16} /> : <RefreshIcon size={16} />}
            </button>
            <button
              className="icon-button"
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onMarkError();
              }}
              disabled={!page || !retryAllowed}
              aria-label={`Mark row ${rowIndex + 1} as an error`}
              title="Mark this listing as an error and remove cached outcomes"
            >
              <AlertIcon size={16} />
            </button>
            <button
              className="icon-button"
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onToggle();
              }}
              aria-label="Toggle row details"
              aria-expanded={expanded}
            >
              <ChevronDownIcon size={17} className={expanded ? "rotated" : ""} />
            </button>
          </div>
        </td>
      </tr>
      {expanded ? (
        <tr className="detail-row">
          <td colSpan={columns.length + (pageExpressions.length > 0 ? 5 : 4)}>
            <RowDetail
              rowIndex={rowIndex}
              row={row}
              filters={filters}
              checks={checks}
              targets={targets}
              page={page}
              prefilterExpressions={prefilterExpressions}
              pageExpressions={pageExpressions}
              onRetry={onRetry}
              onMarkError={onMarkError}
              retrying={retrying}
              retryAllowed={retryAllowed && hasUrl}
            />
          </td>
        </tr>
      ) : null}
    </>
  );
}

function RowDetail({
  rowIndex,
  row,
  filters,
  checks,
  targets,
  page,
  prefilterExpressions,
  pageExpressions,
  onRetry,
  onMarkError,
  retrying,
  retryAllowed,
}: {
  rowIndex: number;
  row: RowState | undefined;
  filters: WorkspaceData["filters"];
  checks: WorkspaceData["checks"];
  targets: WorkspaceData["targets"];
  page: PageResult | undefined;
  prefilterExpressions: WorkspaceData["prefilterExpressions"];
  pageExpressions: WorkspaceData["pageExpressions"];
  onRetry: () => void;
  onMarkError: () => void;
  retrying: boolean;
  retryAllowed: boolean;
}) {
  return (
    <div className="row-detail">
      <div className="detail-columns">
        <section>
          <h4>Pre-screen</h4>
          {row?.prefilter ? (
            <>
              <p className="subtle">
                {row.prefilter.status.replaceAll("_", " ")}
                {row.prefilter.cached ? ` · reused cached ${row.prefilter.cached} outcome` : ""}
              </p>
              {row.prefilter.note ? <p className="subtle">{row.prefilter.note}</p> : null}
              {prefilterExpressions.length > 0 || row.prefilter.rule ? (
                <ExpressionResults
                  expressions={prefilterExpressions}
                  rules={row.prefilter.rules}
                  legacyRule={row.prefilter.rule}
                  layout="stack"
                />
              ) : null}
              {filters.map((filter) => {
                const result = row.prefilter?.checks[filter.id];
                if (!result) return null;
                return (
                  <div className="detail-check" key={filter.id}>
                    <div>
                      <strong>{filter.label}</strong>
                      <span className="subtle">
                        {isRuleFilter(filter)
                          ? result.value || "—"
                          : formatProbability(result.probability)}
                      </span>
                    </div>
                    <OutcomeBadge
                      outcome={result.outcome}
                      verdict={result.verdict}
                      inverted={filter.inverted}
                    />
                  </div>
                );
              })}
              {row.prefilter.error ? <p className="field-error">{row.prefilter.error}</p> : null}
            </>
          ) : (
            <p className="subtle">Not pre-screened.</p>
          )}
        </section>

        <section>
          <h4>Page checks</h4>
          <div className="button-row detail-actions">
            <Button
              size="sm"
              onClick={onRetry}
              disabled={!retryAllowed}
              loading={retrying}
            >
              <RefreshIcon size={14} /> {retrying ? "Retrying page" : "Retry visit and evaluation"}
            </Button>
            {page ? (
              <Button
                size="sm"
                variant="danger"
                onClick={onMarkError}
                disabled={!retryAllowed}
              >
                <AlertIcon size={14} /> Mark as error
              </Button>
            ) : null}
          </div>
          {page ? (
            <>
              <p className="subtle">
                {page.pageTitle || "Untitled page"}
                {page.visitedUrl ? (
                  <>
                    {" · "}
                    {parseHttpUrl(page.visitedUrl) ? (
                      <a href={page.visitedUrl} target="_blank" rel="noreferrer noopener">
                        {page.visitedUrl} <ExternalIcon size={12} />
                      </a>
                    ) : (
                      page.visitedUrl
                    )}
                  </>
                ) : null}
              </p>
              <div className="button-row">
                {page.cached ? <Badge tone="info">cached outcome</Badge> : null}
                {page.manualSkip ? <Badge tone="warn">skipped manually</Badge> : null}
                {page.status === "matched" || page.status === "blocked" ? (
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={!retryAllowed}
                    onClick={() => {
                      if (
                        !window.confirm(
                          page.status === "blocked"
                            ? "Mark this interrupted page as skipped?"
                            : "Mark this matched page as skipped?",
                        )
                      ) {
                        return;
                      }
                      void skipPageManually(rowIndex);
                    }}
                  >
                    {page.status === "blocked" ? "Skip page" : "Skip match"}
                  </Button>
                ) : null}
              </div>
              {pageExpressions.length > 0 || page.rule ? (
                <ExpressionResults
                  expressions={pageExpressions}
                  rules={page.rules}
                  legacyRule={page.rule}
                  layout="stack"
                />
              ) : null}
              {checks.map((check) => {
                const result = page.checks[check.id];
                if (!result) return null;
                return (
                  <div className="detail-check" key={check.id}>
                    <div>
                      <strong>{check.label}</strong>
                      <span className="subtle">
                        {formatProbability(result.probability)} ·{" "}
                        {resultVerdictLabel(result, check.inverted)}
                      </span>
                    </div>
                    <OutcomeBadge
                      outcome={result.outcome}
                      verdict={result.verdict}
                      inverted={check.inverted}
                    />
                  </div>
                );
              })}
              {page.error ? <p className="field-error">{page.error}</p> : null}
              {page.note ? <p className="subtle">{page.note}</p> : null}
            </>
          ) : (
            <p className="subtle">No page visit recorded for this row.</p>
          )}
        </section>

        <section>
          <h4>Extraction</h4>
          {page && Object.keys(page.extractions).length > 0 ? (
            Object.entries(page.extractions).map(([key, extraction]) => (
              <div className="detail-check detail-check--stack" key={key}>
                <div>
                  <strong>{targets.find((target) => target.id === key)?.name ?? (key === "page" ? "Full page" : key)}</strong>
                  <span className="subtle">
                    {extraction.source} · {extraction.chars.toLocaleString()} chars
                    {extraction.truncated ? " · truncated" : ""}
                  </span>
                  {extraction.selectors?.length ? (
                    <code className="selector-code">{extraction.selectors.join("\n")}</code>
                  ) : extraction.selector ? (
                    <code className="selector-code">{extraction.selector}</code>
                  ) : null}
                  {extraction.note ? <p className="subtle">{extraction.note}</p> : null}
                </div>
              </div>
            ))
          ) : (
            <p className="subtle">No extraction recorded.</p>
          )}
          {page?.previews ? (
            <Details summary="Full extracted text">
              {Object.entries(page.previews).map(([key, preview]) => (
                <div key={key} className="preview-block">
                  <span className="payload-label">
                    {targets.find((target) => target.id === key)?.name ?? (key === "page" ? "Full page" : key)}
                  </span>
                  <pre className="code-block code-block--text">{preview}</pre>
                </div>
              ))}
            </Details>
          ) : null}
        </section>
      </div>
    </div>
  );
}

function matchesFilter(filter: ResultFilter, status: ReturnType<typeof overallRowStatus>["key"]): boolean {
  switch (filter) {
    case "all":
      return true;
    case "matched":
      return status === "matched";
    case "skipped":
      return status === "skipped";
    case "filtered":
      return status === "filtered_out";
    case "problems":
      return (
        status === "invalid_url" ||
        status === "no_url" ||
        status === "duplicate_url" ||
        status === "error" ||
        status === "blocked"
      );
    case "unvisited":
      return (
        status === "not_screened" ||
        status === "ready" ||
        status === "queued" ||
        status === "visiting" ||
        status === "stopped"
      );
    default:
      return true;
  }
}
