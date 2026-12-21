import { DEFAULT_SETTINGS } from "../../shared/constants";
import type { PresetConfig } from "../../shared/types";
import { buildConfigFile } from "./configFile";

export type AiPromptMode = "edit" | "new";

export function emptyPresetConfig(): PresetConfig {
  return {
    urlColumnIndex: null,
    urlColumnName: null,
    dedupeUrls: true,
    filters: [],
    targets: [],
    checks: [],
    contexts: [],
    settings: {
      delayMs: DEFAULT_SETTINGS.delayMs,
      settleMs: DEFAULT_SETTINGS.settleMs,
      maxTextChars: DEFAULT_SETTINGS.maxTextChars,
      onUncertain: DEFAULT_SETTINGS.onUncertain,
      pauseOnMatch: DEFAULT_SETTINGS.pauseOnMatch,
      selectorMode: DEFAULT_SETTINGS.selectorMode,
    },
    prefilterExpressions: [],
    pageExpressions: [],
    reuseCachedLinks: false,
  };
}

const EXAMPLE_CONFIG = {
  app: "url-sifter",
  kind: "configuration",
  version: 1,
  name: "Example configuration",
  exportedAt: "2026-01-01T00:00:00.000Z",
  config: {
    urlColumnIndex: null,
    urlColumnName: "URL",
    dedupeUrls: true,
    filters: [
      {
        id: "filter_category",
        ref: "f1",
        label: "Category match",
        kind: "jev",
        columnIndex: -1,
        columnName: "Category",
        question: "Is this row in the target category?",
        contextMode: "none",
        context: "",
        contextIds: [],
        trueCriteria: "The category clearly matches the requested category.",
        falseCriteria: "The category clearly does not match the requested category.",
        yesThreshold: 0.7,
        noThreshold: 0.3,
        inverted: false,
        thresholdsEnabled: true,
      },
      {
        id: "filter_price",
        ref: "f2",
        label: "Price under 100",
        kind: "number",
        columnIndex: -1,
        columnName: "Price",
        question: "",
        contextMode: "none",
        context: "",
        contextIds: [],
        trueCriteria: "",
        falseCriteria: "",
        yesThreshold: 0.7,
        noThreshold: 0.3,
        inverted: false,
        thresholdsEnabled: true,
        numberOperator: "lt",
        numberValue: "100",
        numberValue2: "",
        textOperator: "contains",
        textValue: "",
        textCaseSensitive: false,
        categoryMode: "include",
        categoryValues: [],
      },
    ],
    targets: [
      {
        id: "target_main",
        name: "Main content",
        description:
          "The main content region described by the user, including the important details.",
      },
    ],
    checks: [
      {
        id: "check_relevant",
        ref: "c1",
        label: "Relevant page",
        targetId: "target_main",
        question: "Does this page match what the user wants to find?",
        contextMode: "saved",
        context: "",
        contextIds: ["context_policy"],
        trueCriteria: "The page clearly contains the requested subject.",
        falseCriteria: "The page clearly does not contain the requested subject.",
        yesThreshold: 0.7,
        noThreshold: 0.3,
        inverted: false,
        thresholdsEnabled: true,
      },
    ],
    contexts: [
      {
        id: "context_policy",
        name: "Review policy",
        text: "The page must describe a real, currently available offer.",
        createdAt: 1767225600000,
        updatedAt: 1767225600000,
      },
    ],
    settings: {
      delayMs: 1500,
      settleMs: 1000,
      maxTextChars: 24000,
      onUncertain: "skip",
      pauseOnMatch: true,
      selectorMode: "automatic-first",
    },
    prefilterExpressions: [
      {
        id: "prefilter_gate",
        name: "Category gate",
        expression: "f1 > 0.6",
      },
    ],
    pageExpressions: [
      {
        id: "page_gate",
        name: "Relevance gate",
        expression: "c1 > 0.6",
      },
    ],
    reuseCachedLinks: false,
  },
};

