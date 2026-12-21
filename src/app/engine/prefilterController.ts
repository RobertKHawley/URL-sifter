import { isJevError, JevClient, JevError } from "../../api/jev";
import { withResolvedQuestionContext } from "../../shared/context";
import { evaluateProbability, passesScreen } from "../../shared/decision";
import { evaluateFilterRule, isJevFilter } from "../../shared/filterRule";
import type { NoulAnswer } from "../../shared/jev";
import {
  allExpressionsPassed,
  compileLogicExpressions,
  enabledChecksPassed,
  evaluateCompiledLogicExpressions,
} from "../../shared/logic";
import type { LogicRefValue } from "../../shared/logic";
import { buildFilterQuestionPlan } from "../../shared/questions";
import type { CheckResult, LogicEvaluation, PrefilterResult } from "../../shared/types";
import { parseHttpUrl } from "../../shared/url";
import { prefilterSignature } from "../model/signatures";
import { hasPrefilterConditions } from "../model/status";
import { prefilterIssues } from "../model/validation";
import { logActivity } from "../state/activityLogStore";
import { useWorkspaceStore } from "../state/workspaceStore";
import { getApiKey } from "../storage/apiKey";
import { getCachedLink, putCachedLink } from "../storage/linkCache";

let activeController: AbortController | null = null;

