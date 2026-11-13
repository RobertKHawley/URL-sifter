import { useMemo, useState } from "react";
import { MAX_SOURCE_TEXT_BYTES } from "../../shared/constants";
import { parseTsv, TsvError } from "../../shared/tsv";
import { useWorkspaceStore } from "../state/workspaceStore";
import { DatabaseIcon, GlobeIcon, PlayIcon, TrashIcon } from "./icons";
import { Badge, Button, Callout, Card, Field } from "./ui";

export function DataStep() {
  const sourceText = useWorkspaceStore((state) => state.sourceText);
  const dataset = useWorkspaceStore((state) => state.dataset);
  const urlColumnIndex = useWorkspaceStore((state) => state.urlColumnIndex);
  const dedupeUrls = useWorkspaceStore((state) => state.dedupeUrls);
  const rows = useWorkspaceStore((state) => state.rows);
  const run = useWorkspaceStore((state) => state.run);
  const applyDataset = useWorkspaceStore((state) => state.applyDataset);
  const clearDataset = useWorkspaceStore((state) => state.clearDataset);
  const setUrlColumnIndex = useWorkspaceStore((state) => state.setUrlColumnIndex);
  const setDedupeUrls = useWorkspaceStore((state) => state.setDedupeUrls);
  const setActiveStep = useWorkspaceStore((state) => state.setActiveStep);

  const [draft, setDraft] = useState(sourceText);
  const [editing, setEditing] = useState(!dataset);
  const [error, setError] = useState<string | null>(null);

  const size = useMemo(() => new Blob([draft]).size, [draft]);
  const hasResults = rows.some((row) => row.page || row.prefilter);

  const handleParse = () => {
    setError(null);
    if (size > MAX_SOURCE_TEXT_BYTES) {
      setError("That TSV is over 5 MB. Split it into smaller runs.");
      return;
    }
    try {
      const parsed = parseTsv(draft);
      applyDataset(draft, parsed);
      setEditing(false);
    } catch (parseError) {
      setError(parseError instanceof TsvError ? parseError.message : "Could not parse the TSV.");
    }
  };

  const startReplacing = () => {
    if (
      (dataset || hasResults) &&
      !window.confirm("Replace the current data? Row filters, pre-screen results, and page results will be cleared.")
    ) {
      return;
    }
    setDraft(sourceText);
    setEditing(true);
    setError(null);
  };

  const handleClear = () => {
    if (!window.confirm("Clear the dataset and all results? Page targets and checks are kept.")) return;
    clearDataset();
    setDraft("");
    setEditing(true);
    setError(null);
  };

  if (!dataset || editing) {
    return (
      <div className="step-stack">
        <Card className="hero-card">
          <div className="hero-copy">
            <Badge tone="info">Step 1</Badge>
            <h2>Paste the data to screen</h2>
            <p>
              Copy rows from a spreadsheet, database export, or any tab-separated source. The first
              row must be the header. The extension adds its screening results as extra columns.
            </p>
          </div>
          <div className="hero-mark">
            <DatabaseIcon size={44} />
          </div>
        </Card>

        <Card>
          <Field
            label="TSV data"
            hint="Tabs separate columns. Quoted cells may contain tabs or newlines. Data stays in this browser until it is sent to TypeSafe for a Jev question."
            error={error}
          >
            <textarea
              className="textarea textarea--data"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck={false}
              placeholder={"Name\tCategory\tPrice\tURL\nAurora Desk Lamp\tLighting\t89\thttps://example.com/products/1"}
            />
          </Field>

          <div className="row-between data-actions">
            <span className="subtle">
              {draft.length === 0 ? "No data pasted yet." : `${(size / 1024).toFixed(1)} KB pasted`}
            </span>
            <div className="button-row">
              {dataset ? (
                <Button variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              ) : null}
              <Button variant="primary" onClick={handleParse} disabled={draft.trim().length === 0}>
                Parse data
              </Button>
            </div>
          </div>
        </Card>

        {dataset ? (
          <div className="button-row">
            <Button variant="ghost" onClick={handleClear}>
              <TrashIcon size={16} /> Clear workspace
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  const preview = dataset.rows.slice(0, 8);

  return (
    <div className="step-stack">
      <div className="stat-grid">
        <div className="stat-card">
          <span className="stat-label">Rows</span>
          <strong>{dataset.rows.length.toLocaleString()}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Columns</span>
          <strong>{dataset.columns.length}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">URL column</span>
          <strong>{urlColumnIndex === null ? "Not chosen" : dataset.columns[urlColumnIndex]}</strong>
        </div>
        <div className="stat-card">
          <span className="stat-label">Data size</span>
          <strong>{(new Blob([sourceText]).size / 1024).toFixed(1)} KB</strong>
        </div>
      </div>

      <Card>
        <div className="card-heading">
          <div>
            <h3>Choose the URL column</h3>
            <p>Each queued row uses this URL. Only http and https links can be visited.</p>
          </div>
          <GlobeIcon size={24} />
        </div>
        <div className="form-grid form-grid--2">
          <Field label="URL column">
            <select
              className="select"
              value={urlColumnIndex ?? ""}
              onChange={(event) => {
                const value = event.target.value;
                setUrlColumnIndex(value === "" ? null : Number(value));
              }}
            >
              <option value="">Select a column…</option>
              {dataset.columns.map((column, index) => (
                <option key={`${column}_${index}`} value={index}>
                  {column}
                </option>
              ))}
            </select>
          </Field>
          <label className="check-field">
            <input
              type="checkbox"
              checked={dedupeUrls}
              onChange={(event) => setDedupeUrls(event.target.checked)}
            />
            <span>
              <strong>Deduplicate URLs</strong>
              <small>Keep the first row for each normalized URL.</small>
            </span>
          </label>
        </div>

        {urlColumnIndex !== null ? (
          <div className="sample-urls">
            <span className="subtle">First URL:</span>
            <code>{dataset.rows[0]?.[urlColumnIndex] || "—"}</code>
          </div>
        ) : (
          <Callout tone="warning" title="Choose a URL column">
            The extension needs one http(s) URL per row before it can pre-screen or visit pages.
          </Callout>
        )}
      </Card>

      <Card>
        <div className="card-heading">
          <div>
            <h3>Preview</h3>
            <p>Showing the first {preview.length} rows. All original columns are preserved on export.</p>
          </div>
          <Badge>{dataset.rows.length.toLocaleString()} rows</Badge>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th className="row-number">#</th>
                {dataset.columns.map((column, index) => (
                  <th key={`${column}_${index}`} className={index === urlColumnIndex ? "url-column" : ""}>
                    {column}
                    {index === urlColumnIndex ? <span className="th-mark">URL</span> : null}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {preview.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  <td className="row-number">{rowIndex + 1}</td>
                  {dataset.columns.map((_, columnIndex) => (
                    <td key={columnIndex} className={columnIndex === urlColumnIndex ? "url-cell" : ""}>
                      {row[columnIndex] || "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="row-between">
        <div className="button-row">
          <Button variant="ghost" onClick={startReplacing}>
            Replace data
          </Button>
          <Button variant="ghost" onClick={handleClear}>
            <TrashIcon size={16} /> Clear workspace
          </Button>
        </div>
        <Button
          variant="primary"
          onClick={() => setActiveStep("prefilter")}
          disabled={urlColumnIndex === null}
        >
          Continue to pre-screen <PlayIcon size={16} />
        </Button>
      </div>

      {run.status !== "idle" ? (
        <Callout tone="info" title="A screening run exists">
          Replacing the data resets run results. You can return to the screen at any time.
        </Callout>
      ) : null}
    </div>
  );
}
