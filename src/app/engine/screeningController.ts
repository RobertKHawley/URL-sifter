import browser from "webextension-polyfill";
import { isJevError, JevClient, JevError, sleep } from "../../api/jev";
import {
  evaluateProbability,
  formatProbability,
  pageErrorClaimConfirmed,
  passesScreen,
} from "../../shared/decision";
import type { NoulAnswer } from "../../shared/jev";
import {
  allExpressionsPassed,
  compileLogicExpressions,
  enabledChecksPassed,
  evaluateCompiledLogicExpressions,
  formatLogicValue,
} from "../../shared/logic";
import type { CompiledLogicExpression } from "../../shared/logic";
import {
  buildCheckQuestionPlan,
  buildPageErrorQuestionPlan,
  groupChecksByPageContext,
} from "../../shared/questions";
import type {
  Check,
  CheckResult,
  ContextEntry,
  FullTextExtraction,
  LogicEvaluation,
  LogicExpression,
  PageInterruption,
  PageResult,
  PreparedPage,
  SelectorExtraction,
  Settings,
  TargetExtraction,
  TargetSpec,
} from "../../shared/types";
import { EXISTS_YES_THRESHOLD } from "../../shared/constants";
import { runSignature } from "../model/signatures";
import { queueFromPrefilter, rowUrl } from "../model/status";
import {
  checkIssues,
  dataIssues,
  logicIssues,
  screeningIssues,
  settingsIssues,
  targetIssues,
} from "../model/validation";
import { logActivity } from "../state/activityLogStore";
import { useWorkspaceStore } from "../state/workspaceStore";
import { getApiKey } from "../storage/apiKey";
import { deleteCachedLink, putCachedLink } from "../storage/linkCache";
import { parseHttpUrl } from "../../shared/url";
import { manualInterruption } from "../../shared/interruption";
import { hasCustomRowSelection } from "../../shared/rowSelection";
import {
  deleteCachedSelector,
  getCachedSelector,
  putCachedSelector,
} from "../storage/selectorCache";
import {
  activateTab,
  checkInterruptionInTab,
  ensureRunnerTab,
  extractAllInTab,
  extractSelectorsInTab,
  navigateAndWait,
  pickTargetInTab,
  preparePageInTab,
} from "./contentBridge";
import { resolveSelectorsWithJev } from "./selectorResolver";
import type { SelectorResolution } from "./selectorResolver";
import { selectorModePlan } from "../../shared/selector";

type ActiveIntent = "pause" | "stop" | "tab_closed" | null;

interface UsageTotals {
  input: number;
  output: number;
}

export class ManualSelectionError extends Error {
  readonly targetName: string;

  constructor(targetName: string, detail?: string) {
    super(
      `Manual selection for “${targetName}” was marked as an error.${
        detail ? ` ${detail}` : ""
      }`,
    );
    this.name = "ManualSelectionError";
    this.targetName = targetName;
  }
}

export class ManualInterruptionError extends Error {
  readonly interruption: PageInterruption;

  constructor() {
    super("The page was marked as site interrupted during manual selection.");
    this.name = "ManualInterruptionError";
    this.interruption = manualInterruption();
  }
}

interface PageExtractionOutcome {
  texts: Record<string, string>;
  extractions: Record<string, TargetExtraction>;
  pageExtraction?: FullTextExtraction;
}

interface EvaluatedPage {
  kind: "evaluated";
  prepared: PreparedPage;
  page: PageResult;
  passed: boolean;
  checkResults: Record<string, CheckResult>;
  evaluations: Record<string, LogicEvaluation>;
  failureText: string;
}

interface BlockedPage {
  kind: "blocked";
  prepared: PreparedPage;
  interruption: PageInterruption;
}

type PageVisitOutcome = EvaluatedPage | BlockedPage;

