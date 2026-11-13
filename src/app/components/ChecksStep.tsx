import type { WorkspaceData } from "../../shared/types";
import { startScreening } from "../engine/screeningController";
import { queueFromPrefilter } from "../model/status";
import { hasPageResults, screeningIssues } from "../model/validation";
import { useWorkspaceStore } from "../state/workspaceStore";
import { LogicRuleEditor } from "./LogicRuleEditor";
import {
  ActivityIcon,
  ListChecksIcon,
  PlayIcon,
  PlusIcon,
  RefreshIcon,
  TargetIcon,
  TrashIcon,
} from "./icons";
import {
  Badge,
  Button,
  Callout,
  Card,
  Details,
  Field,
  ThresholdControl,
} from "./ui";

export function ChecksStep({
  hasApiKey,
  onOpenSettings,
}: {
  hasApiKey: boolean;
  onOpenSettings: () => void;
}) {
  const state = useWorkspaceStore();
  const {
    dataset,
    targets,
    checks,
    pageRule,
    reuseCachedLinks,
    settings,
    prefilter,
    run,
    addTarget,
    updateTarget,
    removeTarget,
    addCheck,
    updateCheck,
    removeCheck,
    updatePageRule,
    setReuseCachedLinks,
    updateSettings,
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
  const prefilterReady = prefilter.status === "done";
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
            Jev can find a target region on pages it has never seen. The extension gives it a short
            list of DOM regions and caches the CSS selector it picks. Checks then run against the
            extracted text.
          </p>
        </div>
        <div className="hero-mark">
          <ListChecksIcon size={40} />
        </div>
      </Card>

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
                  hint="Describe the region, not a CSS selector. Example: “the main product overview, including description and specifications”."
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
            snippets. Jev answers which region contains the target and whether any region fits.
            The extension extracts the chosen CSS selector and caches it by host, page-structure
            fingerprint, and target description. Pages with the same structure avoid the selector
            call on later visits.
          </p>
          <p className="subtle">
            Cached selectors are validated on every visit. A selector that no longer yields text is
            discarded and resolved again.
          </p>
        </Details>
      </Card>

      <Card>
        <div className="card-heading">
          <div>
            <h3>Page checks</h3>
            <p>
              Each check is one yes/no question. Questions for the same target are bundled in one
              request, and different targets are judged in parallel.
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
            {checks.map((check) => (
              <div className="rule-card" key={check.id}>
                <div className="rule-header">
                  <div className="rule-title">
                    <ActivityIcon size={18} />
                    <input
                      className="input input--title"
                      value={check.label}
                      onChange={(event) => updateCheck(check.id, { label: event.target.value })}
                      placeholder="Check label"
                      aria-label="Check label"
                    />
                    <code>{check.ref}</code>
                  </div>
                  <div className="rule-actions">
                    <Button
                      size="sm"
                      variant={check.inverted ? "primary" : "ghost"}
                      onClick={() => updateCheck(check.id, { inverted: !check.inverted })}
                      aria-pressed={Boolean(check.inverted)}
                      title="Invert this check's yes/no result"
                    >
                      <RefreshIcon size={14} /> Flip yes/no
                    </Button>
                    <button
                      className="icon-button"
                      type="button"
                      onClick={() => removeCheck(check.id)}
                      aria-label={`Remove ${check.label}`}
                    >
                      <TrashIcon size={17} />
                    </button>
                  </div>
                </div>

                <div className="form-grid form-grid--2">
                  <Field label="Judge">
                    <select
                      className="select"
                      value={check.targetId}
                      onChange={(event) => updateCheck(check.id, { targetId: event.target.value })}
                    >
                      <option value="page">Full page text</option>
                      {targets.map((target) => (
                        <option key={target.id} value={target.id}>
                          {target.name || "Untitled target"}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field
                    label="Yes/no question"
                    hint="Ask one observable question about the extracted text."
                  >
                    <textarea
                      className="textarea textarea--small"
                      rows={2}
                      value={check.question}
                      onChange={(event) => updateCheck(check.id, { question: event.target.value })}
                      placeholder="Is this item currently in stock?"
                    />
                  </Field>
                </div>

                <ThresholdControl
                  yesThreshold={check.yesThreshold}
                  noThreshold={check.noThreshold}
                  inverted={check.inverted}
                  thresholdsEnabled={check.thresholdsEnabled !== false}
                  onChange={(next) => updateCheck(check.id, next)}
                  onThresholdsEnabledChange={(enabled) =>
                    updateCheck(check.id, { thresholdsEnabled: enabled })
                  }
                />

                <Details summary="Optional criteria for the yes and no cases">
                  <div className="form-grid form-grid--2">
                    <Field label="Yes means">
                      <textarea
                        className="textarea textarea--small"
                        rows={2}
                        value={check.trueCriteria}
                        onChange={(event) =>
                          updateCheck(check.id, { trueCriteria: event.target.value })
                        }
                        placeholder="The page explicitly says the item is available."
                      />
                    </Field>
                    <Field label="No means">
                      <textarea
                        className="textarea textarea--small"
                        rows={2}
                        value={check.falseCriteria}
                        onChange={(event) =>
                          updateCheck(check.id, { falseCriteria: event.target.value })
                        }
                        placeholder="The page says the item is unavailable or discontinued."
                      />
                    </Field>
                  </div>
                  <p className="subtle">
                    Fill both boxes or neither. Criteria help when the boundary is subtle.
                  </p>
                </Details>
              </div>
            ))}
          </div>
        )}

        <LogicRuleEditor
          title="Page pass rule"
          description="Add an optional page-level condition. Every check with thresholds enabled must pass, and this rule must also pass. Leave it blank to use the individual checks alone."
          rule={pageRule}
          refs={checks.map((check) => ({
            ref: check.ref,
            label: check.label || "Untitled check",
          }))}
          onChange={updatePageRule}
          gateWithChecks="check"
        />
      </Card>

      <Card>
        <div className="card-heading">
          <div>
            <h3>Run behavior</h3>
            <p>These settings apply to the page-visiting phase.</p>
          </div>
        </div>
        <div className="form-grid form-grid--4">
          <Field label="Delay between pages" hint="Milliseconds. Keep this polite.">
            <input
              className="input"
              type="number"
              min={0}
              max={60000}
              step={250}
              value={settings.delayMs}
              onChange={(event) => updateSettings({ delayMs: Number(event.target.value) })}
            />
          </Field>
          <Field label="Settle time after load" hint="Extra time for lazy content, in ms.">
            <input
              className="input"
              type="number"
              min={0}
              max={30000}
              step={250}
              value={settings.settleMs}
              onChange={(event) => updateSettings({ settleMs: Number(event.target.value) })}
            />
          </Field>
          <Field label="Max text per target" hint="Characters sent to Jev. 1,000–60,000.">
            <input
              className="input"
              type="number"
              min={1000}
              max={60000}
              step={1000}
              value={settings.maxTextChars}
              onChange={(event) => updateSettings({ maxTextChars: Number(event.target.value) })}
            />
          </Field>
          <Field label="When a check is uncertain" hint="The probability falls between your thresholds.">
            <select
              className="select"
              value={settings.onUncertain}
              onChange={(event) =>
                updateSettings({ onUncertain: event.target.value === "pass" ? "pass" : "skip" })
              }
            >
              <option value="skip">Treat as not passing (skip)</option>
              <option value="pass">Treat as passing</option>
            </select>
          </Field>
          <Field label="When a page matches" hint="Pause for review or keep working through the queue.">
            <select
              className="select"
              value={settings.pauseOnMatch ? "pause" : "continue"}
              onChange={(event) =>
                updateSettings({ pauseOnMatch: event.target.value === "pause" })
              }
            >
              <option value="pause">Pause and show the matched page</option>
              <option value="continue">Continue automatically</option>
            </select>
          </Field>
          <Field label="Previously screened links" hint="Applies to the pre-screen and page visit stages.">
            <select
              className="select"
              value={reuseCachedLinks ? "reuse" : "again"}
              onChange={(event) => setReuseCachedLinks(event.target.value === "reuse")}
            >
              <option value="again">Screen them again</option>
              <option value="reuse">Reuse cached outcomes</option>
            </select>
          </Field>
        </div>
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
            {prefilter.status === "done"
              ? settings.pauseOnMatch
                ? "The run pauses when a page matches the checks and pass rule."
                : "The run continues automatically when a page matches the checks and pass rule."
              : "Finish pre-screening to build the queue."}
          </span>
        </div>
        <div className="button-row">
          <Button variant="ghost" onClick={() => setActiveStep("prefilter")}>
            Back to pre-screen
          </Button>
          <Button variant="primary" onClick={handleStart} disabled={issues.length > 0}>
            <PlayIcon size={16} /> {run.status === "idle" ? "Start screening" : "Start new screening"}
          </Button>
        </div>
      </div>
    </div>
  );
}
