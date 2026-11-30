import { hashString, sourceTextHash, stableStringify } from "../../shared/hash";
import type { WorkspaceData } from "../../shared/types";

export function prefilterSignature(data: WorkspaceData): string {
  return hashString(
    stableStringify({
      source: sourceTextHash(data.sourceText),
      urlColumnIndex: data.urlColumnIndex,
      dedupeUrls: data.dedupeUrls,
      filters: data.filters,
      contexts: data.contexts.map((entry) => ({
        id: entry.id,
        name: entry.name,
        updatedAt: entry.updatedAt,
        textHash: hashString(entry.text),
      })),
      prefilterExpressions: data.prefilterExpressions,
      reuseCachedLinks: data.reuseCachedLinks,
      model: data.settings.model,
      baseUrl: data.settings.baseUrl,
      onUncertain: data.settings.onUncertain,
    }),
  );
}

export function runSignature(data: WorkspaceData): string {
  return hashString(
    stableStringify({
      prefilter: prefilterSignature(data),
      targets: data.targets,
      checks: data.checks,
      pageExpressions: data.pageExpressions,
      reuseCachedLinks: data.reuseCachedLinks,
      model: data.settings.model,
      baseUrl: data.settings.baseUrl,
      maxTextChars: data.settings.maxTextChars,
      onUncertain: data.settings.onUncertain,
      selectorMode: data.settings.selectorMode,
    }),
  );
}

export function prefilterIsStale(data: WorkspaceData): boolean {
  return (
    data.prefilter.status === "done" &&
    data.prefilter.configSignature !== undefined &&
    data.prefilter.configSignature !== prefilterSignature(data)
  );
}

export function runIsStale(data: WorkspaceData): boolean {
  return (
    data.run.status !== "idle" &&
    data.run.configSignature !== undefined &&
    data.run.configSignature !== runSignature(data)
  );
}
