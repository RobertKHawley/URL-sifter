export interface Dataset {
  columns: string[];
  rows: string[][];
}

export type StepId = "data" | "prefilter" | "checks" | "screen" | "results";

export type UncertainPolicy = "skip" | "pass";

export type SelectorMode =
  | "manual"
  | "manual-first"
  | "automatic"
  | "automatic-first";

export type ManualPickStatus = "selected" | "skipped" | "error" | "interrupted";

export interface ManualPickResult {
  status: ManualPickStatus;
  selectors: string[];
  message?: string;
}

export type ContextMode = "none" | "custom" | "saved";

export interface ContextEntry {
  id: string;
  name: string;
  text: string;
  createdAt: number;
  updatedAt: number;
}

export interface QuestionContext {
  /** How this question gets additional context. */
  contextMode?: ContextMode;
  /** Custom context when contextMode is "custom". */
  context?: string;
  /** Context-library entry ids when contextMode is "saved". */
  contextIds?: string[];
}

export interface Settings {
  baseUrl: string;
  model: string;
  delayMs: number;
  settleMs: number;
  maxTextChars: number;
  onUncertain: UncertainPolicy;
  pauseOnMatch: boolean;
  selectorMode: SelectorMode;
}

export interface LogicRule {
  expression: string;
}

export interface LogicExpression extends LogicRule {
  id: string;
  name: string;
}

export interface LogicEvaluation {
  value: boolean;
  passed: boolean;
}

export type FilterKind = "jev" | "number" | "text" | "category";

export type NumberOperator =
  | "lt"
  | "lte"
  | "eq"
  | "neq"
  | "gt"
  | "gte"
  | "between"
  | "not_between";

export type TextOperator =
  | "equals"
  | "not_equals"
  | "contains"
  | "not_contains"
  | "starts_with"
  | "ends_with";

export type CategoryMode = "include" | "exclude";

export interface Filter extends QuestionContext {
  id: string;
  ref: string;
  label: string;
  columnIndex: number;
  /** Column name saved with the configuration so it can be re-bound on another dataset. */
  columnName?: string | null;
  /** Question-based Jev filter (default) or a local, deterministic rule. */
  kind?: FilterKind;
  question: string;
  trueCriteria: string;
  falseCriteria: string;
  yesThreshold: number;
  noThreshold: number;
  inverted?: boolean;
  thresholdsEnabled?: boolean;
  /** Numeric rule settings. Values stay as text so incomplete input is preserved. */
  numberOperator?: NumberOperator;
  numberValue?: string;
  numberValue2?: string;
  /** Text-rule settings. */
  textOperator?: TextOperator;
  textValue?: string;
  textCaseSensitive?: boolean;
  /** Category-rule settings. Values match the selected column exactly. */
  categoryMode?: CategoryMode;
  categoryValues?: string[];
}

export interface TargetSpec {
  id: string;
  name: string;
  description: string;
}

export interface Check extends QuestionContext {
  id: string;
  ref: string;
  label: string;
  targetId: string;
  question: string;
  trueCriteria: string;
  falseCriteria: string;
  yesThreshold: number;
  noThreshold: number;
  inverted?: boolean;
  thresholdsEnabled?: boolean;
}

export type Verdict = "yes" | "no" | "uncertain";
export type CheckOutcome = "pass" | "fail" | "uncertain" | "unscored" | "error" | "not_run";

export interface CheckResult {
  probability?: number;
  rawProbability?: number;
  verdict?: Verdict;
  outcome: CheckOutcome;
  error?: string;
  /** The matched cell value for local, non-Jev filters. */
  value?: string;
}

export type LinkStatus = "matched" | "skipped" | "filtered";

export interface LinkCacheEntry {
  key: string;
  url: string;
  status: LinkStatus;
  title?: string;
  checkedAt: number;
  manualSkip?: boolean;
}

export interface CachedLinkReuse {
  status: LinkStatus;
  cachedAt: number;
}

export interface ScreeningPreset {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  config: PresetConfig;
}

export interface PresetConfig {
  urlColumnIndex: number | null;
  urlColumnName: string | null;
  dedupeUrls: boolean;
  filters: Filter[];
  targets: TargetSpec[];
  checks: Check[];
  /** Reusable context library entries referenced by filters and checks. */
  contexts?: ContextEntry[];
  settings: Pick<
    Settings,
    "delayMs" | "settleMs" | "maxTextChars" | "onUncertain" | "pauseOnMatch" | "selectorMode"
  >;
  prefilterExpressions?: LogicExpression[];
  pageExpressions?: LogicExpression[];
  /** Legacy single-rule preset fields, read for backwards compatibility. */
  prefilterRule?: LogicRule;
  pageRule?: LogicRule;
  reuseCachedLinks: boolean;
}

export type PrefilterStatus =
  | "not_run"
  | "passed"
  | "filtered"
  | "invalid_url"
  | "no_url"
  | "duplicate_url"
  | "error";

export interface PrefilterResult {
  status: PrefilterStatus;
  checks: Record<string, CheckResult>;
  rules?: Record<string, LogicEvaluation>;
  /** Legacy single-rule result, read from older saved workspaces. */
  rule?: LogicEvaluation;
  cached?: LinkStatus;
  error?: string;
  note?: string;
}

export type PageStatus =
  | "not_queued"
  | "queued"
  | "visiting"
  | "blocked"
  | "skipped"
  | "matched"
  | "error"
  | "stopped";

export type PageInterruptionKind =
  | "rate_limit"
  | "captcha"
  | "challenge"
  | "access_denied";

