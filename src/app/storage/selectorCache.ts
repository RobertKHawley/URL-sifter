import browser from "webextension-polyfill";
import {
  MAX_SELECTOR_CACHE_ENTRIES,
  SELECTOR_CACHE_KEY,
} from "../../shared/constants";
import { hashString } from "../../shared/hash";

export interface SelectorCacheEntry {
  key: string;
  host: string;
  fingerprint: string;
  targetDescription: string;
  selector: string;
  selectors?: string[];
  createdAt: number;
  lastUsedAt: number;
  hits: number;
}

let entries: SelectorCacheEntry[] | null = null;
let writeChain: Promise<void> = Promise.resolve();

export function normalizeTargetDescription(description: string): string {
  return description.trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

export function selectorCacheKey(
  host: string,
  fingerprint: string,
  targetDescription: string,
): string {
  return hashString(
    `${host.toLocaleLowerCase()}|${fingerprint}|${normalizeTargetDescription(targetDescription)}`,
  );
}

export async function getCachedSelector(
  host: string,
  fingerprint: string,
  targetDescription: string,
): Promise<SelectorCacheEntry | null> {
  const all = await loadEntries();
  const key = selectorCacheKey(host, fingerprint, targetDescription);
  const entry = all.find((candidate) => candidate.key === key);
  if (!entry) return null;
  entry.lastUsedAt = Date.now();
  entry.hits += 1;
  schedulePersist();
  return { ...entry };
}

export async function putCachedSelector(input: {
  host: string;
  fingerprint: string;
  targetDescription: string;
  selectors: string[];
}): Promise<SelectorCacheEntry> {
  const all = await loadEntries();
  const key = selectorCacheKey(input.host, input.fingerprint, input.targetDescription);
  const now = Date.now();
  const existing = all.find((entry) => entry.key === key);
  const selectors = [...new Set(input.selectors.filter((selector) => selector.trim()))];
  const entry: SelectorCacheEntry = {
    key,
    host: input.host.toLocaleLowerCase(),
    fingerprint: input.fingerprint,
    targetDescription: normalizeTargetDescription(input.targetDescription),
    selector: selectors[0] ?? "",
    selectors,
    createdAt: existing?.createdAt ?? now,
    lastUsedAt: now,
    hits: existing?.hits ?? 0,
  };
  const next = all.filter((candidate) => candidate.key !== key);
  next.push(entry);
  next.sort((a, b) => a.lastUsedAt - b.lastUsedAt);
  entries = next.slice(Math.max(0, next.length - MAX_SELECTOR_CACHE_ENTRIES));
  schedulePersist();
  return entry;
}

export async function deleteCachedSelector(
  host: string,
  fingerprint: string,
  targetDescription: string,
): Promise<void> {
  const all = await loadEntries();
  const key = selectorCacheKey(host, fingerprint, targetDescription);
  entries = all.filter((entry) => entry.key !== key);
  schedulePersist();
}

export async function clearSelectorCache(): Promise<void> {
  entries = [];
  await browser.storage.local.remove(SELECTOR_CACHE_KEY);
}

export async function getSelectorCacheCount(): Promise<number> {
  return (await loadEntries()).length;
}

export async function listSelectorCache(): Promise<SelectorCacheEntry[]> {
  return [...(await loadEntries())].sort((a, b) => b.lastUsedAt - a.lastUsedAt);
}

async function loadEntries(): Promise<SelectorCacheEntry[]> {
  if (entries) return entries;
  try {
    const stored = await browser.storage.local.get(SELECTOR_CACHE_KEY);
    const raw = stored[SELECTOR_CACHE_KEY];
    entries = Array.isArray(raw) ? raw.filter(isEntry) : [];
  } catch {
    entries = [];
  }
  return entries;
}

function isEntry(value: unknown): value is SelectorCacheEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<SelectorCacheEntry>;
  return (
    typeof entry.key === "string" &&
    typeof entry.host === "string" &&
    typeof entry.fingerprint === "string" &&
    typeof entry.targetDescription === "string" &&
    typeof entry.selector === "string" &&
    (entry.selectors === undefined ||
      (Array.isArray(entry.selectors) &&
        entry.selectors.every((selector) => typeof selector === "string")))
  );
}

function schedulePersist(): void {
  const snapshot = entries ?? [];
  writeChain = writeChain
    .then(() => browser.storage.local.set({ [SELECTOR_CACHE_KEY]: snapshot }))
    .catch((error) => {
      console.warn("Could not persist selector cache", error);
    });
}
