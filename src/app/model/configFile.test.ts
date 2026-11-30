import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../shared/constants";
import { compileLogic } from "../../shared/logic";
import type { WorkspaceData } from "../../shared/types";
import {
  configFileName,
  configFromWorkspace,
  parseConfigFile,
  serializeConfigFile,
} from "./configFile";

function makeWorkspace(): WorkspaceData {
  return {
    sourceText: "Name\tCategory\tURL\nAurora\tAudio\thttps://example.com/1",
    dataset: {
      columns: ["Name", "Category", "URL"],
      rows: [["Aurora", "Audio", "https://example.com/1"]],
    },
    urlColumnIndex: 2,
    dedupeUrls: true,
    filters: [
      {
        id: "f1",
        ref: "f1",
        label: "Audio",
        columnIndex: 1,
        question: "Is this an audio product?",
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
      },
    ],
    targets: [
      {
        id: "t1",
        name: "Manual",
        description: "The main content area.",
      },
    ],
    checks: [],
    contexts: [],
    prefilterExpressions: [],
    pageExpressions: [],
    reuseCachedLinks: false,
    settings: { ...DEFAULT_SETTINGS },
    rows: [{}],
    prefilter: { status: "idle", completed: 0, total: 0 },
    run: { status: "idle", queue: [], index: 0 },
    activeStep: "data",
  };
}