export interface PageInterruption {
  kind: PageInterruptionKind;
  message: string;
  detail?: string;
  /** The interruption was triggered manually during text selection. */
  manual?: boolean;
}

export interface RowSelection {
  /** 1-based row numbers or ranges, e.g. "1-20, 35". Empty means all eligible rows. */
  rows: string;
  /** Include rows excluded by pre-screening when they have a valid http(s) URL. */
  includeExcluded: boolean;
}

export type ExtractionSource = "cache" | "ai" | "manual" | "fallback" | "page" | "none";

export interface TargetExtraction {
  source: ExtractionSource;
  selector?: string;
  selectors?: string[];
  chars: number;
  truncated: boolean;
  error?: string;
  fingerprint?: string;
  choiceProbability?: number;
  existsProbability?: number;
  selectorMatches?: number;
  note?: string;
}

export interface PageResult {
  status: PageStatus;
  visitedUrl?: string;
  pageTitle?: string;
  checks: Record<string, CheckResult>;
  extractions: Record<string, TargetExtraction>;
  rules?: Record<string, LogicEvaluation>;
  /** Legacy single-rule result, read from older saved workspaces. */
  rule?: LogicEvaluation;
  /** Full extracted text per target id, plus "page" for full-page extraction. */
  previews?: Record<string, string>;
  cached?: boolean;
  manualSkip?: boolean;
  note?: string;
  error?: string;
  startedAt?: number;
  finishedAt?: number;
}

export interface RowState {
  prefilter?: PrefilterResult;
  page?: PageResult;
  cachedLink?: CachedLinkReuse;
}

export interface OperationProgress {
  status: "idle" | "running" | "done" | "cancelled" | "error";
  completed: number;
  total: number;
  error?: string;
  startedAt?: number;
  finishedAt?: number;
  configSignature?: string;
}

export type RunStatus =
  | "idle"
  | "running"
  | "paused_match"
  | "paused_error"
  | "paused_blocked"
  | "paused_user"
  | "finished"
  | "stopped";

export interface RunState {
  status: RunStatus;
  queue: number[];
  index: number;
  currentRow?: number;
  lastMatchRow?: number;
  error?: string;
  note?: string;
  startedAt?: number;
  finishedAt?: number;
  runnerTabId?: number;
  configSignature?: string;
  /** Set when the site interrupted the current page with a robot or rate-limit check. */
  interruption?: PageInterruption;
  /** A single result row currently being visited and re-evaluated. */
  retryingRow?: number;
  retryError?: string;
}

export interface WorkspaceData {
  sourceText: string;
  dataset: Dataset | null;
  urlColumnIndex: number | null;
  dedupeUrls: boolean;
  filters: Filter[];
  targets: TargetSpec[];
  checks: Check[];
  contexts: ContextEntry[];
  prefilterExpressions: LogicExpression[];
  pageExpressions: LogicExpression[];
  reuseCachedLinks: boolean;
  settings: Settings;
  /** Optional row subset selected for the next screening run. */
  rowSelection?: RowSelection;
  rows: RowState[];
  prefilter: OperationProgress;
  run: RunState;
  activeStep: StepId;
}

export interface PersistedWorkspace {
  version: 1 | 2;
  savedAt: number;
  sourceText: string;
  urlColumnIndex: number | null;
  dedupeUrls: boolean;
  filters: Filter[];
  targets: TargetSpec[];
  checks: Check[];
  contexts?: ContextEntry[];
  prefilterExpressions?: LogicExpression[];
  pageExpressions?: LogicExpression[];
  /** Legacy single-rule workspace fields, read for backwards compatibility. */
  prefilterRule?: LogicRule;
  pageRule?: LogicRule;
  reuseCachedLinks?: boolean;
  settings: Settings;
  rowSelection?: RowSelection;
  rows: Array<Omit<RowState, never>>;
  prefilter: OperationProgress;
  run: RunState;
  activeStep: StepId;
}

export interface CandidateSummary {
  id: string;
  tag: string;
  selector: string;
  heading: string;
  snippet: string;
  snippetEnd: string;
  textChars: number;
  paragraphs: number;
  linkDensity: number;
}

export interface PreparedPage {
  url: string;
  title: string;
  host: string;
  pathKey: string;
  fingerprint: string;
  candidates: CandidateSummary[];
  bodyChars: number;
  /** Present when the page appears to be a robot, rate-limit, or access challenge. */
  interruption?: PageInterruption;
}

export interface SelectorExtraction {
  selector: string;
  text: string;
  chars: number;
  truncated: boolean;
  matches: number;
  error?: string;
}

export interface FullTextExtraction {
  url: string;
  title: string;
  text: string;
  chars: number;
  truncated: boolean;
}

export type ContentRequest =
  | { type: "jls:ping" }
  | { type: "jls:prepare" }
  | { type: "jls:checkInterruption" }
  | { type: "jls:extractSelectors"; selectors: string[]; maxChars: number }
  | { type: "jls:extractAll"; maxChars: number }
  | { type: "jls:pickTarget"; targetName: string; targetDescription: string };

export type ContentResponse =
  | { ok: true; kind: "pong"; url: string; title: string }
  | { ok: true; kind: "prepared"; page: PreparedPage }
  | {
      ok: true;
      kind: "interruption";
      interruption: PageInterruption | null;
      url: string;
      title: string;
    }
  | { ok: true; kind: "selectors"; extractions: SelectorExtraction[]; url: string; title: string }
  | { ok: true; kind: "all"; extraction: FullTextExtraction }
  | { ok: true; kind: "picked"; result: ManualPickResult; url: string; title: string }
  | { ok: false; error: string };
