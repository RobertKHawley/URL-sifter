import type { Settings } from "./types";

export const APP_NAME = "URL Sifter";

export const DEFAULT_SETTINGS: Settings = {
  baseUrl: "https://api.typesafe.ai",
  model: "jev-latest",
  delayMs: 1500,
  settleMs: 1000,
  maxTextChars: 24000,
  onUncertain: "skip",
  pauseOnMatch: true,
  selectorMode: "automatic-first",
};

export const DEFAULT_YES_THRESHOLD = 0.7;
export const DEFAULT_NO_THRESHOLD = 0.3;
export const DEFAULT_SCORE_THRESHOLD = 0;

export const EXISTS_YES_THRESHOLD = 0.7;
export const EXISTS_NO_THRESHOLD = 0.3;
export const PAGE_ERROR_YES_THRESHOLD = 0.9;
export const CHOICE_UNCERTAIN_MIN_TOP = 0.5;
export const SELECTOR_TOP_CANDIDATES = 3;
export const MIN_USABLE_TARGET_CHARS = 1;

export const MAX_SOURCE_TEXT_BYTES = 5 * 1024 * 1024;
export const MAX_CANDIDATES = 60;
export const MAX_CONTEXT_ENTRIES = 30;
export const MAX_CONTEXT_ENTRY_CHARS = 120_000;
export const MAX_SELECTOR_CACHE_ENTRIES = 250;
export const MAX_LOG_ENTRIES = 120;
export const MAX_DETAILED_LOG_ENTRIES = 30;
export const MAX_LOG_PAYLOAD_CHARS = 60_000;

export const NAVIGATION_TIMEOUT_MS = 45_000;
export const CONTENT_READY_TIMEOUT_MS = 12_000;
export const JEV_TIMEOUT_MS = 90_000;
export const JEV_MAX_RETRIES = 3;

export const API_KEY_STORAGE_KEY = "urlSifter.apiKey.v1";
export const SELECTOR_CACHE_KEY = "urlSifter.selectorCache.v1";
export const DB_NAME = "url-sifter";
export const DB_VERSION = 2;
export const WORKSPACE_STORE = "workspace";
export const CRYPTO_KEY_STORE = "cryptoKeys";
export const LINK_CACHE_STORE = "linkCache";
export const PRESET_STORE = "presets";
export const WORKSPACE_RECORD_KEY = "current";
export const API_CRYPTO_KEY_ID = "typesafe-api-key";

export const STEP_LABELS: Record<string, string> = {
  data: "Data",
  prefilter: "Pre-screen",
  checks: "Page checks",
  screen: "Screen",
  results: "Results",
};
