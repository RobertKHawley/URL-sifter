export interface Dataset {
  columns: string[];
  rows: string[][];
}

export type StepId = "data" | "prefilter" | "checks" | "screen" | "results";

export type UncertainPolicy = "skip" | "pass";

export interface Settings {
  baseUrl: string;
  model: string;
  delayMs: number;
  settleMs: number;
  maxTextChars: number;
  onUncertain: UncertainPolicy;
  pauseOnMatch: boolean;
}

export interface LogicRule {
  expression: string;
  scoreThreshold: number;
}

export interface LogicEvaluation {
  kind: "boolean" | "score";
  value: number | boolean;
  passed: boolean;
  threshold?: number;
}

export interface Filter {
  id: string;
  ref: string;
  label: string;
  columnIndex: number;
  question: string;
  trueCriteria: string;
  falseCriteria: string;
  yesThreshold: number;
  noThreshold: number;
  inverted?: boolean;
  thresholdsEnabled?: boolean;
}

export interface TargetSpec {
  id: string;
  name: string;
  description: string;
}

export interface Check {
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
  settings: Pick<
    Settings,
    "delayMs" | "settleMs" | "maxTextChars" | "onUncertain" | "pauseOnMatch"
  >;
  prefilterRule: LogicRule;
  pageRule: LogicRule;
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
  rule?: LogicEvaluation;
  cached?: LinkStatus;
  error?: string;
  note?: string;
}

export type PageStatus =
  | "not_queued"
  | "queued"
  | "visiting"
  | "skipped"
  | "matched"
  | "error"
  | "stopped";

export type ExtractionSource = "cache" | "ai" | "fallback" | "page" | "none";

export interface TargetExtraction {
  source: ExtractionSource;
  selector?: string;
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
  rule?: LogicEvaluation;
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
}

export interface WorkspaceData {
  sourceText: string;
  dataset: Dataset | null;
  urlColumnIndex: number | null;
  dedupeUrls: boolean;
  filters: Filter[];
  targets: TargetSpec[];
  checks: Check[];
  prefilterRule: LogicRule;
  pageRule: LogicRule;
  reuseCachedLinks: boolean;
  settings: Settings;
  rows: RowState[];
  prefilter: OperationProgress;
  run: RunState;
  activeStep: StepId;
}

export interface PersistedWorkspace {
  version: 1;
  savedAt: number;
  sourceText: string;
  urlColumnIndex: number | null;
  dedupeUrls: boolean;
  filters: Filter[];
  targets: TargetSpec[];
  checks: Check[];
  prefilterRule?: LogicRule;
  pageRule?: LogicRule;
  reuseCachedLinks?: boolean;
  settings: Settings;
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
  | { type: "jls:extractSelectors"; selectors: string[]; maxChars: number }
  | { type: "jls:extractAll"; maxChars: number };

export type ContentResponse =
  | { ok: true; kind: "pong"; url: string; title: string }
  | { ok: true; kind: "prepared"; page: PreparedPage }
  | { ok: true; kind: "selectors"; extractions: SelectorExtraction[]; url: string; title: string }
  | { ok: true; kind: "all"; extraction: FullTextExtraction }
  | { ok: false; error: string };
