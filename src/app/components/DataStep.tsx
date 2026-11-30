import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import { MAX_SOURCE_TEXT_BYTES } from "../../shared/constants";
import {
  DatasetParseError,
  datasetToTsv,
  parseDatasetText,
  parseTsv,
  type DatasetInputFormat,
} from "../../shared/dataset";
import { useWorkspaceStore } from "../state/workspaceStore";
import { DatabaseIcon, GlobeIcon, PlayIcon, TrashIcon, UploadIcon } from "./icons";
import {
  ColumnResizeHandle,
  RowResizeHandle,
  useResizableTable,
} from "./tableResize";
import { Badge, Button, Callout, Card, Field } from "./ui";

export function DataStep() {
  const sourceText = useWorkspaceStore((state) => state.sourceText);
  const dataset = useWorkspaceStore((state) => state.dataset);
  const urlColumnIndex = useWorkspaceStore((state) => state.urlColumnIndex);
  const dedupeUrls = useWorkspaceStore((state) => state.dedupeUrls);
  const rows = useWorkspaceStore((state) => state.rows);
  const run = useWorkspaceStore((state) => state.run);
  const applyDataset = useWorkspaceStore((state) => state.applyDataset);
  const clearWorkspace = useWorkspaceStore((state) => state.clearWorkspace);
  const setUrlColumnIndex = useWorkspaceStore((state) => state.setUrlColumnIndex);
  const setDedupeUrls = useWorkspaceStore((state) => state.setDedupeUrls);
  const setActiveStep = useWorkspaceStore((state) => state.setActiveStep);

  const [draft, setDraft] = useState(sourceText);
  const [editing, setEditing] = useState(!dataset);
  const [error, setError] = useState<string | null>(null);
  const [format, setFormat] = useState<DatasetInputFormat>("auto");
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const resizable = useResizableTable(
    dataset ? dataset.columns.length + 1 : 0,
    sourceText,
  );

  useEffect(() => {
    setDraft(sourceText);
    if (!dataset) setEditing(true);
  }, [sourceText, dataset]);

  const size = useMemo(() => new Blob([draft]).size, [draft]);
  const hasResults = rows.some((row) => row.page || row.prefilter);
  const dedupedRowCount = useMemo(() => {
    if (!dedupeUrls || urlColumnIndex === null || !dataset || !sourceText.trim()) return 0;
    try {
      return Math.max(0, parseTsv(sourceText).rows.length - dataset.rows.length);
    } catch {
      return 0;
    }
  }, [dataset, dedupeUrls, sourceText, urlColumnIndex]);

  const importText = (
    text: string,
    inputFormat: DatasetInputFormat,
    sourceLabel = "data",
  ): boolean => {
    setError(null);
    if (!text.trim()) {
      setError("Paste or choose some data first.");
      return false;
    }
    if (new Blob([text]).size > MAX_SOURCE_TEXT_BYTES) {
      setError("That data is over 5 MB. Split it into smaller runs.");
      return false;
    }
    try {
      const parsed = parseDatasetText(text, inputFormat, sourceLabel);
      applyDataset(datasetToTsv(parsed), parsed);
      setFileName(null);
      setEditing(false);
      return true;
    } catch (parseError) {
      setError(
        parseError instanceof DatasetParseError
          ? parseError.message
          : "Could not parse the data.",
      );
      return false;
    }
  };

  const handleParse = () => {
    importText(draft, format, format === "json" ? "pasted JSON" : "pasted data");
  };

  const importFile = async (file: File) => {
    setError(null);
    if (file.size > MAX_SOURCE_TEXT_BYTES) {
      setError("That file is over 5 MB. Split it into smaller runs.");
      return;
    }
    const nextFormat = formatForFile(file.name);
    try {
      const text = await file.text();
      setDraft(text);
      setFormat(nextFormat);
      setFileName(file.name);
      importText(text, nextFormat, `file “${file.name}”`);
    } catch (readError) {
      setError(
        readError instanceof Error ? readError.message : "Could not read that file.",
      );
    }
  };

  const handleFileInput = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void importFile(file);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void importFile(file);
  };

  const startReplacing = () => {
    if (
      (dataset || hasResults) &&
      !window.confirm(
        "Replace the current data? Results will be cleared. Row filters keep their column names where possible, and any missing columns must be selected again.",
      )
    ) {
      return;
    }
    setDraft(sourceText);
    setFormat("tsv");
    setFileName(null);
    setEditing(true);
    setError(null);
  };

  const handleClear = () => {
    if (
      !window.confirm(
        "Clear the current state? This removes the dataset, filters, targets, checks, contexts, and all results. Saved presets and your API key are kept.",
      )
    ) {
      return;
    }
    clearWorkspace();
    setDraft("");
    setFormat("auto");
    setFileName(null);
    setEditing(true);
    setError(null);
  };

  if (!dataset || editing) {
    return (
      <div className="step-stack">
        <Card className="hero-card">
          <div className="hero-copy">
            <Badge tone="info">Step 1</Badge>
            <h2>Import or paste the data to screen</h2>
            <p>
              Choose a local CSV, TSV, tab-separated text, or JSON file, or paste the data below. The
              first row must be the header. The extension adds its screening results as extra
              columns.
            </p>
          </div>
          <div className="hero-mark">
            <DatabaseIcon size={44} />
          </div>
        </Card>

        <Card>
          <div className="card-heading">
            <div>
              <h3>Choose a file or paste data</h3>
              <p>
                CSV, TSV, semicolon-delimited text, and JSON are supported. Data stays in this
                browser until it is sent to TypeSafe for a Jev question.
              </p>
            </div>
          </div>

          <div
            className={`file-drop ${dragging ? "file-drop--active" : ""}`.trim()}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <UploadIcon size={22} />
            <div className="file-drop-copy">
              <strong>Drop a CSV, TSV, or JSON file here</strong>
              <span className="subtle">
                The file is parsed immediately. Only the table content is imported.
              </span>
            </div>
            <Button variant="secondary" onClick={() => fileInput.current?.click()}>
              <UploadIcon size={16} /> Select dataset file
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,.tsv,.tab,.txt,.json,text/csv,text/tab-separated-values,text/plain,application/json"
              hidden
              onChange={handleFileInput}
            />
          </div>

          <div className="data-format-row">
            <Field
              label="Input format"
              hint="Auto-detect recognizes tabs, commas, semicolons, and JSON."
            >
              <select
                className="select"
                value={format}
                onChange={(event) =>
                  setFormat(event.target.value as DatasetInputFormat)
                }
              >
                <option value="auto">Auto-detect</option>
                <option value="csv">CSV</option>
                <option value="tsv">TSV / tab-separated</option>
                <option value="json">JSON</option>
              </select>
            </Field>
            <span className="subtle data-format-note">
              {fileName
                ? `Selected file: ${fileName}`
                : "Importing a file replaces whatever is pasted below."}
            </span>
          </div>

          <Field
            label="Paste data"
            hint="CSV, TSV, or JSON. Quoted cells may contain separators or newlines."
            error={error}
          >
            <textarea
              className="textarea textarea--data"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck={false}
              placeholder={
                "Name,Category,Price,URL\nAurora Desk Lamp,Lighting,89,https://example.com/products/1"
              }
            />
          </Field>

          <div className="row-between data-actions">
            <span className="subtle">
              {draft.length === 0
                ? "No data pasted or selected yet."
                : `${(size / 1024).toFixed(1)} KB ready to parse`}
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
              <TrashIcon size={16} /> Clear current state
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
              <small>
                Remove later rows with the same normalized URL from the table and queue.
              </small>
            </span>
          </label>
        </div>

        {dedupedRowCount > 0 ? (
          <p className="field-hint">
            {dedupedRowCount.toLocaleString()} duplicate row
            {dedupedRowCount === 1 ? "" : "s"} removed from the table and queue. The original
            source stays available, so turning deduplication off restores them.
          </p>
        ) : null}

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
          <table
            ref={resizable.tableRef}
            style={resizable.tableStyle}
            className="data-table data-table--preview data-table--resizable"
          >
            {resizable.colgroup}
            <thead>
              <tr>
                <th className="row-number">
                  #
                  <ColumnResizeHandle index={0} onStart={resizable.startColumnResize} />
                </th>
                {dataset.columns.map((column, index) => (
                  <th key={`${column}_${index}`} className={index === urlColumnIndex ? "url-column" : ""}>
                    {column}
                    {index === urlColumnIndex ? <span className="th-mark">URL</span> : null}
                    <ColumnResizeHandle
                      index={index + 1}
                      onStart={resizable.startColumnResize}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {preview.map((row, rowIndex) => (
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
                  {dataset.columns.map((_, columnIndex) => (
                    <td key={columnIndex} className={columnIndex === urlColumnIndex ? "url-cell" : ""}>
                      <span className="cell-clamp">{row[columnIndex] || "—"}</span>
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
            <TrashIcon size={16} /> Clear current state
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

function formatForFile(name: string): DatasetInputFormat {
  const extension = name.split(".").pop()?.toLocaleLowerCase();
  return extension === "json" ? "json" : "auto";
}