export async function startPrefilter(): Promise<void> {
  if (activeController) return;

  const initial = useWorkspaceStore.getState();
  const initialIssues = prefilterIssues({ ...initial });
  if (!initial.dataset || initial.urlColumnIndex === null) {
    logActivity({ level: "error", kind: "prefilter", message: "Choose a dataset and URL column first." });
    return;
  }
  if (initialIssues.length > 0) {
    logActivity({
      level: "error",
      kind: "prefilter",
      message: "Fix the pre-screen configuration before running.",
      detail: initialIssues.join("\n"),
    });
    return;
  }

  if (!hasPrefilterConditions(initial)) {
    const store = useWorkspaceStore.getState();
    store.startPrefilter(initial.dataset.rows.length, prefilterSignature(initial));
    for (let index = 0; index < initial.dataset.rows.length; index += 1) {
      store.setPrefilterRow(index, { status: "passed", checks: {} });
    }
    store.finishPrefilter("done");
    logActivity({
      level: "info",
      kind: "prefilter",
      message: "No pre-screen conditions; rows were passed through without row validation.",
    });
    return;
  }

  const needsJev = initial.filters.some(isJevFilter);
  let apiKey: string | null = null;
  if (needsJev) {
    try {
      apiKey = await getApiKey();
    } catch (error) {
      useWorkspaceStore.getState().finishPrefilter(
        "error",
        error instanceof Error ? error.message : "Could not unlock the API key.",
      );
      logActivity({
        level: "error",
        kind: "prefilter",
        message: "Could not unlock the stored API key.",
        detail: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    if (!apiKey) {
      useWorkspaceStore.getState().finishPrefilter("error", "Add your TypeSafe API key in Settings.");
      return;
    }
  }

  const dataset = initial.dataset;
  const rows = dataset.rows;
  const columns = dataset.columns;
  const urlColumnIndex = initial.urlColumnIndex;
  const filters = initial.filters.map((filter) =>
    withResolvedQuestionContext({ ...filter }, initial.contexts ?? []),
  );
  const jevFilters = filters.filter(isJevFilter);
  const settings = { ...initial.settings };
  const prefilterExpressions = initial.prefilterExpressions.map((expression) => ({
    ...expression,
  }));
  const expressionPrograms = compileLogicExpressions(
    prefilterExpressions,
    filters.map((filter) => filter.ref),
  );
  const reuseCachedLinks = initial.reuseCachedLinks;
  const signature = prefilterSignature(initial);
  const controller = new AbortController();
  activeController = controller;

  useWorkspaceStore.getState().startPrefilter(rows.length, signature);
  logActivity({
    level: "info",
    kind: "prefilter",
    message: `Pre-screening ${rows.length} rows${filters.length > 0 ? ` with ${filters.length} filter${filters.length === 1 ? "" : "s"}` : " for URL validity"}.`,
  });
  let cacheHits = 0;

  const client =
    needsJev && apiKey
      ? new JevClient({ apiKey, baseUrl: settings.baseUrl, model: settings.model })
      : null;
  const seenUrls = new Set<string>();
  let sampleRequestLogged = false;

  try {
    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      if (controller.signal.aborted) throw new JevError("aborted", "Pre-screening was paused.");
      const row = rows[rowIndex] ?? [];
      const urlValue = row[urlColumnIndex] ?? "";
      const parsed = parseHttpUrl(urlValue);

      if (!urlValue.trim()) {
        commitRow(rowIndex, { status: "no_url", checks: {} });
        continue;
      }
      if (!parsed) {
        commitRow(rowIndex, {
          status: "invalid_url",
          checks: {},
          error: "The URL column value is not an http(s) URL.",
        });
        continue;
      }
      if (initial.dedupeUrls && seenUrls.has(parsed.normalized)) {
        commitRow(rowIndex, {
          status: "duplicate_url",
          checks: {},
          error: "This normalized URL already appears in an earlier row.",
        });
        continue;
      }
      seenUrls.add(parsed.normalized);

      if (reuseCachedLinks) {
        const cached = await getCachedLink(parsed.normalized).catch(() => null);
        if (cached) {
          cacheHits += 1;
          useWorkspaceStore.getState().setCachedLink(rowIndex, {
            status: cached.status,
            cachedAt: cached.checkedAt,
          });
          if (cached.status === "filtered") {
            commitRow(rowIndex, {
              status: "filtered",
              checks: {},
              cached: "filtered",
              note: "Reused a cached filtered outcome; filters and page checks were not run again.",
            });
            continue;
          }
          commitRow(rowIndex, {
            status: "passed",
            checks: {},
            cached: cached.status,
            note: `Reused a cached ${cached.status} outcome for this link.`,
          });
          continue;
        }
      }

      const checks: Record<string, CheckResult> = {};
      for (const filter of filters) {
        if (!isJevFilter(filter)) {
          checks[filter.id] = evaluateFilterRule(filter, row, columns);
        }
      }

      let sampleResult: { request: unknown; response: unknown } | null = null;
      if (jevFilters.length > 0) {
        if (!client) throw new JevError("config", "TypeSafe is not configured.");
        const plan = buildFilterQuestionPlan(jevFilters, columns, row);
        const result = await client.ask(plan.state, plan.questions, controller.signal);
        for (const [key, filter] of Object.entries(plan.keyToFilter)) {
          const answer = result.response.answers[key] as NoulAnswer | undefined;
          if (!answer || answer.type !== "noul") {
            throw new JevError(
              "invalid_response",
              `TypeSafe did not return a probability for filter “${filter.label}”.`,
            );
          }
          checks[filter.id] = evaluateProbability(answer.noul, filter);
        }
        sampleResult = { request: result.request, response: result.response };
      }

      const refValues: LogicRefValue[] = filters.map((filter) => {
        const check = checks[filter.id];
        if (!isJevFilter(filter)) {
          return {
            ref: filter.ref,
            score: check?.probability ?? 0,
            passed: check?.outcome === "pass",
            enabled: true,
          };
        }
        const enabled = filter.thresholdsEnabled !== false;
        return {
          ref: filter.ref,
          score: check?.probability ?? 0,
          passed: enabled && check ? passesScreen(check.outcome, settings.onUncertain) : false,
          enabled,
        };
      });
      let evaluations: Record<string, LogicEvaluation>;
      try {
        evaluations = evaluateCompiledLogicExpressions(expressionPrograms, refValues);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Expression evaluation failed.";
        commitRow(rowIndex, {
          status: "filtered",
          checks,
          error: `Expression error: ${message}`,
        });
        continue;
      }
      const filtersPassed = enabledChecksPassed(refValues);
      const expressionsPassed = allExpressionsPassed(prefilterExpressions, evaluations);
      const passed = filtersPassed && expressionsPassed;
      commitRow(rowIndex, {
        status: passed ? "passed" : "filtered",
        checks,
        rules: evaluations,
      });
      if (!passed) {
        await putCachedLink({
          url: parsed.normalized,
          status: "filtered",
        }).catch(() => undefined);
      }

      if (sampleResult && !sampleRequestLogged) {
        sampleRequestLogged = true;
        logActivity({
          level: "info",
          kind: "prefilter-sample",
          message: "Sample row-filter request and response.",
          request: sampleResult.request,
          response: sampleResult.response,
        });
      }
    }

    useWorkspaceStore.getState().finishPrefilter("done");
    const passed = useWorkspaceStore
      .getState()
      .rows.filter((rowState) => rowState.prefilter?.status === "passed").length;
    if (cacheHits > 0) {
      logActivity({
        level: "info",
        kind: "link-cache",
        message: `Reused ${cacheHits} cached link outcome${cacheHits === 1 ? "" : "s"}.`,
      });
    }
    logActivity({
      level: "success",
      kind: "prefilter",
      message: `Pre-screening finished: ${passed} of ${rows.length} rows passed.`,
    });
  } catch (error) {
    if (isAbort(error)) {
      useWorkspaceStore.getState().finishPrefilter("cancelled");
      logActivity({ level: "warning", kind: "prefilter", message: "Pre-screening paused." });
    } else {
      const message = error instanceof Error ? error.message : "Pre-screening failed.";
      useWorkspaceStore.getState().finishPrefilter("error", message);
      logActivity({
        level: "error",
        kind: "prefilter",
        message,
        detail: isJevError(error) && error.detail ? JSON.stringify(error.detail) : undefined,
      });
    }
  } finally {
    if (activeController === controller) activeController = null;
  }
}

export function cancelPrefilter(): void {
  activeController?.abort();
}

function commitRow(index: number, result: PrefilterResult): void {
  useWorkspaceStore.getState().setPrefilterRow(index, result);
}

function isAbort(error: unknown): boolean {
  return (
    (error instanceof JevError && error.code === "aborted") ||
    (error instanceof DOMException && error.name === "AbortError")
  );
}

export function isPrefilterRunning(): boolean {
  return activeController !== null;
}
