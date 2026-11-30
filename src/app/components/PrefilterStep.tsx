import { useState } from "react";
import { formatProbability } from "../../shared/decision";
import { isJevFilter, isRuleFilter } from "../../shared/filterRule";
import type { WorkspaceData } from "../../shared/types";
import { cancelPrefilter, startPrefilter } from "../engine/prefilterController";
import { prefilterIsStale } from "../model/signatures";
import { hasPrefilterConditions, overallRowStatus } from "../model/status";
import { prefilterIssues } from "../model/validation";
import { useWorkspaceStore } from "../state/workspaceStore";
import { ConditionCard } from "./ConditionCard";
import { ExpressionListEditor } from "./ExpressionListEditor";
import { ExpressionResults } from "./ExpressionResults";
import {
  FilterIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  SparklesIcon,
  TrashIcon,
} from "./icons";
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
  OutcomeBadge,
  ProgressBar,
  StatusBadge,
} from "./ui";

export function PrefilterStep({
  hasApiKey,
  onOpenSettings,
  onOpenPresets,
}: {
  hasApiKey: boolean;
  onOpenSettings: () => void;
  onOpenPresets: () => void;
}) {
  const state = useWorkspaceStore();
  const {
    dataset,
    filters,
    prefilter,
    prefilterExpressions,
    contexts,
    urlColumnIndex,
    rows,
    run,
    addFilter,
    updateFilter,
    removeFilter,
    moveFilter,
    duplicateFilter,
    addPrefilterExpression,
    updatePrefilterExpression,
    removePrefilterExpression,
    movePrefilterExpression,
    duplicatePrefilterExpression,
    setActiveStep,
    resetResults,
  } = state;
  const [showAll, setShowAll] = useState(false);
  const resizable = useResizableTable(
    3 + (prefilterExpressions.length > 0 ? 1 : 0) + filters.length,
    state.sourceText,
  );

  if (!dataset || urlColumnIndex === null) {
    return (
      <Card>
        <Callout tone="warning" title="Choose your data and URL column first">
          The pre-screen step needs a parsed TSV and a URL column.
        </Callout>
        <div className="button-row">
          <Button onClick={() => setActiveStep("data")}>Back to data</Button>
        </div>
      </Card>
    );
  }

  const running = prefilter.status === "running";
  const issues = prefilterIssues(state as WorkspaceData);
  const jevFilterCount = filters.filter(isJevFilter).length;
  const ruleFilterCount = filters.length - jevFilterCount;
  const needsKey = jevFilterCount > 0;
  const hasConditions = hasPrefilterConditions(state as WorkspaceData);
  const stale = prefilterIsStale(state as WorkspaceData);
  const hasAnyResults = rows.some((row) => row.prefilter);
  const previewRows = showAll ? dataset.rows.length : Math.min(dataset.rows.length, 60);
  const counts = {
    passed: rows.filter((row) => row.prefilter?.status === "passed").length,
    filtered: rows.filter((row) => row.prefilter?.status === "filtered").length,
    invalid: rows.filter(
      (row) => row.prefilter?.status === "invalid_url" || row.prefilter?.status === "no_url",
    ).length,
    duplicate: rows.filter((row) => row.prefilter?.status === "duplicate_url").length,
  };

  const handleRun = () => {
    if (run.status !== "idle" && hasAnyResults) {
      const confirmed = window.confirm(
        "Run pre-screening again? This clears page visit results and starts a fresh screen.",
      );
      if (!confirmed) return;
    }
    void startPrefilter();
  };

  return (
    <div className="step-stack">
      <Card className="hero-card hero-card--compact">
        <div className="hero-copy">
          <Badge tone="info">Step 2</Badge>
          <h2>Filter the rows before visiting anything</h2>
          <p>
            Filters can be Jev yes/no questions or local rules for numbers, text, and category
            values. Jev returns a calibrated probability; local rules match immediately. No browser
            navigation happens here.
          </p>
        </div>
        <div className="hero-mark">
          <FilterIcon size={40} />
        </div>
      </Card>

      <Callout
        tone="info"
        title="Configure this stage with an AI assistant"
        action={
          <Button onClick={onOpenPresets}>
            <SparklesIcon size={16} /> Open AI prompt
          </Button>
        }
      >
        Open Presets → Configure with an AI assistant to describe the row filters, expressions,
        or a complete configuration you want. The prompt includes the current configuration and
        returns importable JSON.
      </Callout>

      {jevFilterCount > 0 && !hasApiKey ? (
        <Callout
          tone="warning"
          title="API key needed for row filters"
          action={<Button onClick={onOpenSettings}>Open settings</Button>}
        >
          Add a TypeSafe API key before running Jev-backed row filters.
        </Callout>
      ) : null}

      <Card>
        <div className="card-heading">
          <div>
            <h3>Row filters</h3>
            <p>
              Ask Jev a yes/no question, or add a local number, text, or category rule. Rules run
              immediately without an API request.
            </p>
          </div>
          <Button onClick={addFilter} disabled={running}>
            <PlusIcon size={16} /> Add filter
          </Button>
        </div>

        {filters.length === 0 ? (
          <div className="subtle-panel">
            <strong>No row filters.</strong> Pre-screening is skipped when there are no filters or
            expressions, so rows go straight to page checks. You can still add page-level checks
            next.
          </div>
        ) : (
          <div className="rule-list">
            {filters.map((filter, index) => (
              <ConditionCard
                key={filter.id}
                kind="filter"
                item={filter}
                index={index}
                total={filters.length}
                columns={dataset.columns}
                contexts={contexts}
                rows={dataset.rows}
                disabled={running}
                onChange={(patch) => updateFilter(filter.id, patch)}
                onRemove={() => removeFilter(filter.id)}
                onDuplicate={() => duplicateFilter(filter.id)}
                onMove={(direction) => moveFilter(filter.id, direction)}
                onOpenSettings={onOpenSettings}
              />
            ))}
          </div>
        )}

        <ExpressionListEditor
          title="Pre-screen expressions"
          description="Add named, optional row-level conditions. Every filter with thresholds enabled must pass, and every expression must also pass."
          emptyText="Individual filter thresholds decide the result. Add a named expression for extra logic."
          expressions={prefilterExpressions}
          refs={filters.map((filter) => ({
            ref: filter.ref,
            label: filter.label || "Untitled filter",
          }))}
          disabled={running}
          stageLabel="filter"
          onAdd={addPrefilterExpression}
          onChange={updatePrefilterExpression}
          onRemove={removePrefilterExpression}
          onMove={movePrefilterExpression}
          onDuplicate={duplicatePrefilterExpression}
        />

        {issues.length > 0 ? (
          <Callout tone="error" title="Fix these before running">
            <ul className="issue-list">
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </Callout>
        ) : null}

        <div className="run-bar">
          <div className="run-bar-copy">
            {!hasConditions ? (
              <>
                <strong>No pre-screen conditions.</strong>
                <span className="subtle">
                  Rows will go straight to page checks. Add a filter or expression to gate them
                  here.
                </span>
              </>
            ) : running ? (
              <>
                <strong>Pre-screening {prefilter.completed.toLocaleString()} of {prefilter.total.toLocaleString()} rows…</strong>
                <span className="subtle">
                  {needsKey
                    ? "One Jev request per row, with all Jev row filters bundled."
                    : ruleFilterCount > 0
                      ? "Evaluating numeric, text, and category rules locally."
                      : "Evaluating pre-screen expressions."}
                </span>
              </>
            ) : prefilter.status === "done" ? (
              <>
                <strong>Pre-screen complete.</strong>
                <span className="subtle">
                  {counts.passed} of {dataset.rows.length} rows passed and are ready for page checks.
                </span>
              </>
            ) : prefilter.status === "cancelled" ? (
              <>
                <strong>Pre-screen paused.</strong>
                <span className="subtle">Re-run to finish every row.</span>
              </>
            ) : prefilter.status === "error" ? (
              <>
                <strong>Pre-screen stopped.</strong>
                <span className="subtle">{prefilter.error}</span>
              </>
            ) : (
              <>
                <strong>{needsKey ? "Ready to pre-screen." : "Ready to validate URLs."}</strong>
                <span className="subtle">
                  {needsKey
                    ? `${dataset.rows.length.toLocaleString()} rows, ${jevFilterCount} Jev filter${
                        jevFilterCount === 1 ? "" : "s"
                      }${
                        ruleFilterCount > 0
                          ? ` and ${ruleFilterCount} local rule${ruleFilterCount === 1 ? "" : "s"}`
                          : ""
                      }.`
                    : ruleFilterCount > 0
                      ? `${dataset.rows.length.toLocaleString()} rows, ${ruleFilterCount} local rule${
                          ruleFilterCount === 1 ? "" : "s"
                        } applied immediately.`
                      : "No row filters configured."}
                </span>
              </>
            )}
          </div>
          <div className="button-row">
            {!hasConditions ? (
              <Button variant="primary" onClick={() => setActiveStep("checks")}>
                <PlayIcon size={16} /> Continue to page checks
              </Button>
            ) : running ? (
              <Button variant="danger" onClick={cancelPrefilter}>
                <PauseIcon size={16} /> Pause
              </Button>
            ) : (
              <Button
                variant="primary"
                onClick={handleRun}
                disabled={issues.length > 0 || (needsKey && !hasApiKey)}
              >
                {hasAnyResults ? <RefreshIcon size={16} /> : <PlayIcon size={16} />}
                {needsKey
                  ? hasAnyResults
                    ? "Run pre-screen again"
                    : "Run pre-screen"
                  : ruleFilterCount > 0
                    ? hasAnyResults
                      ? "Run pre-screen again"
                      : "Run pre-screen"
                    : "Run expressions"}
              </Button>
            )}
          </div>
        </div>

        {(running || prefilter.total > 0) ? (
          <ProgressBar value={prefilter.completed} total={prefilter.total} />
        ) : null}

        {stale && hasConditions ? (
          <Callout tone="warning" title="Pre-screen settings changed">
            Filters, pre-screen expressions, the cache policy, or the model changed. Re-run
            pre-screening so the queue matches the current configuration.
          </Callout>
        ) : null}
      </Card>

      {prefilter.status === "done" && hasConditions ? (
        <div className="stat-grid">
          <div className="stat-card stat-card--good">
            <span className="stat-label">Passed</span>
            <strong>{counts.passed}</strong>
          </div>
          <div className="stat-card">
            <span className="stat-label">Filtered out</span>
            <strong>{counts.filtered}</strong>
          </div>
          <div className="stat-card">
            <span className="stat-label">Invalid / missing URL</span>
            <strong>{counts.invalid}</strong>
          </div>
          <div className="stat-card">
            <span className="stat-label">Duplicate URL</span>
            <strong>{counts.duplicate}</strong>
          </div>
        </div>
      ) : null}

      {hasAnyResults ? (
        <Card>
          <div className="card-heading">
            <div>
              <h3>Pre-screen results</h3>
              <p>Outcome per row. Filter probabilities are appended to the final export.</p>
            </div>
            <Badge>{dataset.rows.length.toLocaleString()} rows</Badge>
          </div>
          <div className="table-scroll table-scroll--tall">
            <table
              ref={resizable.tableRef}
              style={resizable.tableStyle}
              className="data-table data-table--resizable"
            >
              {resizable.colgroup}
              <thead>
                <tr>
                  <th className="row-number">
                    #
                    <ColumnResizeHandle index={0} onStart={resizable.startColumnResize} />
                  </th>
                  <th>
                    URL
                    <ColumnResizeHandle index={1} onStart={resizable.startColumnResize} />
                  </th>
                  <th>
                    Status
                    <ColumnResizeHandle index={2} onStart={resizable.startColumnResize} />
                  </th>
                  {prefilterExpressions.length > 0 ? (
                    <th>
                      Expressions
                      <ColumnResizeHandle index={3} onStart={resizable.startColumnResize} />
                    </th>
                  ) : null}
                  {filters.map((filter, filterIndex) => (
                    <th key={filter.id}>
                      {filter.label}
                      <ColumnResizeHandle
                        index={3 + (prefilterExpressions.length > 0 ? 1 : 0) + filterIndex}
                        onStart={resizable.startColumnResize}
                      />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dataset.rows.slice(0, previewRows).map((row, rowIndex) => {
                  const rowState = rows[rowIndex];
                  const status = overallRowStatus(rowState);
                  return (
                    <tr
                      key={rowIndex}
                      style={resizable.rowStyle(rowIndex)}
                      className={resizable.rowClassName(rowIndex)}
                    >
                      <td className="row-number">
                        {rowIndex + 1}
                        <RowResizeHandle
                          rowKey={rowIndex}
                          onStart={resizable.startRowResize}
                        />
                      </td>
                      <td className="url-cell">{row[urlColumnIndex] || "—"}</td>
                      <td>
                        <span className="check-cell">
                          <StatusBadge status={status} />
                          {rowState?.cachedLink ? (
                            <Badge tone="info" title="Cached link outcome">
                              cached {rowState.cachedLink.status}
                            </Badge>
                          ) : null}
                        </span>
                      </td>
                      {prefilterExpressions.length > 0 ? (
                        <td>
                          <ExpressionResults
                            expressions={prefilterExpressions}
                            rules={rowState?.prefilter?.rules}
                            legacyRule={rowState?.prefilter?.rule}
                          />
                        </td>
                      ) : null}
                      {filters.map((filter) => {
                        const result = rowState?.prefilter?.checks[filter.id];
                        return (
                          <td key={filter.id}>
                            {result ? (
                              <span className="check-cell">
                                <OutcomeBadge
                                  outcome={result.outcome}
                                  verdict={result.verdict}
                                  inverted={filter.inverted}
                                />
                                <span className="subtle">
                                  {isRuleFilter(filter)
                                    ? result.value || "—"
                                    : formatProbability(result.probability)}
                                </span>
                              </span>
                            ) : (
                              <span className="subtle">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!showAll && dataset.rows.length > 60 ? (
            <button className="link-button" type="button" onClick={() => setShowAll(true)}>
              Show all {dataset.rows.length.toLocaleString()} rows
            </button>
          ) : null}
        </Card>
      ) : null}

      <div className="row-between">
        <div className="button-row">
          <Button variant="ghost" onClick={() => setActiveStep("data")}>
            Back to data
          </Button>
          {prefilter.status !== "idle" ? (
            <Button
              variant="ghost"
              onClick={() => {
                if (window.confirm("Reset pre-screen and page results?")) resetResults();
              }}
              disabled={running}
            >
              <TrashIcon size={16} /> Reset results
            </Button>
          ) : null}
        </div>
        <Button variant="primary" onClick={() => setActiveStep("checks")}>
          Continue to page checks
        </Button>
      </div>

      {prefilter.error && prefilter.status === "error" ? (
        <Callout tone="error" title="Pre-screen error">
          {prefilter.error}
        </Callout>
      ) : null}
    </div>
  );
}
