import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { parseTsv } from "../shared/dataset";
import { useActivityLogStore } from "./state/activityLogStore";
import { useWorkspaceStore } from "./state/workspaceStore";
import { hasStoredApiKey } from "./storage/apiKey";
import { loadPersistedWorkspace, savePersistedWorkspace } from "./storage/workspace";
import { ActivityLog } from "./components/ActivityLog";
import { ChecksStep } from "./components/ChecksStep";
import { DataStep } from "./components/DataStep";
import { PrefilterStep } from "./components/PrefilterStep";
import { PresetsDialog } from "./components/PresetsDialog";
import { ResultsStep } from "./components/ResultsStep";
import { ScreenStep } from "./components/ScreenStep";
import { SettingsDialog } from "./components/SettingsDialog";
import {
  ActivityIcon,
  ChartIcon,
  DatabaseIcon,
  FilterIcon,
  KeyIcon,
  ListChecksIcon,
  PlayIcon,
  SettingsIcon,
  ShieldIcon,
  SpinnerIcon,
  TrashIcon,
} from "./components/icons";
import { Badge, Button, Callout, Modal } from "./components/ui";
import type { StepId } from "../shared/types";
import { prefilterIsStale } from "./model/signatures";
import { hasPrefilterConditions } from "./model/status";

const STEP_META: Record<StepId, { label: string; short: string; icon: ReactNode }> = {
  data: { label: "Data", short: "Paste TSV and choose URLs", icon: <DatabaseIcon size={18} /> },
  prefilter: { label: "Pre-screen", short: "Filter rows with Jev", icon: <FilterIcon size={18} /> },
  checks: { label: "Page checks", short: "Targets, checks, and expressions", icon: <ListChecksIcon size={18} /> },
  screen: { label: "Screen", short: "Visit links and apply your rules", icon: <PlayIcon size={18} /> },
  results: { label: "Results", short: "Export the augmented data", icon: <ChartIcon size={18} /> },
};

const STEP_ORDER: StepId[] = ["data", "prefilter", "checks", "screen", "results"];