export function buildAiConfigurationPrompt(
  currentConfig: PresetConfig,
  request: string,
  mode: AiPromptMode = "edit",
): string {
  const description =
    request.trim() ||
    "[Describe what you want to find or change here. Include column names, row filters, page targets, checks, thresholds, or pass expressions if you know them.]";
  const sourceConfig = mode === "new" ? emptyPresetConfig() : currentConfig;
  const starting = buildConfigFile(
    mode === "new" ? "Starting configuration (empty)" : "Current configuration",
    sourceConfig,
  );
  const modeInstruction =
    mode === "new"
      ? "The starting configuration below is intentionally empty. Create a brand-new complete configuration from my request. Do not carry over filters, targets, checks, contexts, expressions, or settings from any other workspace."
      : "Use the current configuration below as the starting point because my request describes edits to it. Change only what my request asks for, and keep the rest intact.";

  return `You are configuring URL Sifter, a browser extension that screens tabular data with local row rules and by asking TypeSafe Jev yes/no questions about rows and extracted text from web pages. Produce a complete, valid URL Sifter configuration JSON file.

## My request

${description}

${modeInstruction}

## ${mode === "new" ? "Starting configuration (empty)" : "Current configuration"}

\`\`\`json
${JSON.stringify(starting, null, 2)}
\`\`\`

## Configuration schema and example

The top-level object is a portable configuration file. The \`config\` object contains the screening configuration. This is a complete example; replace the values with ones that satisfy my request.

\`\`\`json
${JSON.stringify(EXAMPLE_CONFIG, null, 2)}
\`\`\`

Field rules:

- Top level: \`app\` must be \`"url-sifter"\`, \`kind\` must be \`"configuration"\`, \`version\` must be \`1\`. Include \`name\`, \`exportedAt\`, and \`config\`. Do not include dataset rows, source text, results, API keys, base URLs, or model settings.
- \`urlColumnName\` is the header name of the URL column, or \`null\`. \`urlColumnIndex\` may be a zero-based index, but \`null\` is preferred so the configuration stays portable across datasets.
- \`filters\` is an array of row conditions. Each filter needs a unique safe \`ref\` like \`f1\`, a unique \`label\`, and an \`id\`. Set \`kind\` to \`"jev"\` (default), \`"number"\`, \`"text"\`, or \`"category"\`. Jev filters need a yes/no \`question\`, \`yesThreshold\` and \`noThreshold\` between 0 and 1 with yes greater than no, and booleans \`inverted\` and \`thresholdsEnabled\`; optional \`trueCriteria\` and \`falseCriteria\` must both be filled or both be empty strings. For context on a Jev filter, use \`contextMode\`: \`"none"\`, \`"custom"\` with plain text in \`context\`, or \`"saved"\` with one or more context-library ids in \`contextIds\`. Local rule filters do not call Jev and do not need a question, thresholds, or criteria: use \`numberOperator\` (\`"lt"\`, \`"lte"\`, \`"eq"\`, \`"neq"\`, \`"gt"\`, \`"gte"\`, \`"between"\`, \`"not_between"\`) with text values in \`numberValue\` and optional \`numberValue2\`; or \`textOperator\` (\`"equals"\`, \`"not_equals"\`, \`"contains"\`, \`"not_contains"\`, \`"starts_with"\`, \`"ends_with"\`) with \`textValue\` and \`textCaseSensitive\`; or \`categoryMode\` (\`"include"\` or \`"exclude"\`) with an exact string array in \`categoryValues\`. Use \`columnName\` for the target column. Set \`columnIndex\` to \`-1\` when relying on \`columnName\`; number and category rules need a specific column, while text rules may use the whole row.
- \`targets\` is an array of page regions. Each target needs a unique \`id\`, \`name\`, and natural-language \`description\`. Do not include selectors in the configuration. Selector discovery is controlled by \`settings.selectorMode\`: \`"manual"\` (manual only), \`"manual-first"\` (manual, then Jev if skipped), \`"automatic"\` (Jev only), or \`"automatic-first"\` (Jev, then manual when Jev is unsure; the default). Both modes cache their result for the page layout.
- \`checks\` is an array of page yes/no questions. Each check needs a unique safe \`ref\` like \`c1\`, a unique \`label\`, an \`id\`, a \`targetId\` that is either one of the target ids or \`"page"\` for the full page, a yes/no \`question\`, the same context fields as filters, thresholds, and the same boolean fields as filters. Set \`thresholdsEnabled\` to \`false\` when a check should only feed expressions and not gate pages. At least one page check is required to start a run.
- \`contexts\` is an array of reusable context-library entries: \`{ "id", "name", "text", "createdAt", "updatedAt" }\`. Filters and checks in saved mode reference these ids through \`contextIds\`; multiple ids may be selected. Use millisecond timestamps for \`createdAt\` and \`updatedAt\`, or omit them and let the importer fill in the current time. Use an empty array when no reusable context is needed.
- \`settings\` must contain \`delayMs\` (0–60000), \`settleMs\` (0–30000), \`maxTextChars\` (1000–60000), \`onUncertain\` (\`"skip"\` or \`"pass"\`), \`pauseOnMatch\` (boolean), and \`selectorMode\` (\`"manual"\`, \`"manual-first"\`, \`"automatic"\`, or \`"automatic-first"\`).
- \`prefilterExpressions\` and \`pageExpressions\` are arrays of named expressions: \`{ "id", "name", "expression" }\`. Every expression is an additional condition and all must pass. Each expression must be non-empty and return a boolean; there is no threshold field. Expressions reference filter refs (\`f1\`) or check refs (\`c1\`) as float scores in 0–1, and \`PASS(ref)\` as the boolean threshold verdict (true when that check's thresholds are switched off). Types are strict: booleans, floats, and integers never mix implicitly. Float literals require a decimal point (\`1.0\`), integer literals do not (\`1\`), and \`INT_TO_FLOAT(integerExpr)\` converts an integer to a float. Floats support \`+ - * /\` and comparisons \`<\` and \`>\` only (write \`NOT (f1 < 0.7)\` for ≥); integers support \`+ -\` and \`< > <= >= = !=\`; booleans support \`NOT\`, \`AND\`, \`OR\`, \`=\`, and \`!=\`. There is no \`IS\`, no \`==\`, no unary plus, and unary minus works on floats and integers. Precedence follows standard arithmetic and logic (brackets, unary minus, \`* /\`, \`+ -\`, comparisons/equality, \`NOT\`, \`AND\`, \`OR\`), comparisons chain left-to-right, and division by zero is an error. Functions: \`ANY(...)\`, \`ALL(...)\`, \`COUNT(...)\`, and \`COUNT_TOTAL(...)\` take boolean arguments (COUNT counts true, COUNT_TOTAL counts all arguments); \`SUM(...)\` takes float arguments; \`INT_SUM(...)\` takes one or more integer arguments. Zero-argument \`ANY()\`, \`ALL()\`, \`COUNT()\`, \`COUNT_TOTAL()\`, and \`SUM()\` aggregate only checks with thresholds enabled. Use empty arrays when no expressions are needed.
- \`reuseCachedLinks\` is a boolean.
- All ids must be unique, all labels must be unique within their stage, and all refs must be unique safe identifiers. Keep thresholds and scoring rules explainable from my request. Do not invent unrelated requirements.

## Output requirements

1. Return one complete configuration object in a single fenced \`\`\`json code block.
2. Put the entire configuration in that one block. Do not split it across multiple blocks and do not omit fields.
3. Use a plain chat code block with the chatbot's normal copy button, not an attachment, downloadable file, or artifact-only response. This lets me copy the configuration from the chat UI.
4. The JSON must be directly importable through the extension's Presets → Import configuration flow.
5. After the code block, add one short sentence telling me to copy that JSON and paste it into URL Sifter's Presets → Import configuration paste box, or save it as a .json file and import it. Do not add any other explanation after the code block.`;
}
