import browser from "webextension-polyfill";
import { isJevError, JevClient, JevError, sleep } from "../../api/jev";
import { MAX_PREVIEW_CHARS } from "../../shared/constants";
import { evaluateProbability, passesScreen } from "../../shared/decision";
import type { NoulAnswer } from "../../shared/jev";
import {
  compileLogic,
  enabledChecksPassed,
  evaluateCompiledLogic,
  formatLogicValue,
} from "../../shared/logic";
import { buildCheckQuestionPlan } from "../../shared/questions";
import type {
  Check,
  CheckResult,
  FullTextExtraction,
  LogicEvaluation,
  PageResult,
  PreparedPage,
  Settings,
  TargetExtraction,
  TargetSpec,
} from "../../shared/types";
import { runSignature } from "../model/signatures";
import { queueFromPrefilter } from "../model/status";
import { screeningIssues } from "../model/validation";
import { logActivity } from "../state/activityLogStore";
import { useWorkspaceStore } from "../state/workspaceStore";
import { getApiKey } from "../storage/apiKey";
import { putCachedLink } from "../storage/linkCache";
import {
  deleteCachedSelector,
  getCachedSelector,
  putCachedSelector,
} from "../storage/selectorCache";
import {
  activateTab,
  ensureRunnerTab,
  extractAllInTab,
  extractSelectorsInTab,
  navigateAndWait,
  preparePageInTab,
} from "./contentBridge";
import { resolveSelectorsWithJev } from "./selectorResolver";

type ActiveIntent = "pause" | "stop" | "tab_closed" | null;

interface UsageTotals {
  input: number;
  output: number;
}

interface PageExtractionOutcome {
  texts: Record<string, string>;
  extractions: Record<string, TargetExtraction>;
  pageExtraction?: FullTextExtraction;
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
    useWorkspaceStore.getState().preparePageRun(queue, signature);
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
    if (data.run.status !== "paused_match" && data.run.status !== "paused_user") return;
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
  if (!page || page.status !== "matched") return;

  state.updatePageRow(rowIndex, (current) => ({
    ...current,
    status: "skipped",
    manualSkip: true,
    note: [current.note, "Skipped manually after review."].filter(Boolean).join(" "),
  }));
  let cacheUpdated = false;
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
  if (cacheUpdated) {
    state.setCachedLink(rowIndex, { status: "skipped", cachedAt: Date.now() });
  }
  logActivity({
    level: "info",
    kind: "skip",
    message: `Row ${rowIndex + 1} was skipped manually.`,
    detail: page.pageTitle || page.visitedUrl,
  });

  const current = useWorkspaceStore.getState();
  if (current.run.status === "paused_match" && current.run.lastMatchRow === rowIndex) {
    current.updateRun({
      status: "paused_user",
      note: "Match skipped manually. Continuing the queue.",
      lastMatchRow: undefined,
    });
  }
  if (options.continueRun) {
    await continueScreening();
  }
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
  const settings: Settings = { ...snapshot.settings };
  const pageRule = { ...snapshot.pageRule };
  const reuseCachedLinks = snapshot.reuseCachedLinks;
  const ruleProgram = compileLogic(
    pageRule.expression,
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
        await navigateAndWait(tabId, url, controller.signal);
        await sleep(settings.settleMs, controller.signal);
        const prepared = await preparePageInTab(tabId, controller.signal);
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

        const extraction = await extractPageContent({
          client,
          tabId,
          prepared,
          targets,
          checks,
          settings,
          signal: controller.signal,
          usage,
        });

        if (!Object.values(extraction.texts).some((text) => text.trim().length > 0)) {
          throw new Error("No visible text was found for this page's targets.");
        }

        const checkResults = await runPageChecks({
          client,
          prepared,
          checks,
          targets,
          texts: extraction.texts,
          settings,
          signal: controller.signal,
          usage,
        });

        const finishedAt = Date.now();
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
          finishedAt,
        };