export default function App() {
  const hydrated = useWorkspaceStore((state) => state.hydrated);
  const activeStep = useWorkspaceStore((state) => state.activeStep);
  const dataset = useWorkspaceStore((state) => state.dataset);
  const sourceText = useWorkspaceStore((state) => state.sourceText);
  const rows = useWorkspaceStore((state) => state.rows);
  const filters = useWorkspaceStore((state) => state.filters);
  const prefilterExpressions = useWorkspaceStore((state) => state.prefilterExpressions);
  const checks = useWorkspaceStore((state) => state.checks);
  const prefilter = useWorkspaceStore((state) => state.prefilter);
  const run = useWorkspaceStore((state) => state.run);
  const hydrate = useWorkspaceStore((state) => state.hydrate);
  const clearWorkspace = useWorkspaceStore((state) => state.clearWorkspace);
  const setActiveStep = useWorkspaceStore((state) => state.setActiveStep);
  const [hasApiKey, setHasApiKey] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    void (async () => {
      let record = null;
      let storedKey = false;
      try {
        record = await loadPersistedWorkspace();
      } catch (error) {
        setLoadError(
          error instanceof Error
            ? `Could not restore the saved workspace: ${error.message}`
            : "Could not restore the saved workspace.",
        );
      }
      try {
        storedKey = await hasStoredApiKey();
      } catch {
        storedKey = false;
      }

      let restoredDataset = null;
      if (record?.sourceText) {
        try {
          restoredDataset = parseTsv(record.sourceText);
        } catch (error) {
          setLoadError(
            error instanceof Error
              ? `The saved TSV could not be parsed: ${error.message}`
              : "The saved TSV could not be parsed.",
          );
        }
      }

      hydrate(record, restoredDataset);
      setHasApiKey(storedKey);
    })();
  }, [hydrate]);

  useEffect(() => {
    if (!hydrated) return;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const flush = () => {
      if (timer) clearTimeout(timer);
      void savePersistedWorkspace(useWorkspaceStore.getState()).catch((error) => {
        setStorageError(error instanceof Error ? error.message : "Could not save the workspace.");
      });
    };

    const unsubscribe = useWorkspaceStore.subscribe((state, previous) => {
      if (!state.hydrated || state === previous) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, 400);
    });

    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const onPageHide = () => flush();
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [hydrated]);

  const logCount = useActivityLogStore((state) => state.entries.length);
  const counts = useMemo(() => {
    const passed = rows.filter((row) => row.prefilter?.status === "passed").length;
    const matched = rows.filter((row) => row.page?.status === "matched").length;
    return { passed, matched };
  }, [rows]);

  if (!hydrated) {
    return (
      <div className="boot-screen">
        <div className="boot-mark">
          <SpinnerIcon size={28} />
        </div>
        <h1>Opening URL Sifter</h1>
        <p>Restoring the local workspace…</p>
      </div>
    );
  }

  const stepMeta = STEP_META[activeStep];
  const stepIndex = STEP_ORDER.indexOf(activeStep);
  const prefilterNeeded = hasPrefilterConditions({ filters, prefilterExpressions });

  const navStatus: Record<StepId, string> = {
    data: dataset ? `${dataset.rows.length.toLocaleString()} rows` : "No data",
    prefilter: !prefilterNeeded
      ? "Not needed"
      : prefilter.status === "running"
        ? `${prefilter.completed}/${prefilter.total}`
        : prefilter.status === "done"
          ? `${counts.passed} ready`
          : `${filters.length} filter${filters.length === 1 ? "" : "s"}`,
    checks: checks.length > 0 ? `${checks.length} check${checks.length === 1 ? "" : "s"}` : "Not configured",
    screen:
      run.status === "running"
        ? `${Math.min(run.index, run.queue.length)}/${run.queue.length}`
        : run.status === "paused_match"
          ? "Match found"
          : run.status === "finished"
            ? "Finished"
            : run.status === "paused_error"
              ? "Needs attention"
              : run.status === "paused_blocked"
                ? "Site interrupted"
                : run.status === "idle"
                  ? "Not started"
                  : run.status.replaceAll("_", " "),
    results: counts.matched > 0 ? `${counts.matched} match${counts.matched === 1 ? "" : "es"}` : "Nothing yet",
  };

  const stepComplete: Record<StepId, boolean> = {
    data: Boolean(dataset),
    prefilter: !prefilterNeeded || (prefilter.status === "done" && !prefilterIsStale(useWorkspaceStore.getState())),
    checks: checks.length > 0,
    screen: run.status === "finished" || run.status === "paused_match",
    results: counts.matched > 0 || rows.some((row) => row.page),
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <ShieldIcon size={24} />
          </div>
          <div>
            <strong>URL Sifter</strong>
            <span>TypeSafe Jev + your rules</span>
          </div>
        </div>

        <nav className="step-nav" aria-label="Workflow">
          {STEP_ORDER.map((step, index) => {
            const meta = STEP_META[step];
            return (
              <button
                key={step}
                type="button"
                className={`step-link ${activeStep === step ? "active" : ""}`}
                onClick={() => setActiveStep(step)}
                aria-current={activeStep === step ? "step" : undefined}
              >
                <span className={`step-index ${stepComplete[step] ? "complete" : ""}`}>
                  {stepComplete[step] ? "✓" : index + 1}
                </span>
                <span className="step-link-copy">
                  <span className="step-link-label">
                    {meta.icon} {meta.label}
                  </span>
                  <span className="step-link-status">{navStatus[step]}</span>
                </span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className={`connection ${hasApiKey ? "connected" : "disconnected"}`}>
            <KeyIcon size={16} />
            <div>
              <strong>{hasApiKey ? "API key saved" : "No API key"}</strong>
              <span>{hasApiKey ? "Encrypted locally" : "Open settings to add one"}</span>
            </div>
          </div>
          <button type="button" className="sidebar-action" onClick={() => setPresetsOpen(true)}>
            <DatabaseIcon size={17} /> Presets
          </button>
          <button type="button" className="sidebar-action" onClick={() => setSettingsOpen(true)}>
            <SettingsIcon size={17} /> Settings
          </button>
          <button type="button" className="sidebar-action" onClick={() => setLogOpen(true)}>
            <ActivityIcon size={17} /> Activity log
            {logCount > 0 ? <span className="count-pill">{logCount}</span> : null}
          </button>
          <p className="sidebar-note">Runs in your browser. Data leaves only for Jev requests.</p>
        </div>
      </aside>

      <main className="main">
        <header className="page-header">
          <div className="page-kicker">
            Step {stepIndex + 1} of {STEP_ORDER.length}
            <span className="kicker-dot" />
            {stepMeta.short}
          </div>
          <div className="page-header-row">
            <div>
              <h1>{stepMeta.label}</h1>
              <p className="page-subtitle">{stepMeta.short}</p>
            </div>
            <div className="page-actions">
              {!hasApiKey ? (
                <Button variant="secondary" onClick={() => setSettingsOpen(true)}>
                  <KeyIcon size={16} /> Add API key
                </Button>
              ) : null}
              <Button
                variant="ghost"
                onClick={() => {
                  if (
                    !window.confirm(
                      "Clear the current state? This removes the dataset, filters, targets, checks, contexts, and all results. Saved presets and your API key are kept.",
                    )
                  ) {
                    return;
                  }
                  clearWorkspace();
                  setActiveStep("data");
                }}
                disabled={run.status === "running"}
                title="Clear the dataset, configuration, and all results"
              >
                <TrashIcon size={16} /> Clear state
              </Button>
              <Button variant="ghost" onClick={() => setLogOpen(true)}>
                <ActivityIcon size={16} /> Activity
              </Button>
              <Button variant="ghost" onClick={() => setPresetsOpen(true)}>
                <DatabaseIcon size={16} /> Presets
              </Button>
              <Button variant="ghost" onClick={() => setSettingsOpen(true)}>
                <SettingsIcon size={16} /> Settings
              </Button>
            </div>
          </div>
        </header>

        {loadError ? (
          <Callout tone="error" title="Workspace restore problem">
            {loadError}
          </Callout>
        ) : null}
        {storageError ? (
          <Callout tone="warning" title="Could not save the workspace">
            {storageError}
          </Callout>
        ) : null}
        {!hasApiKey && dataset ? (
          <Callout
            tone="warning"
            title="Add a TypeSafe API key to run Jev"
            action={<Button onClick={() => setSettingsOpen(true)}>Open settings</Button>}
          >
            The dataset and selector cache stay local; row cells and extracted page text are sent to
            TypeSafe for judgments.
          </Callout>
        ) : null}

        <div className="step-body">
          {activeStep === "data" ? <DataStep /> : null}
          {activeStep === "prefilter" ? (
            <PrefilterStep
              hasApiKey={hasApiKey}
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenPresets={() => setPresetsOpen(true)}
            />
          ) : null}
          {activeStep === "checks" ? (
            <ChecksStep
              hasApiKey={hasApiKey}
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenPresets={() => setPresetsOpen(true)}
            />
          ) : null}
          {activeStep === "screen" ? (
            <ScreenStep
              hasApiKey={hasApiKey}
              onOpenSettings={() => setSettingsOpen(true)}
              onOpenLog={() => setLogOpen(true)}
            />
          ) : null}
          {activeStep === "results" ? <ResultsStep /> : null}
        </div>

        <footer className="app-footer">
          <span>
            {dataset ? `${dataset.rows.length.toLocaleString()} rows loaded` : "No dataset"} ·{" "}
            {sourceText.length > 0 ? "workspace saved locally" : "nothing saved"}
          </span>
          <span className="footer-badge">
            <Badge tone={hasApiKey ? "good" : "warn"}>{hasApiKey ? "Jev ready" : "Jev not configured"}</Badge>
          </span>
        </footer>
      </main>

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        hasApiKey={hasApiKey}
        onApiKeyChange={setHasApiKey}
      />

      <PresetsDialog
        open={presetsOpen}
        onClose={() => setPresetsOpen(false)}
        hasResults={rows.some((row) => row.prefilter || row.page)}
      />

      <Modal
        open={logOpen}
        onClose={() => setLogOpen(false)}
        title="Activity log"
        subtitle="Request payloads and responses are kept in memory for this tab."
        wide
      >
        <ActivityLog showClear />
      </Modal>
    </div>
  );
}
