import type { WorkspaceData } from "../../shared/types";
import { startScreening } from "../engine/screeningController";
import { hasPrefilterConditions, queueFromPrefilter } from "../model/status";
import { hasPageResults, screeningIssues } from "../model/validation";
import { useWorkspaceStore } from "../state/workspaceStore";
import { ConditionCard } from "./ConditionCard";
import { ExpressionListEditor } from "./ExpressionListEditor";
import {
  ActivityIcon,
  ListChecksIcon,
  PlayIcon,
  PlusIcon,
  SparklesIcon,
  TargetIcon,
  TrashIcon,
} from "./icons";
import { Badge, Button, Callout, Card, Details, Field } from "./ui";

export function ChecksStep({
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
    targets,
    checks,
    contexts,
    pageExpressions,
    prefilter,
    run,
    addTarget,
    updateTarget,
    removeTarget,
    addCheck,
    updateCheck,
    removeCheck,
    moveCheck,
    duplicateCheck,
    addPageExpression,
    updatePageExpression,
    removePageExpression,
    movePageExpression,
    duplicatePageExpression,
    setActiveStep,
  } = state;

  if (!dataset) {
    return (
      <Card>
        <Callout tone="warning" title="Add data first">
          Page checks need rows and a URL column.
        </Callout>
        <div className="button-row">
          <Button onClick={() => setActiveStep("data")}>Back to data</Button>
        </div>
      </Card>
    );
  }

  const issues = screeningIssues(state as WorkspaceData, hasApiKey);
  const queueSize = queueFromPrefilter(state as WorkspaceData).length;
  const prefilterReady =
    !hasPrefilterConditions(state as WorkspaceData) || prefilter.status === "done";
  const pageResultsExist = hasPageResults(state as WorkspaceData);

  const handleStart = () => {
    if (issues.length > 0) return;
    if (
      (pageResultsExist || run.status !== "idle") &&
      !window.confirm(
        "Start a fresh screening run? Existing page results will be cleared. This does not affect pre-screen results.",
      )
    ) {
      return;
    }
    void startScreening();
  };

  return (
    <div className="step-stack">
      <Card className="hero-card hero-card--compact">
        <div className="hero-copy">
          <Badge tone="info">Step 3</Badge>
          <h2>Define what to extract and check</h2>
          <p>
            Add optional page targets, then ask yes/no questions about their text. Selector discovery
            can run manually, automatically, or automatic-first with a manual fallback. Checks sharing
            the same page text and context are bundled; different contexts run in parallel.
          </p>
        </div>
        <div className="hero-mark">
          <ListChecksIcon size={40} />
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
        Open Presets → Configure with an AI assistant to describe the targets, page checks,
        expressions, or a complete configuration you want. The prompt includes the current
        configuration and returns importable JSON.
      </Callout>

      {!hasApiKey ? (
        <Callout
          tone="warning"
          title="API key needed"
          action={<Button onClick={onOpenSettings}>Open settings</Button>}
        >
          Page checks run through Jev, so a TypeSafe API key is required.
        </Callout>
      ) : null}

      {!prefilterReady ? (
        <Callout
          tone="warning"
          title="Pre-screen the rows first"
          action={<Button onClick={() => setActiveStep("prefilter")}>Open pre-screen</Button>}
        >
          You can configure checks now, but the page run cannot start until pre-screening is
          complete.
        </Callout>
      ) : null}

      <Card>
        <div className="card-heading">
          <div>
            <h3>Page targets</h3>
            <p>
              Optional. If you add targets, Jev finds the most specific region for each one. With no
              targets, checks use all visible page text.
            </p>
          </div>
          <Button onClick={addTarget}>
            <PlusIcon size={16} /> Add target
          </Button>
        </div>

        {targets.length === 0 ? (
          <div className="subtle-panel">
            <TargetIcon size={18} /> <strong>No targets configured.</strong> Every check will judge
            the full visible text of the page.
          </div>
        ) : (
          <div className="rule-list">
            {targets.map((target) => (
              <div className="rule-card" key={target.id}>
                <div className="rule-header">
                  <div className="rule-title">
                    <TargetIcon size={18} />
                    <input
                      className="input input--title"
                      value={target.name}
                      onChange={(event) => updateTarget(target.id, { name: event.target.value })}
                      placeholder="Target name"
                      aria-label="Target name"
                    />
                  </div>
                  <button
                    className="icon-button"
                    type="button"
                    onClick={() => removeTarget(target.id)}
                    aria-label={`Remove ${target.name}`}
                  >
                    <TrashIcon size={17} />
                  </button>
                </div>
                <Field
                  label="What should Jev find?"
                  hint="Describe the region, not a selector. Example: “the main product overview, including description and specifications”."
                >
                  <textarea
                    className="textarea textarea--small"
                    rows={2}
                    value={target.description}
                    onChange={(event) =>
                      updateTarget(target.id, { description: event.target.value })
                    }
                    placeholder="The main product overview, including description and specifications."
                  />
                </Field>
              </div>
            ))}
          </div>
        )}

        <Details summary="How selector discovery and caching work">
          <p>
            The page extractor builds a bounded list of visible text regions with headings and
            snippets. Automatic modes ask Jev which region contains the target and whether any
            region fits. Manual modes bring the runner tab forward so you can click the target
            boxes. The result is cached by host, page-structure fingerprint, and target description.
            Pages with the same structure avoid selector discovery on later visits.
          </p>
          <p className="subtle">
            Cached selectors are validated on every visit. A selection that no longer yields text
            is discarded and resolved again.
          </p>
          <p>
            Configure the order in Settings. The default is automatic-first: Jev resolves confident
            targets, and the manual picker opens only for targets Jev is unsure about. In manual
            mode, hover highlights the most specific box; Tab and Shift+Tab cycle overlapping boxes,
            the prompt can be dragged out of the way, and Mark as error records the listing as an
            error without saving a selector.
          </p>
        </Details>
      </Card>

      <Card>
        <div className="card-heading">
          <div>
            <h3>Page checks</h3>
            <p>
              Each check is one yes/no question. Checks with the same page text and context are
              bundled in one request; different targets or contexts are judged in parallel.
            </p>
          </div>
          <Button onClick={addCheck}>
            <PlusIcon size={16} /> Add check
          </Button>
        </div>

        {checks.length === 0 ? (
          <div className="subtle-panel">
            <ActivityIcon size={18} /> <strong>No page checks yet.</strong> Add at least one check to
            start screening.
          </div>
        ) : (
          <div className="rule-list">
            {checks.map((check, index) => (
              <ConditionCard
                key={check.id}
                kind="check"
                item={check}
                index={index}
                total={checks.length}
                targets={targets}
                contexts={contexts}
                onChange={(patch) => updateCheck(check.id, patch)}
                onRemove={() => removeCheck(check.id)}
                onDuplicate={() => duplicateCheck(check.id)}
                onMove={(direction) => moveCheck(check.id, direction)}
                onOpenSettings={onOpenSettings}
              />
            ))}
          </div>
        )}

        <ExpressionListEditor
          title="Page expressions"
          description="Add named, optional page-level conditions. Every check with thresholds enabled must pass, and every expression must also pass."
          emptyText="Individual check thresholds decide the result. Add a named expression for extra logic."
          expressions={pageExpressions}
          refs={checks.map((check) => ({
            ref: check.ref,
            label: check.label || "Untitled check",
          }))}
          stageLabel="check"
          onAdd={addPageExpression}
          onChange={updatePageExpression}
          onRemove={removePageExpression}
          onMove={movePageExpression}
          onDuplicate={duplicatePageExpression}
        />
      </Card>

      {issues.length > 0 ? (
        <Callout tone="error" title="Resolve these before starting">
          <ul className="issue-list">
            {issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </Callout>
      ) : null}

      {run.status !== "idle" ? (
        <Callout
          tone="info"
          title="There is already a screening run"
          action={<Button onClick={() => setActiveStep("screen")}>Open screen</Button>}
        >
          Starting a new run clears page results. To keep them, continue from the screen instead.
        </Callout>
      ) : null}

      <div className="run-bar">
        <div className="run-bar-copy">
          <strong>
            {prefilterReady && queueSize > 0
              ? `${queueSize.toLocaleString()} rows are queued for page checks.`
              : "No rows are queued yet."}
          </strong>
          <span className="subtle">
            {prefilterReady
              ? "A page must pass every enabled check and every page expression. Run behavior is in Settings."
              : "Finish pre-screening to build the queue."}
          </span>
        </div>
        <div className="button-row">
          <Button variant="ghost" onClick={() => setActiveStep("prefilter")}>
            Back to pre-screen
          </Button>
          <Button variant="ghost" onClick={onOpenSettings}>
            Run settings
          </Button>
          <Button variant="primary" onClick={handleStart} disabled={issues.length > 0}>
            <PlayIcon size={16} /> {run.status === "idle" ? "Start screening" : "Start new screening"}
          </Button>
        </div>
      </div>
    </div>
  );
}
