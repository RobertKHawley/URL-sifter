import { formatProbability } from "../../shared/decision";
import type { PageResult, RunStatus, WorkspaceData } from "../../shared/types";
import {
  continueScreening,
  pauseScreening,
  retryCurrentPage,
  skipPageManually,
  stopScreening,
} from "../engine/screeningController";
import { activateTab } from "../engine/contentBridge";
import { hasCustomRowSelection } from "../../shared/rowSelection";
import { overallRowStatus, queueFromPrefilter } from "../model/status";
import { runIsStale } from "../model/signatures";
import { screeningIssues } from "../model/validation";
import { useWorkspaceStore } from "../state/workspaceStore";
import { ExpressionResults } from "./ExpressionResults";
import {
  ActivityIcon,
  CheckIcon,
  ExternalIcon,
  PauseIcon,
  PlayIcon,
  RefreshIcon,
  StopIcon,
  XIcon,
} from "./icons";
import { ActivityLog } from "./ActivityLog";
import {
  ColumnResizeHandle,
  RowResizeHandle,
  useResizableTable,
} from "./tableResize";
import {
  Badge,
  Button,
  Callout,
  Card,
  Details,
  OutcomeBadge,
  ProgressBar,
  StatusBadge,
} from "./ui";
import { ScreeningStartButton } from "./ScreeningStartButton";

