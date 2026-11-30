import type { ContextEntry, ContextMode, QuestionContext } from "./types";

export function contextModeOf(item: QuestionContext): ContextMode {
  if (item.contextMode === "none" || item.contextMode === "custom" || item.contextMode === "saved") {
    return item.contextMode;
  }
  if ((item.contextIds?.length ?? 0) > 0) return "saved";
  if (item.context?.trim()) return "custom";
  return "none";
}

export function selectedContextIds(item: QuestionContext): string[] {
  if (contextModeOf(item) !== "saved") return [];
  return [
    ...new Set(
      (item.contextIds ?? [])
        .filter((id) => typeof id === "string" && id.trim())
        .map((id) => id.trim()),
    ),
  ];
}

/**
 * Resolve the context that is actually sent with one question.
 *
 * Custom text is used as typed. Saved mode combines every selected library
 * entry in selection order, separated by a blank line.
 */
export function effectiveQuestionContext(
  item: QuestionContext,
  contexts: ContextEntry[],
): string {
  const mode = contextModeOf(item);
  if (mode === "custom") return item.context?.trim() ?? "";
  if (mode !== "saved") return "";

  const byId = new Map(contexts.map((entry) => [entry.id, entry]));
  return selectedContextIds(item)
    .map((id) => byId.get(id)?.text.trim() ?? "")
    .filter(Boolean)
    .join("\n\n");
}

/** Clone a question with its resolved context in the legacy `context` field. */
export function withResolvedQuestionContext<T extends QuestionContext>(
  item: T,
  contexts: ContextEntry[],
): T & { context: string } {
  return { ...item, context: effectiveQuestionContext(item, contexts) };
}
