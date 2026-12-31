import { useEffect, useRef, useState } from "react";
import type { RowSelection, WorkspaceData } from "../../shared/types";
import {
  hasCustomRowSelection,
  normalizeRowSelection,
  parseRowSelection,
} from "../../shared/rowSelection";
import { startScreening } from "../engine/screeningController";
import { hasPrefilterConditions, queueFromPrefilter } from "../model/status";
import { hasPageResults } from "../model/validation";
import { useWorkspaceStore } from "../state/workspaceStore";
import { ChevronDownIcon, PlayIcon } from "./icons";
import { Button, Callout, Field, Modal } from "./ui";

export function ScreeningStartButton({ disabled = false }: { disabled?: boolean }) {
  const state = useWorkspaceStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [draftRows, setDraftRows] = useState("");
  const [draftIncludeExcluded, setDraftIncludeExcluded] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const hasPrefilter = hasPrefilterConditions(state as WorkspaceData);
  const hasCustomSelection = hasCustomRowSelection(state.rowSelection);
  const queue = queueFromPrefilter(state as WorkspaceData);
  const rowCount = state.dataset?.rows.length ?? 0;
  const label = state.run.status === "idle" ? "Start screening" : "Start new screening";
  const buttonLabel = hasCustomSelection
    ? `${label} (${queue.length.toLocaleString()} row${queue.length === 1 ? "" : "s"})`
    : label;

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const confirmFreshRun = (): boolean => {
    const data = useWorkspaceStore.getState();
    if (
      (hasPageResults(data as WorkspaceData) || data.run.status !== "idle") &&
      !window.confirm(
        "Start a fresh screening run? Existing page results for the rows in this run will be cleared. This does not affect pre-screen results.",
      )
    ) {
      return false;
    }
    return true;
  };

  const startWithCurrentSelection = () => {
    if (disabled) return;
    if (!confirmFreshRun()) return;
    setMenuOpen(false);
    void startScreening();
  };

  const startWithSelection = (selection: RowSelection) => {
    if (disabled) return;
    if (!confirmFreshRun()) return;
    useWorkspaceStore.getState().setRowSelection(normalizeRowSelection(selection));
    setDialogOpen(false);
    setMenuOpen(false);
    void startScreening();
  };

  const openRowsDialog = () => {
    setDraftRows(state.rowSelection?.rows ?? "");
    setDraftIncludeExcluded(Boolean(state.rowSelection?.includeExcluded && hasPrefilter));
    setMenuOpen(false);
    setDialogOpen(true);
  };

  const parsed = parseRowSelection(draftRows, rowCount);
  const candidateSelection: RowSelection = {
    rows: draftRows,
    includeExcluded: hasPrefilter && draftIncludeExcluded,
  };
  const candidateQueue = parsed.ok
    ? queueFromPrefilter(state as WorkspaceData, normalizeRowSelection(candidateSelection) ?? candidateSelection)
    : [];
  const selectedCount = parsed.ok ? parsed.indices.length : 0;
  const skippedByEligibility = parsed.ok ? Math.max(0, selectedCount - candidateQueue.length) : 0;
  const canStartSelected = parsed.ok && candidateQueue.length > 0;

  return (
    <>
      <div className="split-button" ref={menuRef}>
        <Button
          variant="primary"
          className="split-button-main"
          onClick={startWithCurrentSelection}
          disabled={disabled || queue.length === 0}
        >
          <PlayIcon size={16} /> {buttonLabel}
        </Button>
        <Button
          variant="primary"
          className="split-button-caret"
          aria-label="Screening row options"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
          disabled={disabled}
        >
          <ChevronDownIcon size={16} />
        </Button>
        {menuOpen ? (
          <div className="split-button-menu" role="menu">
            <button type="button" role="menuitem" onClick={openRowsDialog}>
              Choose rows to screen…
            </button>
            {hasCustomSelection ? (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  useWorkspaceStore.getState().setRowSelection(undefined);
                  setMenuOpen(false);
                }}
              >
                Use all eligible rows
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <Modal
        open={dialogOpen}
        title="Choose rows to screen"
        subtitle="Use 1-based dataset row numbers and ranges. Rows are visited in dataset order."
        onClose={() => setDialogOpen(false)}
      >
        <div className="step-stack">
          <Field
            label="Rows to screen"
            hint="Examples: 1-20, 35, 40-50. Leave blank to use all eligible rows."
            error={parsed.ok ? null : parsed.error}
          >
            <input
              className="input"
              type="text"
              value={draftRows}
              onChange={(event) => setDraftRows(event.target.value)}
              placeholder="e.g. 1-20, 35, 40-50"
              autoFocus
            />
          </Field>

          {hasPrefilter ? (
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={draftIncludeExcluded}
                onChange={(event) => setDraftIncludeExcluded(event.target.checked)}
              />
              <span>
                <strong>Include rows excluded by pre-screen</strong>
                <small>
                  Explicitly selected rows will be visited even if pre-screen filtered, failed,
                  or errored on them, provided they have a valid http(s) URL.
                </small>
              </span>
            </label>
          ) : (
            <p className="subtle">
              No pre-screen conditions are configured, so every selected row with a URL is
              eligible.
            </p>
          )}

          {parsed.ok ? (
            <div className="subtle-panel">
              <span>
                {draftRows.trim()
                  ? `${selectedCount.toLocaleString()} row${selectedCount === 1 ? "" : "s"} selected. `
                  : `All ${rowCount.toLocaleString()} row${rowCount === 1 ? "" : "s"} selected. `}
                {candidateQueue.length.toLocaleString()} row
                {candidateQueue.length === 1 ? "" : "s"} will be queued.
                {skippedByEligibility > 0
                  ? ` ${skippedByEligibility.toLocaleString()} selected row${
                      skippedByEligibility === 1 ? " is" : "s are"
                    } excluded by pre-screen or do not have a valid http(s) URL.`
                  : ""}
              </span>
            </div>
          ) : null}

          {parsed.ok && candidateQueue.length === 0 ? (
            <Callout tone="warning" title="No rows will be screened">
              {hasPrefilter
                ? "None of the selected rows are eligible. Choose different rows or include rows excluded by pre-screen."
                : "None of the selected rows have a valid http(s) URL."}
            </Callout>
          ) : null}

          <div className="button-row modal-actions">
            <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={!canStartSelected || disabled}
              onClick={() => startWithSelection(candidateSelection)}
            >
              <PlayIcon size={16} /> Start screening with{" "}
              {candidateQueue.length.toLocaleString()} row
              {candidateQueue.length === 1 ? "" : "s"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