        const checkError = checks.find((check) => checkResults[check.id]?.outcome === "error");
        if (checkError) {
          const message = checkResults[checkError.id]?.error ?? "A page check could not run.";
          store.setPageRow(rowIndex, {
            ...pageBase,
            status: "error",
            error: message,
            note: extractionNote || undefined,
          });
          index += 1;
          pagesVisited += 1;
          store.updateRun({ index });
          logActivity({
            level: "warning",
            kind: "page",
            message: `Skipped ${prepared.title || prepared.url}: ${message}`,
          });
          continue;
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
        const pageEvaluation = evaluateCompiledLogic(
          ruleProgram,
          refValues,
          pageRule.scoreThreshold,
        );
        const checksPassed = enabledChecksPassed(refValues);
        const pagePassed = checksPassed && pageEvaluation.passed;
        const passNote = pageRule.expression.trim()
          ? `All enabled page checks passed; pass rule returned ${formatLogicValue(pageEvaluation)}.`
          : "All enabled page checks passed.";

        if (pagePassed) {
          store.setPageRow(rowIndex, {
            ...pageBase,
            rule: pageEvaluation,
            status: "matched",
            note: [extractionNote, passNote].filter(Boolean).join(" "),
          });
          await cachePageOutcome(prepared.url, "matched", prepared.title);
          index += 1;
          pagesVisited += 1;
          logActivity({
            level: "success",
            kind: "match",
            message: `Match on row ${rowIndex + 1}: ${prepared.title || prepared.url}`,
            detail: summarizeChecks(checks, checkResults, pageEvaluation, pageRule.scoreThreshold),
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

        const failing = checks
          .filter((check) => {
            if (check.thresholdsEnabled === false) return false;
            const result = checkResults[check.id];
            return !result || !passesScreen(result.outcome, settings.onUncertain);
          })
          .map((check) => check.label);
        const failureParts: string[] = [];
        if (failing.length) failureParts.push(`Failed: ${failing.join(", ")}.`);
        if (pageRule.expression.trim() && !pageEvaluation.passed) {
          failureParts.push(
            pageEvaluation.kind === "score"
              ? `Pass rule score ${formatLogicValue(pageEvaluation)} did not reach ${pageEvaluation.threshold}.`
              : "The pass rule returned false.",
          );
        }
        const failureText = failureParts.join(" ");
        store.setPageRow(rowIndex, {
          ...pageBase,
          rule: pageEvaluation,
          status: "skipped",
          note: [extractionNote, failureText].filter(Boolean).join(" "),
        });
        await cachePageOutcome(prepared.url, "skipped", prepared.title);
        index += 1;
        pagesVisited += 1;
        store.updateRun({ index });
        logActivity({
          level: "info",
          kind: "skip",
          message: `Skipped row ${rowIndex + 1}: ${failing.join(", ") || "the pass rule did not pass"}.`,
          detail: summarizeChecks(checks, checkResults, pageEvaluation, pageRule.scoreThreshold),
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
}): Promise<PageExtractionOutcome> {
  const { client, tabId, prepared, targets, checks, settings, signal, usage } = input;
  const texts: Record<string, string> = {};
  const extractions: Record<string, TargetExtraction> = {};
  let pageExtraction: FullTextExtraction | undefined;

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

  const cachedTargets: Array<{ target: TargetSpec; selector: string }> = [];
  for (const target of targets) {
    const cached = await getCachedSelector(prepared.host, prepared.fingerprint, target.description);
    if (cached) cachedTargets.push({ target, selector: cached.selector });
  }

  if (cachedTargets.length > 0) {
    const selectors = [...new Set(cachedTargets.map((item) => item.selector))];
    const { extractions: results } = await extractSelectorsInTab(
      tabId,
      selectors,
      settings.maxTextChars,
      signal,
    );
    const bySelector = new Map(results.map((result) => [result.selector, result]));
    for (const item of cachedTargets) {
      const result = bySelector.get(item.selector);
      if (result && result.text.trim().length > 0 && !result.error) {
        texts[item.target.id] = result.text;
        extractions[item.target.id] = {
          source: "cache",
          selector: item.selector,
          chars: result.chars,
          truncated: result.truncated,
          fingerprint: prepared.fingerprint,
          selectorMatches: result.matches,
        };
      } else {
        await deleteCachedSelector(prepared.host, prepared.fingerprint, item.target.description);
        logActivity({
          level: "warning",
          kind: "selector-cache",
          message: `Cached selector for “${item.target.name}” did not yield text; resolving again.`,
          detail: result?.error,
        });
      }
    }
  }

  const unresolved = targets.filter((target) => !texts[target.id]);
  if (unresolved.length > 0 && prepared.candidates.length > 0) {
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
      message: `Jev resolved ${unresolved.length} page target${unresolved.length === 1 ? "" : "s"} on a new page structure.`,
      detail: Object.entries(resolution.resolutions)
        .map(
          ([, item]) =>
            `${item.targetId}: ${item.status} (exists ${formatPercent(item.existsProbability)}, choice ${formatPercent(item.choiceProbability)})`,
        )
        .join("\n"),
      request: resolution.request,
      response: resolution.response,
    });

    const selectorList = [
      ...new Set(
        Object.values(resolution.resolutions).flatMap((item) => item.selectorCandidates),
      ),
    ].slice(0, 20);

    if (selectorList.length > 0) {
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
          texts[target.id] = result.text;
          extractions[target.id] = {
            source: "ai",
            selector,
            chars: result.chars,
            truncated: result.truncated,
            fingerprint: prepared.fingerprint,
            selectorMatches: result.matches,
            existsProbability: resolved.existsProbability,
            choiceProbability: resolved.choiceProbability,
            note: resolved.note,
          };
          await putCachedSelector({
            host: prepared.host,
            fingerprint: prepared.fingerprint,
            targetDescription: target.description,
            selector,
          });
          break;
        }
      }
    }
  }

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
        note: "Jev could not resolve a reliable selector, so the full page text was used for this target.",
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
  texts: Record<string, string>;
  settings: Settings;
  signal: AbortSignal;
  usage: UsageTotals;
}): Promise<Record<string, CheckResult>> {
  const { client, prepared, checks, targets, texts, signal, usage } = input;
  const results: Record<string, CheckResult> = {};
  const groups = new Map<string, Check[]>();

  for (const check of checks) {
    const key = texts[check.targetId] !== undefined ? check.targetId : "page";
    const group = groups.get(key) ?? [];
    group.push(check);
    groups.set(key, group);
  }

  const groupTasks = [...groups.entries()].map(async ([targetKey, groupChecks]) => {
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
      detail: "Checks for different target contexts run in parallel.",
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
  const groupsList = [...groups.values()];
  settled.forEach((outcome, groupIndex) => {
    if (outcome.status === "fulfilled") return;
    if (isJevError(outcome.reason)) throw outcome.reason;
    const message =
      outcome.reason instanceof Error ? outcome.reason.message : "A page check request failed.";
    for (const check of groupsList[groupIndex] ?? []) {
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
    previews[key] = text.slice(0, MAX_PREVIEW_CHARS);
  }
  return previews;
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
  evaluation?: LogicEvaluation,
  threshold?: number,
): string {
  const lines = checks.map((check) => {
    const result = results[check.id];
    if (!result) return `${check.label}: not run`;
    const probability =
      result.probability === undefined ? "—" : `${(result.probability * 100).toFixed(1)}%`;
    return `${check.label}: ${result.outcome} (${probability})${result.error ? ` — ${result.error}` : ""}`;
  });
  if (evaluation) {
    lines.push(
      `Pass rule: ${formatLogicValue(evaluation)}${threshold !== undefined && evaluation.kind === "score" ? ` (threshold ${threshold})` : ""} — ${evaluation.passed ? "pass" : "fail"}`,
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

function formatPercent(value: number | undefined): string {
  return value === undefined ? "—" : `${(value * 100).toFixed(0)}%`;
}
