import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../shared/constants";
import type { PresetConfig } from "../../shared/types";
import { buildAiConfigurationPrompt } from "./aiConfigPrompt";

function makeConfig(): PresetConfig {
  return {
    urlColumnIndex: null,
    urlColumnName: "URL",
    dedupeUrls: true,
    filters: [
      {
        id: "filter_1",
        ref: "f1",
        label: "Current filter",
        columnIndex: -1,
        columnName: "Category",
        question: "Is this row relevant?",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
      },
    ],
    targets: [
      {
        id: "target_1",
        name: "Current target",
        description: "The current target description.",
      },
    ],
    checks: [
      {
        id: "check_1",
        ref: "c1",
        label: "Current check",
        targetId: "target_1",
        question: "Does this page match?",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
      },
    ],
    settings: {
      delayMs: DEFAULT_SETTINGS.delayMs,
      settleMs: DEFAULT_SETTINGS.settleMs,
      maxTextChars: DEFAULT_SETTINGS.maxTextChars,
      onUncertain: "skip",
      pauseOnMatch: true,
      selectorMode: "manual",
    },
    prefilterExpressions: [],
    pageExpressions: [],
    reuseCachedLinks: false,
  };
}

describe("AI configuration prompt", () => {
  it("contains the schema, current configuration, request, and copy instructions", () => {
    const prompt = buildAiConfigurationPrompt(
      makeConfig(),
      "Create a brand-new configuration for finding in-stock product pages.",
    );

    expect(prompt).toContain("single fenced");
    expect(prompt).toContain("copy button");
    expect(prompt).toContain("Presets → Import configuration");
    expect(prompt).toContain("paste it into URL Sifter");
    expect(prompt).toContain("Current filter");
    expect(prompt).toContain("Current target");
    expect(prompt).toContain("prefilterExpressions");
    expect(prompt).toContain("pageExpressions");
    expect(prompt).toContain("columnName");
    expect(prompt).toContain('"context"');
    expect(prompt).toContain('"contexts"');
    expect(prompt).toContain('"contextMode"');
    expect(prompt).toContain('"automatic-first"');
    expect(prompt).toContain("manual-first");
    expect(prompt).toContain(
      "Create a brand-new configuration for finding in-stock product pages.",
    );
    expect(prompt).not.toContain("sourceText");
  });

  it("includes a placeholder when the description is empty", () => {
    const prompt = buildAiConfigurationPrompt(makeConfig(), "   ");
    expect(prompt).toContain("[Describe what you want");
    expect(prompt).toContain("Include column names, row filters");
  });

  it("tells the assistant to use one complete code block", () => {
    const prompt = buildAiConfigurationPrompt(makeConfig(), "Edit the current configuration.");
    expect(prompt).toContain("Return one complete configuration object");
    expect(prompt).toContain("Do not split it across multiple blocks");
    expect(prompt).toContain("artifact-only response");
  });

  it("offers a new-configuration prompt that starts from an empty state", () => {
    const prompt = buildAiConfigurationPrompt(
      makeConfig(),
      "Build a fresh configuration.",
      "new",
    );
    expect(prompt).toContain("Starting configuration (empty)");
    expect(prompt).toContain("brand-new complete configuration");
    expect(prompt).not.toContain("Current filter");
    expect(prompt).not.toContain("Current target");
    expect(prompt).toContain("Build a fresh configuration.");
  });
});