async function visitAndEvaluatePage(input: {
  client: JevClient;
  tabId: number;
  url: string;
  targets: TargetSpec[];
  checks: Check[];
  contexts: ContextEntry[];
  settings: Settings;
  pageExpressions: LogicExpression[];
  expressionPrograms: CompiledLogicExpression[];
  startedAt: number;
  signal: AbortSignal;
  usage: UsageTotals;
  onPrepared?: (prepared: PreparedPage) => void;
}): Promise<PageVisitOutcome> {
  const {
    client,
    tabId,
    url,
    targets,
    checks,
    contexts,
    settings,
    pageExpressions,
    expressionPrograms,
    startedAt,
    signal,
    usage,
    onPrepared,
  } = input;

  await navigateAndWait(tabId, url, signal);
  await sleep(settings.settleMs, signal);
  const prepared = await preparePageInTab(tabId, signal);
  onPrepared?.(prepared);

  if (prepared.interruption) {
    return { kind: "blocked", prepared, interruption: prepared.interruption };
  }

  const fullPageText = await extractAllInTab(tabId, settings.maxTextChars, signal);
  const lateInterruption = await checkInterruptionInTab(tabId, signal);
  if (lateInterruption) {
    return { kind: "blocked", prepared, interruption: lateInterruption };
  }

  const errorClaim = await checkPageErrorClaim({
    client,
    prepared,
    text: fullPageText.text,
    signal,
    usage,
  });
  if (errorClaim.claimsError) {
    const message = `The page claims there was an error (${formatProbability(errorClaim.probability)}).`;
    return {
      kind: "evaluated",
      prepared,
      page: {
        status: "error",
        visitedUrl: prepared.url,
        pageTitle: prepared.title,
        checks: {},
        extractions: {
          page: {
            source: "page",
            chars: fullPageText.chars,
            truncated: fullPageText.truncated,
            note: "Full page text was checked for an error claim before selector discovery and configured checks ran.",
          },
        },
        previews: buildPreviews({ page: fullPageText.text }),
        error: message,
        note: "Jev judged that the page claims an error, so the page was marked as an error and skipped automatically.",
        startedAt,
        finishedAt: Date.now(),
      },
      passed: false,
      checkResults: {},
      evaluations: {},
      failureText: message,
    };
  }

  let extraction: PageExtractionOutcome;
  try {
    extraction = await extractPageContent({
      client,
      tabId,
      prepared,
      targets,
      checks,
      settings,
      signal,
      usage,
      initialFullText: fullPageText,
    });
  } catch (error) {
    if (error instanceof ManualInterruptionError) {
      return { kind: "blocked", prepared, interruption: error.interruption };
    }
    throw error;
  }
  if (!Object.values(extraction.texts).some((text) => text.trim().length > 0)) {
    throw new Error("No visible text was found for this page's targets.");
  }

  const checkResults = await runPageChecks({
    client,
    prepared,
    checks,
    targets,
    contexts,
    texts: extraction.texts,
    settings,
    signal,
    usage,
  });

  const previews = buildPreviews(extraction.texts);
  const extractionNote = [
    extraction.pageExtraction?.truncated
      ? "The full page text was truncated before checks."
      : "",
    Object.values(extraction.extractions).some((item) => item.truncated)
      ? "At least one extracted target was truncated."
      : "",
  ]
    .filter(Boolean)
    .join(" ");
  const pageBase: PageResult = {
    status: "skipped",
    visitedUrl: prepared.url,
    pageTitle: prepared.title,
    checks: checkResults,
    extractions: extraction.extractions,
    previews,
    startedAt,
    finishedAt: Date.now(),
  };

  const checkError = checks.find((check) => checkResults[check.id]?.outcome === "error");
  if (checkError) {
    const message = checkResults[checkError.id]?.error ?? "A page check could not run.";
    return {
      kind: "evaluated",
      prepared,
      page: {
        ...pageBase,
        status: "error",
        error: message,
        note: extractionNote || undefined,
      },
      passed: false,
      checkResults,
      evaluations: {},
      failureText: "",
    };
  }

  const refValues = checks.map((check) => {
    const result = checkResults[check.id];
    const enabled = check.thresholdsEnabled !== false;
    return {
      ref: check.ref,
      score: result?.probability ?? 0,
      passed: enabled && result ? passesScreen(result.outcome, settings.onUncertain) : false,
      enabled,
    };
  });
  let evaluations: Record<string, LogicEvaluation>;
  try {
    evaluations = evaluateCompiledLogicExpressions(expressionPrograms, refValues);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Expression evaluation failed.";
    return {
      kind: "evaluated",
      prepared,
      page: {
        ...pageBase,
        status: "error",
        error: `Expression error: ${message}`,
        note: extractionNote || undefined,
      },
      passed: false,
      checkResults,
      evaluations: {},
      failureText: `Expression error: ${message}`,
    };
  }
  const checksPassed = enabledChecksPassed(refValues);
  const expressionsPassed = allExpressionsPassed(pageExpressions, evaluations);
  const passed = checksPassed && expressionsPassed;
  const passNote =
    pageExpressions.length > 0
      ? `All enabled page checks passed; ${pageExpressions.length} expression${pageExpressions.length === 1 ? "" : "s"} passed.`
      : "All enabled page checks passed.";

  const failing = passed
    ? []
    : checks
        .filter((check) => {
          if (check.thresholdsEnabled === false) return false;
          const result = checkResults[check.id];
          return !result || !passesScreen(result.outcome, settings.onUncertain);
        })
        .map((check) => check.label);
  const failureParts: string[] = [];
  if (failing.length) failureParts.push(`Failed: ${failing.join(", ")}.`);
  for (const expression of pageExpressions) {
    const evaluation = evaluations[expression.id];
    if (!evaluation || evaluation.passed) continue;
    failureParts.push(`Expression “${expression.name}” returned false.`);
  }
  const failureText = failureParts.join(" ");

  return {
    kind: "evaluated",
    prepared,
    page: {
      ...pageBase,
      rules: evaluations,
      status: passed ? "matched" : "skipped",
      note: [extractionNote, passed ? passNote : failureText].filter(Boolean).join(" "),
    },
    passed,
    checkResults,
    evaluations,
    failureText,
  };
}

async function checkPageErrorClaim(input: {
  client: JevClient;
  prepared: PreparedPage;
  text: string;
  signal: AbortSignal;
  usage: UsageTotals;
}): Promise<{ claimsError: boolean; probability: number }> {
  const { client, prepared, text, signal, usage } = input;
  const plan = buildPageErrorQuestionPlan(
    { title: prepared.title, url: prepared.url },
    text,
  );
  const answerResult = await client.ask(plan.state, plan.questions, signal);
  addUsage(usage, answerResult.response.usage);
  const answer = answerResult.response.answers[plan.key] as NoulAnswer | undefined;
  if (!answer || answer.type !== "noul") {
    throw new JevError(
      "invalid_response",
      "TypeSafe did not return a probability for the page error question.",
    );
  }
  const probability = answer.noul;
  logActivity({
    level: "info",
    kind: "page-error",
    message: `Checked whether the page claims an error: ${formatProbability(probability)}.`,
    request: answerResult.request,
    response: answerResult.response,
  });
  return {
    claimsError: pageErrorClaimConfirmed(probability),
    probability,
  };
}

let activeController: AbortController | null = null;
let activeIntent: ActiveIntent = null;
let starting = false;

export async function startScreening(): Promise<void> {
  if (activeController || starting) return;
  starting = true;
  try {
    const data = useWorkspaceStore.getState();
    let apiKey: string | null = null;
    let keyError: string | null = null;
    try {
      apiKey = await getApiKey();
    } catch (error) {
      keyError = error instanceof Error ? error.message : "Could not unlock the API key.";
    }

    const issues = screeningIssues(data, Boolean(apiKey));
    if (keyError) issues.push(keyError);
    if (issues.length > 0) {
      logActivity({
        level: "error",
        kind: "run",
        message: "The screening run could not start.",
        detail: issues.join("\n"),
      });
      return;
    }
    if (!apiKey) return;

    const queue = queueFromPrefilter(data);
    if (queue.length === 0) {
      logActivity({ level: "warning", kind: "run", message: "No rows passed pre-screening." });
      return;
    }

    const tabId = await ensureRunnerTab(data.run.runnerTabId);
    const signature = runSignature(data);
    useWorkspaceStore.getState().preparePageRun(queue, signature, {
      preserveOutsideQueue: hasCustomRowSelection(data.rowSelection),
    });
    useWorkspaceStore.getState().updateRun({ runnerTabId: tabId });
    logActivity({
      level: "info",
      kind: "run",
      message: `Screening ${queue.length} queued row${queue.length === 1 ? "" : "s"}.`,
    });
    await runLoop(apiKey, tabId);
  } catch (error) {
    setRunError(error instanceof Error ? error.message : "The screening run could not start.");
    logActivity({
      level: "error",
      kind: "run",
      message: error instanceof Error ? error.message : "The screening run could not start.",
    });
  } finally {
    starting = false;
  }
}

export async function continueScreening(): Promise<void> {
  if (activeController || starting) return;
  starting = true;
  try {
    const data = useWorkspaceStore.getState();
    if (
      data.run.status !== "paused_match" &&
      data.run.status !== "paused_user" &&
      data.run.status !== "paused_blocked"
    ) {
      return;
    }
    if (data.run.configSignature && data.run.configSignature !== runSignature(data)) {
      setRunError("The screening configuration changed. Start a new run to use it.");
      return;
    }
    if (data.run.index >= data.run.queue.length) {
      useWorkspaceStore.getState().updateRun({
        status: "finished",
        finishedAt: Date.now(),
        currentRow: undefined,
      });
      return;
    }

    let apiKey: string;
    try {
      apiKey = (await getApiKey()) ?? "";
    } catch (error) {
      setRunError(error instanceof Error ? error.message : "Could not unlock the API key.");
      return;
    }
    if (!apiKey) {
      setRunError("Add your TypeSafe API key in Settings.");
      return;
    }

    const tabId = await ensureRunnerTab(data.run.runnerTabId);
    useWorkspaceStore.getState().updateRun({
      status: "running",
      error: undefined,
      note: undefined,
      interruption: undefined,
      runnerTabId: tabId,
    });
    await runLoop(apiKey, tabId);
  } catch (error) {
    setRunError(error instanceof Error ? error.message : "The screening run could not continue.");
  } finally {
    starting = false;
  }
}

