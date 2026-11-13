import { useMemo, useState } from "react";
import { formatProbability, resultVerdictLabel } from "../../shared/decision";
import { formatLogicValue } from "../../shared/logic";
import { parseHttpUrl } from "../../shared/url";
import type { PageResult, RowState, WorkspaceData } from "../../shared/types";
import {
  buildExportTable,
  buildJsonExport,
  toTsv,
} from "../model/export";
import { skipPageManually } from "../engine/screeningController";
import { prefilterIsStale, runIsStale } from "../model/signatures";
import { overallRowStatus, summaryCounts } from "../model/status";
import { useWorkspaceStore } from "../state/workspaceStore";
import {
  ChartIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  DownloadIcon,
  ExternalIcon,
  SearchIcon,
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

export function ResultsStep() {
  const state = useWorkspaceStore();
  const { dataset, rows, filters, targets, checks, urlColumnIndex } = state;
  const [filter, setFilter] = useState<ResultFilter>("all");
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [visibleCount, setVisibleCount] = useState(50);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");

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

  const download = (text: string, extension: "tsv" | "json", type: string) => {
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

  const copyTsv = async () => {
    try {
      await navigator.clipboard.writeText(toTsv(table));
      setCopyState("copied");
      setTimeout(() => setCopyState("idle"), 2000);
    } catch {
      setCopyState("error");
    }
  };

  const prefilterStale = prefilterIsStale(state as WorkspaceData);
  const pageRunStale = runIsStale(state as WorkspaceData);

  return (
    <div className="step-stack">
      <Card className="hero-card hero-card--compact">
        <div className="hero-copy">
          <Badge tone="info">Step 5</Badge>
          <h2>Results are part of the original data</h2>
          <p>
            Every filter decision and page check adds a column. Download the augmented TSV for a
            spreadsheet, or take the JSON for further processing.
          </p>
        </div>
        <div className="hero-mark">
          <ChartIcon size={40} />
        </div>
      </Card>

      {prefilterStale ? (
        <Callout tone="warning" title="Pre-screen results are stale">
          The filters, pass rule, cache policy, URL column, data, or TypeSafe model changed after
          pre-screening. Re-run pre-screening if you need results that match the current
          configuration.
        </Callout>
      ) : null}
      {pageRunStale ? (
        <Callout tone="warning" title="Page results are stale">
          Targets, checks, pass rules, thresholds, the cache policy, or the TypeSafe model changed
          after the page run. Start a new run to refresh them.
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
            <Button onClick={() => download(toTsv(table), "tsv", "text/tab-separated-values")}>
              <DownloadIcon size={16} /> Download TSV
            </Button>
            <Button onClick={() => download(buildJsonExport(state as WorkspaceData), "json", "application/json")}>
              <DownloadIcon size={16} /> Download JSON
            </Button>
            <Button variant="ghost" onClick={() => void copyTsv()}>
              {copyState === "copied" ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
              {copyState === "copied" ? "Copied" : "Copy TSV"}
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
            <table className="data-table results-table">
              <thead>
                <tr>
                  <th className="row-number">#</th>
                  <th>Status</th>
                  <th>Checks</th>
                  {dataset.columns.map((column, index) => (
                    <th key={`${column}_${index}`} className={index === urlColumnIndex ? "url-column" : ""}>
                      {column}
                    </th>
                  ))}
                  <th />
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
            Clipboard access was denied. Use Download TSV instead.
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
            <code>__prefilter_rule</code> and <code>__page_rule</code> record the pass-rule result;
            the matching <code>_pass</code> columns record the boolean decision. A flipped filter or
            check uses its effective probability, so <code>1 - Jev</code>.
          </li>
          <li>
            <code>__cache_status</code> shows whether the row reused a previously cached link
            outcome, and <code>__cache_checked_at</code> records when it was cached.
          </li>
          <li>
            <code>Target: …</code> columns record the cached CSS selector, extraction source, and
            character count for each configured target.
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
}) {
  const page = row?.page;
  return (
    <>
      <tr className="result-row" onClick={onToggle} title="Open row details">
        <td className="row-number">{rowIndex + 1}</td>
        <td>
          <StatusBadge status={status} />
        </td>
        <td>
          <div className="mini-checks">
            {page
              ? checks.map((check) => {
                  const result = page.checks[check.id];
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
                                : result.outcome === "unscored"
                                  ? "neutral"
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
        {columns.map((_, columnIndex) => (
          <td key={columnIndex} className={columnIndex === urlColumnIndex ? "url-cell" : ""}>
            {cells[columnIndex] || "—"}
          </td>
        ))}
        <td>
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
        </td>
      </tr>
      {expanded ? (
        <tr className="detail-row">
          <td colSpan={columns.length + 4}>
            <RowDetail
              rowIndex={rowIndex}
              row={row}
              filters={filters}
              checks={checks}
              targets={targets}
              page={page}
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
}: {
  rowIndex: number;
  row: RowState | undefined;
  filters: WorkspaceData["filters"];
  checks: WorkspaceData["checks"];
  targets: WorkspaceData["targets"];
  page: PageResult | undefined;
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
              {row.prefilter.rule ? (
                <div className="detail-check">
                  <div>
                    <strong>Pre-screen pass rule</strong>
                    <span className="subtle">{formatLogicValue(row.prefilter.rule)}</span>
                  </div>
                  <OutcomeBadge outcome={row.prefilter.rule.passed ? "pass" : "fail"} />
                </div>
              ) : null}
              {filters.map((filter) => {
                const result = row.prefilter?.checks[filter.id];
                if (!result) return null;
                return (
                  <div className="detail-check" key={filter.id}>
                    <div>
                      <strong>{filter.label}</strong>
                      <span className="subtle">{formatProbability(result.probability)}</span>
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
                {page.status === "matched" ? (
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      if (!window.confirm("Mark this matched page as skipped?")) return;
                      void skipPageManually(rowIndex);
                    }}
                  >
                    Skip match
                  </Button>
                ) : null}
              </div>
              {page.rule ? (
                <div className="detail-check">
                  <div>
                    <strong>Page pass rule</strong>
                    <span className="subtle">
                      {formatLogicValue(page.rule)}
                      {page.rule.kind === "score" ? ` · threshold ${page.rule.threshold}` : ""}
                    </span>
                  </div>
                  <OutcomeBadge outcome={page.rule.passed ? "pass" : "fail"} />
                </div>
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
                  {extraction.selector ? <code className="selector-code">{extraction.selector}</code> : null}
                  {extraction.note ? <p className="subtle">{extraction.note}</p> : null}
                </div>
              </div>
            ))
          ) : (
            <p className="subtle">No extraction recorded.</p>
          )}
          {page?.previews ? (
            <Details summary="Extracted text preview">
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
        status === "error"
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