describe("portable configuration files", () => {
  it("captures column names instead of relying on dataset positions", () => {
    const config = configFromWorkspace(makeWorkspace());
    expect(config.urlColumnName).toBe("URL");
    expect(config.filters[0]?.columnName).toBe("Category");

    const text = serializeConfigFile("Audio config", config);
    expect(text).not.toContain("sourceText");
    expect(text).not.toContain('"rows"');
    const parsed = parseConfigFile(text);
    expect(parsed.name).toBe("Audio config");
    expect(parsed.config.urlColumnName).toBe("URL");
    expect(parsed.config.filters[0]?.columnName).toBe("Category");
  });

  it("accepts JSON wrapped in a markdown code fence", () => {
    const config = configFromWorkspace(makeWorkspace());
    const fenced = `\`\`\`json\n${serializeConfigFile("Fenced config", config)}\n\`\`\``;
    const parsed = parseConfigFile(fenced);
    expect(parsed.name).toBe("Fenced config");
    expect(parsed.config.filters[0]?.columnName).toBe("Category");
  });

  it("rejects files that are not URL Sifter configuration exports", () => {
    expect(() => parseConfigFile("not json")).toThrow("valid JSON");
    expect(() =>
      parseConfigFile(JSON.stringify({ app: "other", kind: "configuration", version: 1 })),
    ).toThrow("not a URL Sifter configuration");
    expect(() =>
      parseConfigFile(
        JSON.stringify({ app: "url-sifter", kind: "configuration", version: 99, config: {} }),
      ),
    ).toThrow("not supported");
  });

  it("normalizes missing optional values", () => {
    const parsed = parseConfigFile(
      JSON.stringify({
        app: "url-sifter",
        kind: "configuration",
        version: 1,
        name: "Partial",
        config: {
          filters: [],
          targets: [],
          checks: [],
          settings: {},
        },
      }),
    );
    expect(parsed.config.dedupeUrls).toBe(true);
    expect(parsed.config.reuseCachedLinks).toBe(false);
    expect(parsed.config.settings).toEqual({
      delayMs: DEFAULT_SETTINGS.delayMs,
      settleMs: DEFAULT_SETTINGS.settleMs,
      maxTextChars: DEFAULT_SETTINGS.maxTextChars,
      onUncertain: "skip",
      pauseOnMatch: DEFAULT_SETTINGS.pauseOnMatch,
      selectorMode: "automatic-first",
    });
  });

  it("round-trips saved contexts and per-question context modes", () => {
    const workspace = makeWorkspace();
    workspace.contexts = [
      {
        id: "ctx_policy",
        name: "Policy",
        text: "Only include offers that are currently available.",
        createdAt: 1,
        updatedAt: 2,
      },
    ];
    workspace.filters[0] = {
      ...workspace.filters[0]!,
      contextMode: "saved",
      contextIds: ["ctx_policy"],
    };

    const parsed = parseConfigFile(
      serializeConfigFile("Context config", configFromWorkspace(workspace)),
    );
    expect(parsed.config.contexts).toEqual(workspace.contexts);
    expect(parsed.config.filters[0]).toMatchObject({
      contextMode: "saved",
      contextIds: ["ctx_policy"],
    });
  });

  it("treats legacy context text as custom context", () => {
    const parsed = parseConfigFile(
      JSON.stringify({
        app: "url-sifter",
        kind: "configuration",
        version: 1,
        name: "Legacy context",
        config: {
          filters: [
            {
              id: "f1",
              ref: "f1",
              label: "Legacy",
              question: "Is this relevant?",
              context: "Compare against this reference.",
              yesThreshold: 0.7,
              noThreshold: 0.3,
            },
          ],
          targets: [],
          checks: [],
          settings: {},
        },
      }),
    );
    expect(parsed.config.filters[0]).toMatchObject({
      contextMode: "custom",
      context: "Compare against this reference.",
    });
  });

  it("round-trips local numeric, text, and category filters", () => {
    const workspace = makeWorkspace();
    workspace.filters = [
      {
        ...workspace.filters[0]!,
        id: "f1",
        label: "Price",
        kind: "number",
        columnIndex: 2,
        columnName: "Price",
        numberOperator: "between",
        numberValue: "10",
        numberValue2: "20",
      },
      {
        ...workspace.filters[0]!,
        id: "f2",
        ref: "f2",
        label: "Text",
        kind: "text",
        textOperator: "starts_with",
        textValue: "Aur",
        textCaseSensitive: true,
      },
      {
        ...workspace.filters[0]!,
        id: "f3",
        ref: "f3",
        label: "Category",
        kind: "category",
        categoryMode: "exclude",
        categoryValues: ["Audio", "Lighting"],
      },
    ];

    const parsed = parseConfigFile(
      serializeConfigFile("Rule config", configFromWorkspace(workspace)),
    );
    expect(parsed.config.filters[0]).toMatchObject({
      kind: "number",
      numberOperator: "between",
      numberValue2: "20",
    });
    expect(parsed.config.filters[1]).toMatchObject({
      kind: "text",
      textOperator: "starts_with",
      textCaseSensitive: true,
    });
    expect(parsed.config.filters[2]).toMatchObject({
      kind: "category",
      categoryMode: "exclude",
      categoryValues: ["Audio", "Lighting"],
    });
  });

  it("builds a stable download name without repeating the app name", () => {
    expect(configFileName("Product pages / In stock")).toBe(
      "url-sifter-product-pages-in-stock.json",
    );
    expect(configFileName("URL Sifter configuration")).toBe(
      "url-sifter-configuration.json",
    );
  });

  it("loads the bundled ghost job detection configuration", () => {
    const text = readFileSync(
      resolve(process.cwd(), "configs/ghost-job-detection.json"),
      "utf8",
    );
    const parsed = parseConfigFile(text);
    expect(parsed.name).toBe("Ghost job detection");
    expect(parsed.config.filters).toEqual([]);
    expect(parsed.config.targets).toHaveLength(1);
    expect(parsed.config.checks).toHaveLength(8);
    expect(parsed.config.checks.every((check) => check.thresholdsEnabled === false)).toBe(
      true,
    );
    expect(parsed.config.pageExpressions).toHaveLength(1);
    const expression = parsed.config.pageExpressions![0]!;
    expect(expression.name).toBe("Ghost risk score");
    expect(() =>
      compileLogic(expression.expression, parsed.config.checks.map((check) => check.ref)),
    ).not.toThrow();
  });
});