export async function retryCurrentPage(): Promise<void> {
  if (activeController || starting) return;
  starting = true;
  try {
    const data = useWorkspaceStore.getState();
    if (data.run.status !== "paused_error" || data.run.currentRow === undefined) return;
    if (data.run.configSignature && data.run.configSignature !== runSignature(data)) {
      setRunError("The screening configuration changed. Start a new run to use it.");
      return;
    }

    let apiKey: string;
    try {
      apiKey = (await getApiKey()) ?? "";
    } catch (error) {
      setRunError(error instanceof Error ? error.message : "Could not unlock the API key.");
      return;
    }
    if (!apiKey) {
      setRunError("Add your TypeSafe API key in Settings.");
      return;
    }

    const tabId = await ensureRunnerTab(data.run.runnerTabId);
    useWorkspaceStore.getState().resetPageRow(data.run.currentRow);
    useWorkspaceStore.getState().updateRun({
      status: "running",
      error: undefined,
      note: undefined,
      runnerTabId: tabId,
    });
    await runLoop(apiKey, tabId);
  } catch (error) {
    setRunError(error instanceof Error ? error.message : "The page could not be retried.");
  } finally {
    starting = false;
  }
}

/**
 * Visit and evaluate one URL again, independently of the current queue.
 * The pre-screen result is preserved; only the page result changes.
 */
export async function retryPageVisit(rowIndex: number): Promise<void> {
  if (activeController || starting) return;
  starting = true;
  try {
    const data = useWorkspaceStore.getState();
    if (data.run.status === "running") {
      setRetryError("Pause the current run before retrying an individual row.");
      return;
    }
    if (data.prefilter.status === "running") {
      setRetryError("Wait for pre-screening to finish before retrying an individual row.");
      return;
    }
    if (!data.dataset || data.urlColumnIndex === null) {
      setRetryError("Add a dataset and choose the URL column first.");
      return;
    }
    if (rowIndex < 0 || rowIndex >= data.dataset.rows.length) {
      setRetryError("That row does not exist.");
      return;
    }

    const url = rowUrl(data, rowIndex);
    if (!parseHttpUrl(url)) {
      setRetryError("This row does not contain a valid http(s) URL.");
      return;
    }

    let apiKey: string;
    try {
      apiKey = (await getApiKey()) ?? "";
    } catch (error) {
      setRetryError(error instanceof Error ? error.message : "Could not unlock the API key.");
      return;
    }
    if (!apiKey) {
      setRetryError("Add your TypeSafe API key in Settings.");
      return;
    }

    const issues = [
      ...dataIssues(data),
      ...targetIssues(data),
      ...checkIssues(data),
      ...logicIssues(data),
      ...settingsIssues(data),
    ];
    if (issues.length > 0) {
      setRetryError(issues.join("\n"));
      return;
    }

    const tabId = await ensureRunnerTab(data.run.runnerTabId);
    const controller = new AbortController();
    activeController = controller;
    activeIntent = null;

    const settings: Settings = { ...data.settings };
    const targets = data.targets.map((target) => ({ ...target }));
    const checks = data.checks.map((check) => ({ ...check }));
    const contexts = data.contexts.map((entry) => ({ ...entry }));
    const pageExpressions = data.pageExpressions.map((expression) => ({ ...expression }));
    const expressionPrograms = compileLogicExpressions(
      pageExpressions,
      checks.map((check) => check.ref),
    );
    const client = new JevClient({
      apiKey,
      baseUrl: settings.baseUrl,
      model: settings.model,
    });
    const usage: UsageTotals = { input: 0, output: 0 };
    const startedAt = Date.now();
    const store = useWorkspaceStore.getState();

    store.updateRun({
      retryingRow: rowIndex,
      retryError: undefined,
      runnerTabId: tabId,
    });
    store.updatePageRow(rowIndex, (page) => ({
      ...page,
      status: "visiting",
      startedAt,
      finishedAt: undefined,
      visitedUrl: url,
      pageTitle: undefined,
      checks: {},
      extractions: {},
      previews: undefined,
      error: undefined,
      note: undefined,
    }));
    logActivity({
      level: "info",
      kind: "visit",
      message: `Retrying row ${rowIndex + 1}: ${url}`,
    });

    try {
      const outcome = await visitAndEvaluatePage({
        client,
        tabId,
        url,
        targets,
        checks,
        contexts,
        settings,
        pageExpressions,
        expressionPrograms,
        startedAt,
        signal: controller.signal,
        usage,
        onPrepared: (prepared) => {
          store.updatePageRow(rowIndex, (page) => ({
            ...page,
            visitedUrl: prepared.url,
            pageTitle: prepared.title,
          }));
        },
      });

      if (outcome.kind === "blocked") {
        store.updatePageRow(rowIndex, (page) => ({
          ...page,
          status: "blocked",
          note: outcome.interruption.message,
          finishedAt: Date.now(),
        }));
        setRetryError(outcome.interruption.message);
        logActivity({
          level: "warning",
          kind: "retry",
          message: `Retry of row ${rowIndex + 1} was interrupted: ${outcome.interruption.message}`,
          detail: outcome.interruption.detail,
        });
        await activateTab(tabId);
        return;
      }

      store.setPageRow(rowIndex, outcome.page);
      if (outcome.page.status === "matched" || outcome.page.status === "skipped") {
        await cachePageOutcome(
          outcome.prepared.url,
          outcome.page.status,
          outcome.prepared.title,
        );
      }
      logActivity({
        level: outcome.passed ? "success" : "info",
        kind: "retry",
        message: `Retried row ${rowIndex + 1}: ${outcome.passed ? "matched" : outcome.page.status}.`,
        detail: summarizeChecks(checks, outcome.checkResults, pageExpressions, outcome.evaluations),
      });

      const current = useWorkspaceStore.getState();
      if (current.run.status === "paused_match" && current.run.lastMatchRow === rowIndex) {
        current.updateRun({
          status: "paused_user",
          lastMatchRow: undefined,
          note: "The matched page was re-evaluated. Continue when you are ready.",
        });
      } else if (current.run.status === "paused_error" && current.run.currentRow === rowIndex) {
        current.updateRun({
          status: "paused_user",
          error: undefined,
          note: "The page was retried. Continue when you are ready.",
        });
      } else if (current.run.status === "paused_blocked" && current.run.currentRow === rowIndex) {
        current.updateRun({
          status: "paused_user",
          interruption: undefined,
          note: "The page was retried. Continue when you are ready.",
        });
      }
    } catch (error) {
      if (controller.signal.aborted) {
        store.updatePageRow(rowIndex, (page) => ({
          ...page,
          status: "error",
          error: "The retry was stopped.",
          finishedAt: Date.now(),
        }));
        setRetryError("The retry was stopped.");
        return;
      }
      const message =
        error instanceof Error ? error.message : "The page could not be retried.";
      store.updatePageRow(rowIndex, (page) => ({
        ...page,
        status: "error",
        error: message,
        finishedAt: Date.now(),
      }));
      setRetryError(message);
      logActivity({
        level: "error",
        kind: "retry",
        message: `Retry of row ${rowIndex + 1} failed.`,
        detail: message,
      });
    } finally {
      if (activeController === controller) activeController = null;
      activeIntent = null;
      store.updateRun({ retryingRow: undefined });
      logUsage(usage);
    }
  } catch (error) {
    setRetryError(
      error instanceof Error ? error.message : "The page could not be retried.",
    );
  } finally {
    starting = false;
  }
}