export function ScreenStep({
  hasApiKey,
  onOpenSettings,
  onOpenLog,
}: {
  hasApiKey: boolean;
  onOpenSettings: () => void;
  onOpenLog: () => void;
}) {
  const state = useWorkspaceStore();
  const {
    dataset,
    run,
    rows,
    checks,
    targets,
    pageExpressions,
    settings,
    setActiveStep,
  } = state;
  const showPageExpressions = pageExpressions.length > 0;
  const resizable = useResizableTable(showPageExpressions ? 6 : 5, state.sourceText);

  if (!dataset) {
    return (
      <Card>
        <Callout tone="warning" title="Add data first">
          Screening needs a dataset with URLs and checks.
        </Callout>
        <div className="button-row">
          <Button onClick={() => setActiveStep("data")}>Back to data</Button>
        </div>
      </Card>
    );
  }

  if (run.status === "idle") {
    const issues = screeningIssues(state as WorkspaceData, hasApiKey);
    const queue = queueFromPrefilter(state as WorkspaceData);
    return (
      <div className="step-stack">
        <Card className="hero-card">
          <div className="hero-copy">
            <Badge tone="info">Step 4</Badge>
            <h2>Ready when you are</h2>
            <p>
              The extension opens a dedicated runner tab, visits queued URLs in order, extracts
              target text, and requires every enabled check plus every page expression. It
              pauses on a match, or keeps going when automatic continuation is enabled.
            </p>
          </div>
          <div className="hero-mark">
            <PlayIcon size={44} />
          </div>
        </Card>

        <div className="stat-grid">
          <div className="stat-card">
            <span className="stat-label">Queued rows</span>
            <strong>{queue.length}</strong>
          </div>
          <div className="stat-card">
            <span className="stat-label">Page checks</span>
            <strong>{checks.length}</strong>
          </div>
          <div className="stat-card">
            <span className="stat-label">Targets</span>
            <strong>{targets.length === 0 ? "Full page" : targets.length}</strong>
          </div>
          <div className="stat-card">
            <span className="stat-label">Delay</span>
            <strong>{(settings.delayMs / 1000).toFixed(1)}s</strong>
          </div>
        </div>

        {issues.length > 0 ? (
          <Callout tone="warning" title="Finish the setup first">
            <ul className="issue-list">
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
            <div className="button-row callout-buttons">
              <Button onClick={() => setActiveStep("checks")}>Open page checks</Button>
              <Button onClick={() => setActiveStep("prefilter")}>Open pre-screen</Button>
              {!hasApiKey ? <Button onClick={onOpenSettings}>Open settings</Button> : null}
            </div>
          </Callout>
        ) : (
          <Card>
            <div className="card-heading">
              <div>
                <h3>Start the run</h3>
                <p>
                  A dedicated tab opens in the background.{" "}
                  {settings.pauseOnMatch
                    ? "When a page matches, that tab comes to the front so you can review it."
                    : "Matches are recorded and the queue continues automatically."}
                </p>
              </div>
            </div>
            <div className="button-row">
              <ScreeningStartButton />
            </div>
            {hasCustomRowSelection(state.rowSelection) ? (
              <p className="subtle">
                Row selection: {state.rowSelection?.rows.trim() || "all rows"}
                {state.rowSelection?.includeExcluded
                  ? " (including rows excluded by pre-screen)"
                  : ""}.
              </p>
            ) : null}
          </Card>
        )}
      </div>
    );
  }

  const total = run.queue.length;
  const completed = Math.min(total, run.index);
  const status = runStatus(run.status);
  const stale = runIsStale(state as WorkspaceData);
  const currentRow = run.currentRow ?? (run.status === "paused_match" ? run.lastMatchRow : undefined);
  const currentPage = currentRow !== undefined ? rows[currentRow]?.page : undefined;
  const matchPage = run.lastMatchRow !== undefined ? rows[run.lastMatchRow]?.page : undefined;
  const canContinue =
    run.status === "paused_match" ||
    run.status === "paused_user" ||
    run.status === "paused_blocked";
  const canRetry = run.status === "paused_error";
  const actionsDisabled = stale;

  const visibleQueue = buildVisibleQueue(run.queue, run.index);
  const queueStart = Math.max(
    0,
    Math.min(
      run.index - 20,
      Math.max(0, run.queue.length - 200),
    ),
  );

  return (
    <div className="step-stack">
      <Card className={`run-hero run-hero--${status.tone}`}>
        <div className="run-hero-main">
          <div className="run-status-line">
            <Badge tone={status.tone}>{status.label}</Badge>
            <span className="subtle">
              {completed.toLocaleString()} of {total.toLocaleString()} queued rows processed
            </span>
          </div>
          <h2>{runHeadline(run.status, currentPage, matchPage)}</h2>
          <p>{runDescription(run.status, run.error)}</p>
          <ProgressBar value={completed} total={total} />
        </div>
        <div className="run-hero-actions">
          {run.status === "running" ? (
            <>
              <Button variant="danger" onClick={pauseScreening}>
                <PauseIcon size={16} /> Pause
              </Button>
              <Button variant="ghost" onClick={() => void stopScreening()}>
                <StopIcon size={16} /> Stop
              </Button>
            </>
          ) : null}
          {canContinue ? (
            <Button
              variant="primary"
              onClick={() => void continueScreening()}
              disabled={actionsDisabled}
            >
              <PlayIcon size={16} />{" "}
              {run.status === "paused_blocked" ? "Retry page" : "Continue screening"}
            </Button>
          ) : null}
          {canRetry ? (
            <Button
              variant="primary"
              onClick={() => void retryCurrentPage()}
              disabled={actionsDisabled}
            >
              <RefreshIcon size={16} /> Retry current page
            </Button>
          ) : null}
          {run.runnerTabId !== undefined ? (
            <Button variant="ghost" onClick={() => void activateTab(run.runnerTabId!)}>
              <ExternalIcon size={16} /> Open runner tab
            </Button>
          ) : null}
          {(run.status === "finished" || run.status === "stopped") && (
            <Button variant="primary" onClick={() => setActiveStep("results")}>
              View results
            </Button>
          )}
        </div>
      </Card>

      {stale ? (
        <Callout
          tone="warning"
          title="Configuration changed since this run started"
          action={<Button onClick={() => setActiveStep("checks")}>Open page checks</Button>}
        >
          Targets, checks, expressions, thresholds, filters, the cache policy, or the model changed.
          Start a new run to use the new configuration; the current results still reflect the
          configuration used to produce them.
        </Callout>
      ) : null}

      {run.status === "paused_blocked" && run.interruption ? (
        <Callout
          tone="warning"
          title={run.interruption.manual ? "Site interrupted (manual)" : "Site interruption detected"}
          action={
            <div className="button-row">
              <Button onClick={() => void continueScreening()} disabled={actionsDisabled}>
                <RefreshIcon size={16} /> Retry page
              </Button>
              {run.currentRow !== undefined ? (
                <Button
                  onClick={() =>
                    void skipPageManually(run.currentRow!, { continueRun: true })
                  }
                  disabled={actionsDisabled}
                >
                  <XIcon size={16} /> Skip page and continue
                </Button>
              ) : null}
              {run.runnerTabId !== undefined ? (
                <Button variant="ghost" onClick={() => void activateTab(run.runnerTabId!)}>
                  <ExternalIcon size={16} /> Open runner tab
                </Button>
              ) : null}
            </div>
          }
        >
          <p>{run.interruption.message}</p>
          <p className="subtle">
            The run is paused so a rate limit can pass or you can complete a robot check. Resolve
            it in the runner tab, then retry; or skip this page and continue with the remaining
            rows.
          </p>
        </Callout>
      ) : null}

      {run.status === "paused_match" && matchPage ? (
        <Card className="match-card">
          <div className="card-heading">
            <div>
              <Badge tone="good">
                <CheckIcon size={13} /> Match
              </Badge>
              <h3>{matchPage.pageTitle || "Page matched"}</h3>
              <p className="url-line">{matchPage.visitedUrl}</p>
            </div>
            <div className="button-row">
              {run.runnerTabId !== undefined ? (
                <Button onClick={() => void activateTab(run.runnerTabId!)}>
                  <ExternalIcon size={16} /> Open matched page
                </Button>
              ) : null}
              <Button
                variant="primary"
                onClick={() => void continueScreening()}
                disabled={actionsDisabled}
              >
                <PlayIcon size={16} /> Continue when ready
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  if (run.lastMatchRow === undefined) return;
                  void skipPageManually(run.lastMatchRow, { continueRun: true });
                }}
                disabled={actionsDisabled}
                title="Mark this matched page as skipped and continue the queue"
              >
                <XIcon size={16} /> Skip match and continue
              </Button>
            </div>
          </div>
          <PageChecks page={matchPage} checks={checks} expressions={pageExpressions} />
          <PageExtractions page={matchPage} targets={targets} />
        </Card>
      ) : null}

      {run.status === "paused_error" ? (
        <Callout
          tone="error"
          title="The run paused"
          action={
            <div className="button-row">
              <Button onClick={() => void retryCurrentPage()} disabled={actionsDisabled}>
                <RefreshIcon size={16} /> Retry
              </Button>
              <Button variant="ghost" onClick={onOpenSettings}>
                Settings
              </Button>
            </div>
          }
        >
          {run.error || "An unexpected error stopped the run."}
        </Callout>
      ) : null}

      {run.status === "running" && currentPage ? (
        <Card>
          <div className="card-heading">
            <div>
              <Badge tone="running">
                <span className="pulse-dot" /> Visiting
              </Badge>
              <h3>{currentPage.pageTitle || "Loading page"}</h3>
              <p className="url-line">{currentPage.visitedUrl}</p>
            </div>
          </div>
          {currentPage.status === "visiting" ? (
            <div className="subtle-panel">Extracting text and running checks…</div>
          ) : (
            <PageChecks page={currentPage} checks={checks} expressions={pageExpressions} />
          )}
        </Card>
      ) : null}

      <Card>
        <div className="card-heading">
          <div>
            <h3>Queue</h3>
            <p>
              {run.queue.length > 200
                ? `Showing a ${visibleQueue.length}-row window around the current position.`
                : "Every queued URL and its current outcome."}
            </p>
          </div>
          <Badge>{run.queue.length.toLocaleString()} queued</Badge>
        </div>
        <div className="table-scroll table-scroll--tall">
          <table
            ref={resizable.tableRef}
            style={resizable.tableStyle}
            className="data-table queue-table data-table--resizable"
          >
            {resizable.colgroup}
            <thead>
              <tr>
                <th className="row-number">
                  #
                  <ColumnResizeHandle index={0} onStart={resizable.startColumnResize} />
                </th>
                <th>
                  Row
                  <ColumnResizeHandle index={1} onStart={resizable.startColumnResize} />
                </th>
                <th>
                  URL
                  <ColumnResizeHandle index={2} onStart={resizable.startColumnResize} />
                </th>
                <th>
                  Status
                  <ColumnResizeHandle index={3} onStart={resizable.startColumnResize} />
                </th>
                <th>
                  Checks
                  <ColumnResizeHandle index={4} onStart={resizable.startColumnResize} />
                </th>
                {showPageExpressions ? (
                  <th>
                    Expressions
                    <ColumnResizeHandle index={5} onStart={resizable.startColumnResize} />
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {visibleQueue.map((rowIndex, offset) => {
                const rowState = rows[rowIndex];
                const rowStatus = overallRowStatus(rowState);
                const isCurrent = run.currentRow === rowIndex;
                return (
                  <tr
                    key={rowIndex}
                    style={resizable.rowStyle(rowIndex)}
                    className={`${isCurrent ? "current-row" : ""} ${resizable.rowClassName(
                      rowIndex,
                    )}`.trim()}
                  >
                    <td className="row-number">
                      {queueStart + offset + 1}
                      <RowResizeHandle
                        rowKey={rowIndex}
                        onStart={resizable.startRowResize}
                      />
                    </td>
                    <td>{(rowIndex + 1).toLocaleString()}</td>
                    <td className="url-cell">{rowState?.page?.visitedUrl || rowUrlFromData(dataset, state.urlColumnIndex, rowIndex)}</td>
                    <td>
                      <span className="check-cell">
                        <StatusBadge status={rowStatus} />
                        {rowState?.page?.cached ? <Badge tone="info">cached</Badge> : null}
                        {rowState?.page?.manualSkip ? <Badge tone="warn">manual</Badge> : null}
                      </span>
                    </td>
                    <td>
                      <div className="mini-checks">
                        {rowState?.page
                          ? (() => {
                              const visibleChecks = checks.filter((check) => {
                                const result = rowState.page?.checks[check.id];
                                return result && result.outcome !== "unscored";
                              });
                              return visibleChecks.length > 0 ? (
                                visibleChecks.map((check) => {
                                  const result = rowState.page?.checks[check.id];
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
                                    >
                                      {check.label}
                                    </Badge>
                                  );
                                })
                              ) : (
                                <span className="subtle">—</span>
                              );
                            })()
                          : <span className="subtle">—</span>}
                      </div>
                    </td>
                    {showPageExpressions ? (
                      <td>
                        <ExpressionResults
                          expressions={pageExpressions}
                          rules={rowState?.page?.rules}
                          legacyRule={rowState?.page?.rule}
                        />
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <div className="card-heading">
          <div>
            <h3>Activity</h3>
            <p>Requests, selector cache hits, and decisions for this tab.</p>
          </div>
          <Button variant="ghost" onClick={onOpenLog}>
            <ActivityIcon size={16} /> Full log
          </Button>
        </div>
        <ActivityLog limit={8} compact />
      </Card>

      {run.status === "finished" || run.status === "stopped" ? (
        <div className="row-between">
          <Button variant="ghost" onClick={() => setActiveStep("checks")}>
            Configure another run
          </Button>
          <Button variant="primary" onClick={() => setActiveStep("results")}>
            View results
          </Button>
        </div>
      ) : null}

      {!hasApiKey && run.status === "paused_error" ? (
        <Callout tone="warning" title="API key missing">
          Add a key in Settings, then retry the current page.
        </Callout>
      ) : null}
    </div>
  );
}

function PageChecks({
  page,
  checks,
  expressions,
}: {
  page: PageResult;
  checks: WorkspaceData["checks"];
  expressions: WorkspaceData["pageExpressions"];
}) {
  if (Object.keys(page.checks).length === 0) {
    return <div className="subtle-panel">No check results yet.</div>;
  }
  return (
    <div className="check-results">
      {page.cached ? <Badge tone="info">cached outcome</Badge> : null}
      {page.manualSkip ? <Badge tone="warn">skipped manually</Badge> : null}
      {expressions.length > 0 || page.rule ? (
        <ExpressionResults
          expressions={expressions}
          rules={page.rules}
          legacyRule={page.rule}
          layout="stack"
        />
      ) : null}
      {checks.map((check) => {
        const result = page.checks[check.id];
        if (!result) return null;
        return (
          <div className="check-result" key={check.id}>
            <div>
              <strong>{check.label}</strong>
              <span className="subtle">{formatProbability(result.probability)}</span>
            </div>
            <OutcomeBadge
              outcome={result.outcome}
              verdict={result.verdict}
              inverted={check.inverted}
            />
            {result.error ? <span className="field-error">{result.error}</span> : null}
          </div>
        );
      })}
    </div>
  );
}

function PageExtractions({
  page,
  targets,
}: {
  page: PageResult;
  targets: WorkspaceData["targets"];
}) {
  const entries = Object.entries(page.extractions);
  if (entries.length === 0 && !page.previews) return null;
  return (
    <Details summary="Extraction details and full text">
      <div className="extraction-grid">
        {entries.map(([key, extraction]) => {
          const target = targets.find((item) => item.id === key);
          return (
            <div key={key} className="extraction-card">
              <strong>{target?.name ?? (key === "page" ? "Full page" : key)}</strong>
              <div className="meta-line">
                <Badge tone={extraction.source === "cache" ? "good" : extraction.source === "fallback" ? "warn" : "info"}>
                  {extraction.source}
                </Badge>
                <span className="subtle">{extraction.chars.toLocaleString()} chars</span>
                {extraction.truncated ? <Badge tone="warn">truncated</Badge> : null}
              </div>
              {extraction.selectors?.length ? (
                <code className="selector-code">{extraction.selectors.join("\n")}</code>
              ) : extraction.selector ? (
                <code className="selector-code">{extraction.selector}</code>
              ) : null}
              {extraction.note ? <p className="subtle">{extraction.note}</p> : null}
            </div>
          );
        })}
      </div>
      {page.previews ? (
        <div className="preview-grid">
          {Object.entries(page.previews).map(([key, preview]) => {
            const target = targets.find((item) => item.id === key);
            return (
              <div key={key}>
                <span className="payload-label">{target?.name ?? (key === "page" ? "Full page" : key)}</span>
                <pre className="code-block code-block--text">{preview}</pre>
              </div>
            );
          })}
        </div>
      ) : null}
    </Details>
  );
}

function runStatus(status: RunStatus): {
  label: string;
  tone: "neutral" | "good" | "bad" | "warn" | "info" | "running";
} {
  switch (status) {
    case "running":
      return { label: "Screening", tone: "running" };
    case "paused_match":
      return { label: "Match found", tone: "good" };
    case "paused_error":
      return { label: "Paused on error", tone: "bad" };
    case "paused_blocked":
      return { label: "Site interrupted", tone: "warn" };
    case "paused_user":
      return { label: "Paused", tone: "warn" };
    case "finished":
      return { label: "Finished", tone: "good" };
    case "stopped":
      return { label: "Stopped", tone: "neutral" };
    default:
      return { label: "Idle", tone: "neutral" };
  }
}

function runHeadline(status: RunStatus, currentPage?: PageResult, matchPage?: PageResult): string {
  switch (status) {
    case "running":
      return currentPage?.pageTitle || "Visiting the next URL…";
    case "paused_match":
      return matchPage?.pageTitle || "A page matched";
    case "paused_error":
      return "The run needs attention";
    case "paused_blocked":
      return "The site interrupted the visit";
    case "paused_user":
      return "Screening paused";
    case "finished":
      return "Screening finished";
    case "stopped":
      return "Screening stopped";
    default:
      return "Ready";
  }
}

function runDescription(status: RunStatus, error?: string): string {
  switch (status) {
    case "running":
      return "The runner tab is working in the background. You can leave this tab open.";
    case "paused_match":
      return "Review the page, then continue the queue whenever you are ready.";
    case "paused_error":
      return error || "Retry the current page after fixing the problem.";
    case "paused_blocked":
      return "Wait for a rate limit to pass or complete a robot check in the runner tab, then retry the page.";
    case "paused_user":
      return "Continue when you are ready. The current page will be retried if it was interrupted.";
    case "finished":
      return "The queue is empty. Export the results or review individual pages.";
    case "stopped":
      return "The queue was stopped before it finished.";
    default:
      return "";
  }
}

function buildVisibleQueue(queue: number[], index: number): number[] {
  if (queue.length <= 200) return queue;
  const start = Math.max(0, Math.min(index - 20, queue.length - 200));
  return queue.slice(start, start + 200);
}

function rowUrlFromData(
  dataset: NonNullable<WorkspaceData["dataset"]>,
  urlColumnIndex: number | null,
  rowIndex: number,
): string {
  if (urlColumnIndex === null) return "";
  return dataset.rows[rowIndex]?.[urlColumnIndex] ?? "";
}
