import { LINK_CACHE_STORE } from "../../shared/constants";
import type { LinkCacheEntry, LinkStatus } from "../../shared/types";
import { parseHttpUrl } from "../../shared/url";
import { idbClear, idbDelete, idbGet, idbGetAll, idbPut } from "./db";

export async function getCachedLink(url: string): Promise<LinkCacheEntry | null> {
  const parsed = parseHttpUrl(url);
  if (!parsed) return null;
  const entry = await idbGet<LinkCacheEntry>(LINK_CACHE_STORE, parsed.normalized);
  return entry && isEntry(entry) ? entry : null;
}

export async function putCachedLink(input: {
  url: string;
  status: LinkStatus;
  title?: string;
  manualSkip?: boolean;
}): Promise<LinkCacheEntry | null> {
  const parsed = parseHttpUrl(input.url);
  if (!parsed) return null;
  const entry: LinkCacheEntry = {
    key: parsed.normalized,
    url: parsed.normalized,
    status: input.status,
    title: input.title,
    manualSkip: input.manualSkip,
    checkedAt: Date.now(),
  };
  await idbPut(LINK_CACHE_STORE, undefined, entry);
  return entry;
}

export async function deleteCachedLink(url: string): Promise<void> {
  const parsed = parseHttpUrl(url);
  if (!parsed) return;
  await idbDelete(LINK_CACHE_STORE, parsed.normalized);
}

export async function listCachedLinks(): Promise<LinkCacheEntry[]> {
  const entries = await idbGetAll<LinkCacheEntry>(LINK_CACHE_STORE);
  return entries.filter(isEntry).sort((a, b) => b.checkedAt - a.checkedAt);
}

export async function getLinkCacheCount(): Promise<number> {
  return (await listCachedLinks()).length;
}

export async function clearLinkCache(): Promise<void> {
  await idbClear(LINK_CACHE_STORE);
}

function isEntry(value: unknown): value is LinkCacheEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<LinkCacheEntry>;
  return (
    typeof entry.key === "string" &&
    typeof entry.url === "string" &&
    typeof entry.checkedAt === "number" &&
    (entry.status === "matched" || entry.status === "skipped" || entry.status === "filtered")
  );
}