function setRetryError(message: string): void {
  useWorkspaceStore.getState().updateRun({ retryError: message });
  logActivity({
    level: "error",
    kind: "retry",
    message: "Could not retry the page.",
    detail: message,
  });
}

export function pauseScreening(): void {
  if (activeController) {
    activeIntent = "pause";
    activeController.abort();
    return;
  }
  const state = useWorkspaceStore.getState();
  if (state.run.status === "running") {
    state.updateRun({ status: "paused_user", note: "Paused." });
  }
}

export function stopScreening(): void {
  if (activeController) {
    activeIntent = "stop";
    activeController.abort();
    return;
  }
  useWorkspaceStore.getState().updateRun({
    status: "stopped",
    finishedAt: Date.now(),
    currentRow: undefined,
  });
}

export async function skipPageManually(
  rowIndex: number,
  options: { continueRun?: boolean } = {},
): Promise<void> {
  if (activeController) return;
  const state = useWorkspaceStore.getState();
  const page = state.rows[rowIndex]?.page;
  if (!page || (page.status !== "matched" && page.status !== "blocked")) return;
  const interrupted = page.status === "blocked";

  state.updatePageRow(rowIndex, (current) => ({
    ...current,
    status: "skipped",
    manualSkip: true,
    note: [
      current.note,
      interrupted
        ? "Skipped manually after site interruption."
        : "Skipped manually after review.",
    ]
      .filter(Boolean)
      .join(" "),
  }));
  let cacheUpdated = false;
  if (!interrupted) {
    try {
      if (page.visitedUrl) {
        const entry = await putCachedLink({
          url: page.visitedUrl,
          status: "skipped",
          title: page.pageTitle,
          manualSkip: true,
        });
        cacheUpdated = entry !== null;
      }
    } catch (error) {
      logActivity({
        level: "warning",
        kind: "link-cache",
        message: "Could not update the link cache after a manual skip.",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
  }
  if (cacheUpdated) {
    state.setCachedLink(rowIndex, { status: "skipped", cachedAt: Date.now() });
  }
  logActivity({
    level: "info",
    kind: "skip",
    message: interrupted
      ? `Row ${rowIndex + 1} was skipped manually after a site interruption.`
      : `Row ${rowIndex + 1} was skipped manually.`,
    detail: page.pageTitle || page.visitedUrl,
  });

  const current = useWorkspaceStore.getState();
  if (current.run.status === "paused_match" && current.run.lastMatchRow === rowIndex) {
    current.updateRun({
      status: "paused_user",
      note: "Match skipped manually. Continuing the queue.",
      lastMatchRow: undefined,
    });
  } else if (current.run.status === "paused_blocked" && current.run.currentRow === rowIndex) {
    current.updateRun({
      status: "paused_user",
      index: Math.min(current.run.queue.length, current.run.index + 1),
      currentRow: undefined,
      interruption: undefined,
      note: "Interrupted page skipped manually. Continuing the queue.",
    });
  }
  if (options.continueRun) {
    await continueScreening();
  }
}

/**
 * Mark a listing as an error and remove cached outcomes that could make the
 * incorrect result come back. The extracted text is kept for debugging.
 */
export async function markPageAsError(
  rowIndex: number,
  message = "Marked as an error during review.",
): Promise<void> {
  if (activeController) return;
  const state = useWorkspaceStore.getState();
  const page = state.rows[rowIndex]?.page;
  if (!page) return;

  const host = page.visitedUrl
    ? (() => {
        const parsed = parseHttpUrl(page.visitedUrl);
        return parsed ? new URL(parsed.href).hostname : null;
      })()
    : null;
  if (host) {
    for (const [key, extraction] of Object.entries(page.extractions)) {
      if (key === "page" || !extraction.fingerprint) continue;
      const target = state.targets.find((candidate) => candidate.id === key);
      if (!target) continue;
      try {
        await deleteCachedSelector(
          host,
          extraction.fingerprint,
          targetCacheKey(target),
        );
      } catch (error) {
        logActivity({
          level: "warning",
          kind: "selector-cache",
          message: `Could not remove the cached selection for “${target.name}”.`,
          detail: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  if (page.visitedUrl) {
    const rowLink = rowUrl(state, rowIndex);
    for (const url of new Set([rowLink, page.visitedUrl].filter(Boolean))) {
      try {
        await deleteCachedLink(url);
      } catch (error) {
        logActivity({
          level: "warning",
          kind: "link-cache",
          message: "Could not remove the cached link outcome for this listing.",
          detail: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  state.updatePageRow(rowIndex, (current) => ({
    ...current,
    status: "error",
    error: message,
    checks: {},
    rules: undefined,
    cached: false,
    manualSkip: undefined,
    note: [
      current.note,
      "Marked as an error during review. Cached selector and link outcome were removed.",
    ]
      .filter(Boolean)
      .join(" "),
    finishedAt: Date.now(),
  }));
  state.setCachedLink(rowIndex, undefined);

  const current = useWorkspaceStore.getState();
  if (current.run.status === "paused_match" && current.run.lastMatchRow === rowIndex) {
    current.updateRun({
      status: "paused_user",
      lastMatchRow: undefined,
      note: "The matched listing was marked as an error.",
    });
  } else if (current.run.status === "paused_blocked" && current.run.currentRow === rowIndex) {
    current.updateRun({
      status: "paused_user",
      interruption: undefined,
      note: "The blocked listing was marked as an error.",
    });
  } else if (current.run.status === "paused_error" && current.run.currentRow === rowIndex) {
    current.updateRun({
      status: "paused_user",
      error: undefined,
      note: "The failed listing was marked as an error.",
    });
  }

  logActivity({
    level: "warning",
    kind: "page",
    message: `Marked row ${rowIndex + 1} as an error.`,
    detail: page.pageTitle || page.visitedUrl || message,
  });
}

async function runLoop(apiKey: string, tabId: number): Promise<void> {
  const controller = new AbortController();
  activeController = controller;
  activeIntent = null;
  const usage: UsageTotals = { input: 0, output: 0 };
  let trackedTabId = tabId;

  const onTabRemoved = (removedTabId: number) => {
    if (removedTabId === trackedTabId && activeController === controller) {
      activeIntent = "tab_closed";
      controller.abort();
    }
  };
  browser.tabs.onRemoved.addListener(onTabRemoved);

  const snapshot = useWorkspaceStore.getState();
  const dataset = snapshot.dataset;
  if (!dataset || snapshot.urlColumnIndex === null) {
    activeController = null;
    browser.tabs.onRemoved.removeListener(onTabRemoved);
    setRunError("The dataset or URL column is missing.");
    return;
  }

  const targets = snapshot.targets.map((target) => ({ ...target }));
  const checks = snapshot.checks.map((check) => ({ ...check }));
  const contexts = snapshot.contexts.map((entry) => ({ ...entry }));
  const settings: Settings = { ...snapshot.settings };
  const pageExpressions = snapshot.pageExpressions.map((expression) => ({ ...expression }));
  const reuseCachedLinks = snapshot.reuseCachedLinks;
  const expressionPrograms = compileLogicExpressions(
    pageExpressions,
    checks.map((check) => check.ref),
  );
  const rows = dataset.rows;
  const urlColumnIndex = snapshot.urlColumnIndex;
  const queue = [...snapshot.run.queue];
  let index = snapshot.run.index;
  let pagesVisited = 0;
  const client = new JevClient({
    apiKey,
    baseUrl: settings.baseUrl,
    model: settings.model,
  });

  try {
    while (index < queue.length) {
      if (controller.signal.aborted) throw new JevError("aborted", "The run was paused.");
      if (pagesVisited > 0) await sleep(settings.delayMs, controller.signal);

      const rowIndex = queue[index];
      if (rowIndex === undefined) break;
      const url = (rows[rowIndex]?.[urlColumnIndex] ?? "").trim();
      const startedAt = Date.now();
      const store = useWorkspaceStore.getState();

      store.updateRun({
        status: "running",
        index,
        currentRow: rowIndex,
        error: undefined,
        note: undefined,
      });

      const cachedLink = reuseCachedLinks ? store.rows[rowIndex]?.cachedLink : undefined;
      if (cachedLink) {
        const cachedStatus = cachedLink.status === "matched" ? "matched" : "skipped";
        store.setPageRow(rowIndex, {
          status: cachedStatus,
          visitedUrl: url,
          checks: {},
          extractions: {},
          cached: true,
          note: `Reused the cached ${cachedLink.status} outcome. The page was not visited again.`,
          startedAt,
          finishedAt: Date.now(),
        });
        index += 1;
        store.updateRun({ index, currentRow: undefined });
        logActivity({
          level: "info",
          kind: "link-cache",
          message: `Applied cached ${cachedLink.status} outcome to row ${rowIndex + 1}.`,
          detail: url,
        });
        if (index >= queue.length) {
          store.updateRun({
            status: "finished",
            index,
            currentRow: undefined,
            finishedAt: Date.now(),
            note: "The screening queue is finished.",
          });
          logUsage(usage);
          return;
        }
        continue;
      }

      store.updatePageRow(rowIndex, (page) => ({
        ...page,
        status: "visiting",
        startedAt,
        finishedAt: undefined,
        visitedUrl: url,
        pageTitle: undefined,
        checks: {},
        extractions: {},
        previews: undefined,
        error: undefined,
        note: undefined,
      }));

      logActivity({
        level: "info",
        kind: "visit",
        message: `Visiting row ${rowIndex + 1}: ${url}`,
      });

      try {
        const outcome = await visitAndEvaluatePage({
          client,
          tabId,
          url,
          targets,
          checks,
          contexts,
          settings,
          pageExpressions,
          expressionPrograms,
          startedAt,
          signal: controller.signal,
          usage,
          onPrepared: (prepared) => {
            store.updatePageRow(rowIndex, (page) => ({
              ...page,
              visitedUrl: prepared.url,
              pageTitle: prepared.title,
            }));
            if (prepared.url !== url && !prepared.url.startsWith(url)) {
              logActivity({
                level: "info",
                kind: "visit",
                message: `The page redirected to ${prepared.url}`,
              });
            }
          },
        });

        if (outcome.kind === "blocked") {
          store.updatePageRow(rowIndex, (page) => ({
            ...page,
            status: "blocked",
            note: outcome.interruption.message,
          }));
          store.updateRun({
            status: "paused_blocked",
            index,
            currentRow: rowIndex,
            interruption: outcome.interruption,
            note: outcome.interruption.message,
          });
          logActivity({
            level: "warning",
            kind: "visit",
            message: `Paused row ${rowIndex + 1}: ${outcome.interruption.message}`,
            detail: outcome.interruption.detail,
          });
          logUsage(usage);
          await activateTab(tabId);
          return;
        }

        const { prepared, page, passed, checkResults, evaluations, failureText } = outcome;
        store.setPageRow(rowIndex, page);
        index += 1;
        pagesVisited += 1;
        store.updateRun({ index });

        if (page.status === "error") {
          logActivity({
            level: "warning",
            kind: "page",
            message: `Skipped ${prepared.title || prepared.url}: ${page.error ?? "A page check could not run."}`,
          });
          continue;
        }

        if (passed) {
          await cachePageOutcome(prepared.url, "matched", prepared.title);
          logActivity({
            level: "success",
            kind: "match",
            message: `Match on row ${rowIndex + 1}: ${prepared.title || prepared.url}`,
            detail: summarizeChecks(checks, checkResults, pageExpressions, evaluations),
          });

          if (settings.pauseOnMatch) {
            store.updateRun({
              status: "paused_match",
              index,
              currentRow: undefined,
              lastMatchRow: rowIndex,
              note: "A page matched. Review it, then continue screening when ready.",
            });
            logUsage(usage);
            await activateTab(tabId);
            return;
          }

          store.updateRun({
            status: "running",
            index,
            currentRow: undefined,
            lastMatchRow: rowIndex,
            note: "A page matched. Continuing automatically.",
          });
          if (index >= queue.length) {
            store.updateRun({
              status: "finished",
              index,
              currentRow: undefined,
              finishedAt: Date.now(),
              note: "The screening queue is finished.",
            });
            logActivity({ level: "success", kind: "run", message: "Screening finished: the queue is empty." });
            logUsage(usage);
            return;
          }
          continue;
        }

        await cachePageOutcome(prepared.url, "skipped", prepared.title);
        logActivity({
          level: "info",
          kind: "skip",
          message: `Skipped row ${rowIndex + 1}: ${failureText || "an expression did not pass"}.`,
          detail: summarizeChecks(checks, checkResults, pageExpressions, evaluations),
        });
        if (index >= queue.length) {
          store.updateRun({
            status: "finished",
            index,
            currentRow: undefined,
            finishedAt: Date.now(),
            note: "The screening queue is finished.",
          });
          logActivity({ level: "success", kind: "run", message: "Screening finished: the queue is empty." });
          logUsage(usage);
          return;
        }
      } catch (error) {
        if (controller.signal.aborted) throw error;
        if (isJevError(error)) throw error;

        const message =
          error instanceof Error ? error.message : "The page could not be visited or extracted.";
        store.updatePageRow(rowIndex, (page) => ({
          ...page,
          status: "error",
          error: message,
          finishedAt: Date.now(),
        }));
        index += 1;
        pagesVisited += 1;
        store.updateRun({ index });
        logActivity({
          level: "warning",
          kind: "page",
          message: `Skipped row ${rowIndex + 1} after a page error: ${message}`,
        });
        if (index >= queue.length) {
          store.updateRun({
            status: "finished",
            index,
            currentRow: undefined,
            finishedAt: Date.now(),
            note: "The screening queue is finished.",
          });
          logUsage(usage);
          return;
        }
      }
    }

    useWorkspaceStore.getState().updateRun({
      status: "finished",
      index,
      currentRow: undefined,
      finishedAt: Date.now(),
      note: "The screening queue is finished.",
    });
    logActivity({ level: "success", kind: "run", message: "Screening finished: the queue is empty." });
    logUsage(usage);
  } catch (error) {
    handleLoopError(error, controller, usage);
  } finally {
    browser.tabs.onRemoved.removeListener(onTabRemoved);
    if (activeController === controller) activeController = null;
    activeIntent = null;
  }
}

async function extractPageContent(input: {
  client: JevClient;
  tabId: number;
  prepared: PreparedPage;
  targets: TargetSpec[];
  checks: Check[];
  settings: Settings;
  signal: AbortSignal;
  usage: UsageTotals;
  initialFullText?: FullTextExtraction;
}): Promise<PageExtractionOutcome> {
  const { client, tabId, prepared, targets, checks, settings, signal, usage, initialFullText } =
    input;
  const texts: Record<string, string> = {};
  const extractions: Record<string, TargetExtraction> = {};
  let pageExtraction: FullTextExtraction | undefined = initialFullText;

  const getFullText = async (): Promise<FullTextExtraction> => {
    if (!pageExtraction) {
      pageExtraction = await extractAllInTab(tabId, settings.maxTextChars, signal);
    }
    return pageExtraction;
  };

  const needFullPageText = checks.some((check) => check.targetId === "page");
  if (targets.length === 0) {
    const full = await getFullText();
    texts.page = full.text;
    extractions.page = {
      source: "page",
      chars: full.chars,
      truncated: full.truncated,
      note: "No page target was configured, so all visible page text was used.",
    };
    return { texts, extractions, pageExtraction: full };
  }

  const cachedTargets: Array<{ target: TargetSpec; selectors: string[] }> = [];
  for (const target of targets) {
    const cached = await getCachedSelector(
      prepared.host,
      prepared.fingerprint,
      targetCacheKey(target),
    );
    if (!cached) continue;
    const selectors = (cached.selectors?.length ? cached.selectors : [cached.selector]).filter(
      Boolean,
    );
    if (selectors.length > 0) cachedTargets.push({ target, selectors });
  }

  if (cachedTargets.length > 0) {
    const selectors = [...new Set(cachedTargets.flatMap((item) => item.selectors))];
    const { extractions: results } = await extractSelectorsInTab(
      tabId,
      selectors,
      settings.maxTextChars,
      signal,
    );
    const bySelector = new Map(results.map((result) => [result.selector, result]));
    for (const item of cachedTargets) {
      const matchedResults = item.selectors.flatMap((selector) => {
        const result = bySelector.get(selector);
        return result && !result.error && result.text.trim().length > 0 ? [result] : [];
      });
      if (matchedResults.length === 0) {
        await deleteCachedSelector(
          prepared.host,
          prepared.fingerprint,
          targetCacheKey(item.target),
        );
        logActivity({
          level: "warning",
          kind: "selector-cache",
          message: `Cached selection for “${item.target.name}” did not yield text; asking again.`,
        });
        continue;
      }

      const combined = matchedResults.map((result) => result.text.trim()).join("\n\n");
      texts[item.target.id] = combined.slice(0, settings.maxTextChars);
      extractions[item.target.id] = {
        source: "cache",
        selector: item.selectors.join("\n"),
        selectors: item.selectors,
        chars: combined.length,
        truncated:
          combined.length > settings.maxTextChars ||
          matchedResults.some((result) => result.truncated),
        fingerprint: prepared.fingerprint,
        selectorMatches: matchedResults.reduce(
          (total, result) => total + result.matches,
          0,
        ),
      };
    }
  }

  const unresolvedTargets = () => targets.filter((target) => !texts[target.id]);

  const selectManually = async (target: TargetSpec): Promise<boolean> => {
    if (signal.aborted) throw new JevError("aborted", "The run was paused.");
    useWorkspaceStore.getState().updateRun({
      note: `Waiting for manual selection: ${target.name}.`,
    });
    await activateTab(tabId);
    const selection = await pickTargetInTab(
      tabId,
      target.name,
      target.description,
      signal,
    );
    if (selection.status === "interrupted") {
      logActivity({
        level: "warning",
        kind: "selector-manual",
        message: `Marked “${target.name}” as site interrupted during manual selection.`,
        detail: "Site interrupted (manual).",
      });
      throw new ManualInterruptionError();
    }
    if (selection.status === "error") {
      logActivity({
        level: "warning",
        kind: "selector-manual",
        message: `Marked “${target.name}” as an error during manual selection.`,
        detail: selection.message,
      });
      throw new ManualSelectionError(target.name, selection.message);
    }
    const picked = selection.selectors;
    if (selection.status === "skipped" || picked.length === 0) {
      logActivity({
        level: "warning",
        kind: "selector-manual",
        message: `No manual selection was made for “${target.name}”.`,
      });
      return false;
    }

    const { extractions: results } = await extractSelectorsInTab(
      tabId,
      picked,
      settings.maxTextChars,
      signal,
    );
    const matchedResults = picked.flatMap((selector) => {
      const result = results.find((item) => item.selector === selector);
      return result && !result.error && result.text.trim().length > 0 ? [result] : [];
    });
    const combined = matchedResults.map((result) => result.text.trim()).join("\n\n");
    if (!combined) {
      logActivity({
        level: "warning",
        kind: "selector-manual",
        message: `The manual selection for “${target.name}” produced no text.`,
      });
      return false;
    }

    texts[target.id] = combined.slice(0, settings.maxTextChars);
    extractions[target.id] = {
      source: "manual",
      selector: picked.join("\n"),
      selectors: picked,
      chars: combined.length,
      truncated:
        combined.length > settings.maxTextChars ||
        matchedResults.some((result) => result.truncated),
      fingerprint: prepared.fingerprint,
      selectorMatches: matchedResults.reduce(
        (total, result) => total + result.matches,
        0,
      ),
      note:
        matchedResults.length < picked.length
          ? `${matchedResults.length} of ${picked.length} selected boxes matched.`
          : undefined,
    };
    await putCachedSelector({
      host: prepared.host,
      fingerprint: prepared.fingerprint,
      targetDescription: targetCacheKey(target),
      selectors: picked,
    });
    logActivity({
      level: "info",
      kind: "selector-manual",
      message: `Saved manual selection for “${target.name}” on this page layout.`,
      detail: picked.join("\n"),
    });
    return true;
  };

  const promptManually = async (list: TargetSpec[]): Promise<void> => {
    for (const target of list) {
      await selectManually(target);
    }
    useWorkspaceStore.getState().updateRun({ note: undefined });
  };

  type JevOutcome = {
    selector: string;
    result: SelectorExtraction;
    resolution: SelectorResolution;
    confident: boolean;
  };
  const jevOutcomes = new Map<string, JevOutcome>();

  const resolveAutomatically = async (): Promise<void> => {
    const unresolved = unresolvedTargets().filter(
      (target) => target.description.trim().length > 0,
    );
    if (unresolved.length === 0 || prepared.candidates.length === 0) return;

    const resolution = await resolveSelectorsWithJev({
      client,
      targets: unresolved,
      candidates: prepared.candidates,
      page: prepared,
      signal,
    });
    if (resolution.usage) addUsage(usage, resolution.usage);
    logActivity({
      level: "info",
      kind: "selector-ai",
      message: `Jev checked ${unresolved.length} page target${unresolved.length === 1 ? "" : "s"} on a new page structure.`,
      detail: Object.entries(resolution.resolutions)
        .map(
          ([, item]) =>
            `${item.targetId}: ${item.status} (exists ${formatProbability(item.existsProbability)}, choice ${formatProbability(item.choiceProbability)})`,
        )
        .join("\n"),
      request: resolution.request,
      response: resolution.response,
    });

    const selectorList = [
      ...new Set(
        Object.values(resolution.resolutions).flatMap(
          (item) => item.selectorCandidates,
        ),
      ),
    ].slice(0, 20);
    if (selectorList.length === 0) return;

    const { extractions: results } = await extractSelectorsInTab(
      tabId,
      selectorList,
      settings.maxTextChars,
      signal,
    );
    const bySelector = new Map(results.map((result) => [result.selector, result]));

    for (const target of unresolved) {
      const resolved = resolution.resolutions[target.id];
      if (!resolved) continue;
      for (const selector of resolved.selectorCandidates) {
        const result = bySelector.get(selector);
        if (!result || result.error || result.text.trim().length === 0) continue;
        jevOutcomes.set(target.id, {
          selector,
          result,
          resolution: resolved,
          confident:
            resolved.status === "resolved" &&
            (resolved.existsProbability ?? 0) >= EXISTS_YES_THRESHOLD,
        });
        break;
      }
    }
  };

  const commitAutomatic = async (onlyConfident: boolean): Promise<void> => {
    for (const target of unresolvedTargets()) {
      const outcome = jevOutcomes.get(target.id);
      if (!outcome || (onlyConfident && !outcome.confident)) continue;
      const { selector, result, resolution } = outcome;
      texts[target.id] = result.text;
      extractions[target.id] = {
        source: "ai",
        selector,
        selectors: [selector],
        chars: result.chars,
        truncated: result.truncated,
        fingerprint: prepared.fingerprint,
        selectorMatches: result.matches,
        existsProbability: resolution.existsProbability,
        choiceProbability: resolution.choiceProbability,
        note: resolution.note,
      };
      await putCachedSelector({
        host: prepared.host,
        fingerprint: prepared.fingerprint,
        targetDescription: targetCacheKey(target),
        selectors: [selector],
      });
      jevOutcomes.delete(target.id);
    }
  };

  const selectorMode = settings.selectorMode;
  const selectorPlan = selectorModePlan(selectorMode);
  if (selectorPlan.manualFirst) {
    await promptManually(unresolvedTargets());
  }
  if (selectorPlan.automatic) {
    await resolveAutomatically();
    await commitAutomatic(selectorPlan.manualFallback);
  }
  if (selectorPlan.manualFallback) {
    const remaining = unresolvedTargets();
    if (remaining.length > 0) await promptManually(remaining);
  }
  useWorkspaceStore.getState().updateRun({ note: undefined });

  const fallbackNote =
    selectorMode === "manual"
      ? "No manual selection was made, so the full page text was used for this target."
      : selectorMode === "manual-first"
        ? "Neither manual selection nor Jev found a usable region, so the full page text was used for this target."
        : selectorMode === "automatic-first"
          ? "Jev was unsure and no manual selection was made, so the full page text was used for this target."
          : "Jev could not resolve a reliable selector, so the full page text was used for this target.";

  const stillMissing = targets.filter((target) => !texts[target.id]);
  if (stillMissing.length > 0) {
    const full = await getFullText();
    for (const target of stillMissing) {
      texts[target.id] = full.text;
      extractions[target.id] = {
        source: "fallback",
        chars: full.chars,
        truncated: full.truncated,
        fingerprint: prepared.fingerprint,
        note: fallbackNote,
      };
      logActivity({
        level: "warning",
        kind: "selector-fallback",
        message: `Fell back to full page text for “${target.name}”.`,
      });
    }
  }

  if (needFullPageText) {
    const full = await getFullText();
    texts.page = full.text;
    extractions.page = {
      source: "page",
      chars: full.chars,
      truncated: full.truncated,
      note: "A check is bound to the full page text.",
    };
  }

  return { texts, extractions, pageExtraction };
}

async function runPageChecks(input: {
  client: JevClient;
  prepared: PreparedPage;
  checks: Check[];
  targets: TargetSpec[];
  contexts: ContextEntry[];
  texts: Record<string, string>;
  settings: Settings;
  signal: AbortSignal;
  usage: UsageTotals;
}): Promise<Record<string, CheckResult>> {
  const { client, prepared, checks, targets, contexts, texts, signal, usage } = input;
  const results: Record<string, CheckResult> = {};
  const groups = groupChecksByPageContext(checks, texts, contexts);

  const groupTasks = groups.map(async (group) => {
    const { targetKey, context, checks: groupChecks } = group;
    const text = texts[targetKey];
    if (text === undefined) {
      for (const check of groupChecks) {
        results[check.id] = {
          outcome: "error",
          error: "No text was available for this check's target.",
        };
      }
      return;
    }

    const target =
      targetKey === "page"
        ? { name: "Full page text", description: "All visible text on the page." }
        : targets.find((candidate) => candidate.id === targetKey) ?? {
            name: targetKey,
            description: targetKey,
          };
    const plan = buildCheckQuestionPlan(
      groupChecks,
      target,
      { title: prepared.title, url: prepared.url },
      text,
    );
    const answerResult = await client.ask(plan.state, plan.questions, signal);
    addUsage(usage, answerResult.response.usage);
    logActivity({
      level: "info",
      kind: "page-checks",
      message: `Ran ${groupChecks.length} check${groupChecks.length === 1 ? "" : "s"} against ${target.name}.`,
      detail: context
        ? "Checks sharing the same page text and context are bundled; different contexts run in parallel."
        : "Checks sharing the same page text are bundled; different targets or contexts run in parallel.",
      request: answerResult.request,
      response: answerResult.response,
    });

    for (const [key, check] of Object.entries(plan.keyToCheck)) {
      const answer = answerResult.response.answers[key] as NoulAnswer | undefined;
      if (!answer || answer.type !== "noul") {
        results[check.id] = {
          outcome: "error",
          error: "TypeSafe did not return a probability for this check.",
        };
        continue;
      }
      results[check.id] = evaluateProbability(answer.noul, check);
    }
  });

  const settled = await Promise.allSettled(groupTasks);
  const groupsList = groups;
  settled.forEach((outcome, groupIndex) => {
    if (outcome.status === "fulfilled") return;
    if (isJevError(outcome.reason)) throw outcome.reason;
    const message =
      outcome.reason instanceof Error ? outcome.reason.message : "A page check request failed.";
    for (const check of groupsList[groupIndex]?.checks ?? []) {
      results[check.id] = { outcome: "error", error: message };
    }
  });

  for (const check of checks) {
    if (!results[check.id]) {
      results[check.id] = { outcome: "error", error: "The check did not run." };
    }
  }

  return results;
}

function handleLoopError(error: unknown, controller: AbortController, usage: UsageTotals): void {
  const store = useWorkspaceStore.getState();
  const currentRow = store.run.currentRow;

  if (controller.signal.aborted) {
    if (activeIntent === "stop") {
      if (currentRow !== undefined && store.rows[currentRow]?.page?.status === "visiting") {
        store.updatePageRow(currentRow, (page) => ({
          ...page,
          status: "stopped",
          finishedAt: Date.now(),
        }));
      }
      store.updateRun({
        status: "stopped",
        currentRow,
        finishedAt: Date.now(),
        note: "Screening was stopped.",
      });
      logActivity({ level: "warning", kind: "run", message: "Screening stopped." });
      return;
    }

    if (activeIntent === "tab_closed") {
      if (currentRow !== undefined && store.rows[currentRow]?.page?.status === "visiting") {
        store.updatePageRow(currentRow, (page) => ({
          ...page,
          status: "error",
          error: "The runner tab was closed.",
          finishedAt: Date.now(),
        }));
      }
      setRunError("The runner tab was closed. Reopen or retry the current page.");
      logActivity({
        level: "error",
        kind: "run",
        message: "The runner tab was closed, so the run paused.",
      });
      return;
    }

    if (currentRow !== undefined) {
      const page = store.rows[currentRow]?.page;
      if (page?.status === "visiting") {
        store.resetPageRow(currentRow);
      }
    }
    store.updateRun({
      status: "paused_user",
      currentRow,
      note: "Paused. Click Continue when you are ready.",
    });
    logActivity({ level: "warning", kind: "run", message: "Screening paused." });
    return;
  }

  if (currentRow !== undefined && store.rows[currentRow]?.page?.status === "visiting") {
    store.updatePageRow(currentRow, (page) => ({
      ...page,
      status: "error",
      error: error instanceof Error ? error.message : "The page failed.",
      finishedAt: Date.now(),
    }));
  }
  const message = error instanceof Error ? error.message : "Screening failed.";
  setRunError(message);
  logActivity({
    level: "error",
    kind: "run",
    message,
    detail: isJevError(error) && error.detail ? JSON.stringify(error.detail) : undefined,
  });
  logUsage(usage);
}

function setRunError(message: string): void {
  useWorkspaceStore.getState().updateRun({
    status: "paused_error",
    error: message,
    note: "Fix the problem, then retry the current page or start a new run.",
  });
}

function buildPreviews(texts: Record<string, string>): Record<string, string> {
  const previews: Record<string, string> = {};
  for (const [key, text] of Object.entries(texts)) {
    if (!text) continue;
    previews[key] = text;
  }
  return previews;
}

function targetCacheKey(target: TargetSpec): string {
  return target.description.trim() || target.name.trim() || target.id;
}

async function cachePageOutcome(url: string, status: "matched" | "skipped", title?: string): Promise<void> {
  try {
    await putCachedLink({ url, status, title });
  } catch (error) {
    logActivity({
      level: "warning",
      kind: "link-cache",
      message: "Could not update the link cache.",
      detail: error instanceof Error ? error.message : String(error),
    });
  }
}

function summarizeChecks(
  checks: Check[],
  results: Record<string, CheckResult>,
  expressions: LogicExpression[],
  evaluations: Record<string, LogicEvaluation>,
): string {
  const lines = checks.map((check) => {
    const result = results[check.id];
    if (!result) return `${check.label}: not run`;
    const probability =
      result.probability === undefined ? "—" : `${(result.probability * 100).toFixed(1)}%`;
    return `${check.label}: ${result.outcome} (${probability})${result.error ? ` — ${result.error}` : ""}`;
  });
  for (const expression of expressions) {
    const evaluation = evaluations[expression.id];
    if (!evaluation) continue;
    lines.push(
      `Expression “${expression.name}”: ${formatLogicValue(evaluation)} — ${evaluation.passed ? "pass" : "fail"}`,
    );
  }
  return lines.join("\n");
}

function addUsage(total: UsageTotals, usage: { input_tokens: number; output_tokens: number }): void {
  total.input += usage.input_tokens;
  total.output += usage.output_tokens;
}

function logUsage(usage: UsageTotals): void {
  if (usage.input === 0 && usage.output === 0) return;
  logActivity({
    level: "info",
    kind: "usage",
    message: `Jev usage for the run: ${usage.input.toLocaleString()} input tokens, ${usage.output.toLocaleString()} output tokens.`,
  });
}