import { describe, expect, it } from "vitest";
import {
  contextModeOf,
  effectiveQuestionContext,
  selectedContextIds,
  withResolvedQuestionContext,
} from "./context";
import type { ContextEntry } from "./types";

const contexts: ContextEntry[] = [
  {
    id: "ctx_1",
    name: "Policy",
    text: "Only currently available offers.",
    createdAt: 1,
    updatedAt: 1,
  },
  {
    id: "ctx_2",
    name: "Tone",
    text: "Prefer concise factual language.",
    createdAt: 2,
    updatedAt: 2,
  },
];

describe("question context", () => {
  it("defaults to no context", () => {
    expect(contextModeOf({})).toBe("none");
    expect(effectiveQuestionContext({}, contexts)).toBe("");
  });

  it("reads legacy context text as custom mode", () => {
    expect(contextModeOf({ context: "Legacy reference" })).toBe("custom");
    expect(effectiveQuestionContext({ context: "Legacy reference" }, contexts)).toBe(
      "Legacy reference",
    );
  });

  it("combines multiple selected library entries", () => {
    const item = {
      contextMode: "saved" as const,
      contextIds: ["ctx_2", "ctx_1", "missing"],
    };
    expect(selectedContextIds(item)).toEqual(["ctx_2", "ctx_1", "missing"]);
    expect(effectiveQuestionContext(item, contexts)).toBe(
      "Prefer concise factual language.\n\nOnly currently available offers.",
    );
  });

  it("resolves context into the legacy field used by question builders", () => {
    const resolved = withResolvedQuestionContext(
      { id: "c1", contextMode: "saved" as const, contextIds: ["ctx_1"] },
      contexts,
    );
    expect(resolved.context).toBe("Only currently available offers.");
  });
});
