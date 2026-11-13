import { useState } from "react";
import { formatProbability } from "../../shared/decision";
import type { WorkspaceData } from "../../shared/types";
import { cancelPrefilter, startPrefilter } from "../engine/prefilterController";
import { prefilterIsStale } from "../model/signatures";
import { overallRowStatus } from "../model/status";
import { prefilterIssues } from "../model/validation";
import { useWorkspaceStore } from "../state/workspaceStore";
import { FilterIcon, PauseIcon, PlayIcon, PlusIcon, RefreshIcon, TrashIcon } from "./icons";
import {
  Badge,
  Button,
  Callout,
  Card,
  Details,
  Field,
  OutcomeBadge,
  ProgressBar,
  StatusBadge,
  ThresholdControl,
} from "./ui";

export function PrefilterStep({
  hasApiKey,
  onOpenSettings,
}: {
  hasApiKey: boolean;
  onOpenSettings: () => void;
}) {
  const state = useWorkspaceStore();
  const {
    dataset,
    filters,
    prefilter,
    urlColumnIndex,
    rows,
    run,
    addFilter,
    updateFilter,
    removeFilter,
    setActiveStep,
    resetResults,
  } = state;
  const [showAll, setShowAll] = useState(false);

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
  const needsKey = filters.length > 0;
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
            Each filter is a yes/no question about one row. Jev returns a calibrated probability;
            your thresholds decide whether the row moves on. No browser navigation happens here.
          </p>
        </div>
        <div className="hero-mark">
          <FilterIcon size={40} />
        </div>
      </Card>

      {filters.length > 0 && !hasApiKey ? (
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
            <p>Add one question per column, or filter on the whole row.</p>
          </div>
          <Button onClick={addFilter} disabled={running}>
            <PlusIcon size={16} /> Add filter
          </Button>
        </div>

        {filters.length === 0 ? (
          <div className="subtle-panel">
            <strong>No row filters.</strong> Pre-screening will only validate URLs and deduplicate
            rows. You can still add page-level checks next.
          </div>
        ) : (
          <div className="rule-list">
            {filters.map((filter) => (
              <div className="rule-card" key={filter.id}>
                <div className="rule-header">
                  <div className="rule-title">
                    <FilterIcon size={18} />
                    <input
                      className="input input--title"
                      value={filter.label}
                      onChange={(event) => updateFilter(filter.id, { label: event.target.value })}
                      placeholder="Filter label"
                      disabled={running}
                      aria-label="Filter label"
                    />
                  </div>
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => removeFilter(filter.id)}
                    disabled={running}
                    aria-label={`Remove ${filter.label}`}
                  >
                    <TrashIcon size={17} />
                  </button>
                </div>

                <div className="form-grid form-grid--2">
                  <Field label="Column">
                    <select
                      className="select"
                      value={filter.columnIndex}
                      onChange={(event) =>
                        updateFilter(filter.id, { columnIndex: Number(event.target.value) })
                      }
                      disabled={running}
                    >
                      <option value={-1}>Whole row</option>
                      {dataset.columns.map((column, index) => (
                        <option key={`${column}_${index}`} value={index}>
                          {column}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field
                    label="Yes/no question"
                    hint="Ask one observable question. The selected row data is supplied as state."
                  >
                    <textarea
                      className="textarea textarea--small"
                      rows={2}
                      value={filter.question}
                      onChange={(event) => updateFilter(filter.id, { question: event.target.value })}
                      placeholder="Does this role appear to be fully remote?"
                      disabled={running}
                    />
                  </Field>
                </div>

                <ThresholdControl
                  yesThreshold={filter.yesThreshold}
                  noThreshold={filter.noThreshold}
                  onChange={(next) => updateFilter(filter.id, next)}
                />

                <Details summary="Optional criteria for the yes and no cases">
                  <div className="form-grid form-grid--2">
                    <Field label="Yes means">
                      <textarea
                        className="textarea textarea--small"
                        rows={2}
                        value={filter.trueCriteria}
                        onChange={(event) =>
                          updateFilter(filter.id, { trueCriteria: event.target.value })
                        }
                        placeholder="The location explicitly says remote, anywhere, or work from home."
                        disabled={running}
                      />
                    </Field>
                    <Field label="No means">
                      <textarea
                        className="textarea textarea--small"
                        rows={2}
                        value={filter.falseCriteria}
                        onChange={(event) =>
                          updateFilter(filter.id, { falseCriteria: event.target.value })
                        }
                        placeholder="The location names a specific office or requires on-site work."
                        disabled={running}
                      />
                    </Field>
                  </div>
                  <p className="subtle">
                    Fill both boxes or neither. Criteria sharpen a subtle boundary; they are optional.
                  </p>
                </Details>
              </div>
            ))}
          </div>
        )}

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
            {running ? (
              <>
                <strong>Pre-screening {prefilter.completed.toLocaleString()} of {prefilter.total.toLocaleString()} rows…</strong>
                <span className="subtle">
                  {needsKey
                    ? "One Jev request per row, with all row filters bundled."
                    : "Validating URLs and duplicate rows locally."}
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
                    ? `${dataset.rows.length.toLocaleString()} rows, ${filters.length} Jev filter${filters.length === 1 ? "" : "s"} each.`
                    : "No row filters configured."}
                </span>
              </>
            )}
          </div>
          <div className="button-row">
            {running ? (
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
                {needsKey ? (hasAnyResults ? "Run pre-screen again" : "Run pre-screen") : "Validate rows"}
              </Button>
            )}
          </div>
        </div>

        {(running || prefilter.total > 0) ? (
          <ProgressBar value={prefilter.completed} total={prefilter.total} />
        ) : null}

        {stale ? (
          <Callout tone="warning" title="Filters changed after pre-screening">
            Re-run pre-screening so the queue matches the current filters.
          </Callout>
        ) : null}
      </Card>

      {prefilter.status === "done" ? (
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
            <table className="data-table">
              <thead>
                <tr>
                  <th className="row-number">#</th>
                  <th>URL</th>
                  <th>Status</th>
                  {filters.map((filter) => (
                    <th key={filter.id}>{filter.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dataset.rows.slice(0, previewRows).map((row, rowIndex) => {
                  const rowState = rows[rowIndex];
                  const status = overallRowStatus(rowState);
                  return (
                    <tr key={rowIndex}>
                      <td className="row-number">{rowIndex + 1}</td>
                      <td className="url-cell">{row[urlColumnIndex] || "—"}</td>
                      <td>
                        <StatusBadge status={status} />
                      </td>
                      {filters.map((filter) => {
                        const result = rowState?.prefilter?.checks[filter.id];
                        return (
                          <td key={filter.id}>
                            {result ? (
                              <span className="check-cell">
                                <OutcomeBadge outcome={result.outcome} verdict={result.verdict} />
                                <span className="subtle">{formatProbability(result.probability)}</span>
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
