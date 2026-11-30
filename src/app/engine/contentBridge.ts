import browser from "webextension-polyfill";
import { sleep } from "../../api/jev";
import {
  CONTENT_READY_TIMEOUT_MS,
  NAVIGATION_TIMEOUT_MS,
} from "../../shared/constants";
import type {
  ContentRequest,
  ContentResponse,
  FullTextExtraction,
  ManualPickResult,
  PageInterruption,
  PreparedPage,
  SelectorExtraction,
} from "../../shared/types";

export class ContentScriptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContentScriptError";
  }
}

export async function ensureRunnerTab(previousTabId?: number): Promise<number> {
  if (previousTabId !== undefined) {
    try {
      const tab = await browser.tabs.get(previousTabId);
      if (tab.id !== undefined) return tab.id;
    } catch {
      // The tab was closed; create a new one below.
    }
  }

  const tab = await browser.tabs.create({ url: "about:blank", active: false });
  if (tab.id === undefined) throw new ContentScriptError("Could not create a runner tab.");
  return tab.id;
}

export async function navigateAndWait(
  tabId: number,
  url: string,
  signal: AbortSignal,
  timeoutMs = NAVIGATION_TIMEOUT_MS,
): Promise<void> {
  if (signal.aborted) throw new ContentScriptError("Navigation was paused.");

  let shouldReload = false;
  try {
    const currentTab = await browser.tabs.get(tabId);
    shouldReload = currentTab.url === url;
  } catch {
    shouldReload = false;
  }

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(onUpdated);
      signal.removeEventListener("abort", onAbort);
    };

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else resolve();
    };

    const onUpdated = (
      updatedTabId: number,
      changeInfo: browser.Tabs.OnUpdatedChangeInfoType,
    ) => {
      if (updatedTabId !== tabId || changeInfo.status !== "complete") return;
      finish();
    };

    const onAbort = () => finish(new ContentScriptError("Navigation was paused."));

    browser.tabs.onUpdated.addListener(onUpdated);
    signal.addEventListener("abort", onAbort, { once: true });

    timer = setTimeout(() => {
      finish(new ContentScriptError(`Timed out after ${Math.round(timeoutMs / 1000)}s waiting for the page to load.`));
    }, timeoutMs);

    const navigation = shouldReload
      ? browser.tabs.reload(tabId)
      : browser.tabs.update(tabId, { url });
    navigation.catch((error: unknown) => {
      finish(
        new ContentScriptError(
          error instanceof Error ? error.message : "Could not navigate the runner tab.",
        ),
      );
    });
  });
}

export async function preparePageInTab(
  tabId: number,
  signal: AbortSignal,
): Promise<PreparedPage> {
  const response = await sendToTab(tabId, { type: "jls:prepare" }, signal);
  if (!response.ok) throw new ContentScriptError(response.error);
  if (response.kind !== "prepared") throw new ContentScriptError("Unexpected page preparation response.");
  return response.page;
}

export async function checkInterruptionInTab(
  tabId: number,
  signal: AbortSignal,
): Promise<PageInterruption | null> {
  const response = await sendToTab(tabId, { type: "jls:checkInterruption" }, signal);
  if (!response.ok) throw new ContentScriptError(response.error);
  if (response.kind !== "interruption") {
    throw new ContentScriptError("Unexpected interruption check response.");
  }
  return response.interruption;
}

export async function extractSelectorsInTab(
  tabId: number,
  selectors: string[],
  maxChars: number,
  signal: AbortSignal,
): Promise<{ extractions: SelectorExtraction[]; url: string; title: string }> {
  const response = await sendToTab(
    tabId,
    { type: "jls:extractSelectors", selectors, maxChars },
    signal,
  );
  if (!response.ok) throw new ContentScriptError(response.error);
  if (response.kind !== "selectors") {
    throw new ContentScriptError("Unexpected selector extraction response.");
  }
  return { extractions: response.extractions, url: response.url, title: response.title };
}

export async function extractAllInTab(
  tabId: number,
  maxChars: number,
  signal: AbortSignal,
): Promise<FullTextExtraction> {
  const response = await sendToTab(tabId, { type: "jls:extractAll", maxChars }, signal);
  if (!response.ok) throw new ContentScriptError(response.error);
  if (response.kind !== "all") throw new ContentScriptError("Unexpected full text response.");
  return response.extraction;
}

export async function pickTargetInTab(
  tabId: number,
  targetName: string,
  targetDescription: string,
  signal: AbortSignal,
): Promise<ManualPickResult> {
  const response = await sendToTab(
    tabId,
    { type: "jls:pickTarget", targetName, targetDescription },
    signal,
  );
  if (!response.ok) throw new ContentScriptError(response.error);
  if (response.kind !== "picked") {
    throw new ContentScriptError("Unexpected manual selection response.");
  }
  return response.result;
}

export async function activateTab(tabId: number): Promise<void> {
  try {
    const tab = await browser.tabs.update(tabId, { active: true });
    if (tab.windowId !== undefined) {
      await browser.windows.update(tab.windowId, { focused: true });
    }
  } catch {
    // The tab may have been closed by the user.
  }
}

export async function closeTab(tabId: number): Promise<void> {
  try {
    await browser.tabs.remove(tabId);
  } catch {
    // Already closed.
  }
}

async function sendToTab(
  tabId: number,
  message: ContentRequest,
  signal: AbortSignal,
): Promise<ContentResponse> {
  let lastError: unknown;
  let triedInjection = false;
  const deadline = Date.now() + CONTENT_READY_TIMEOUT_MS;

  while (Date.now() < deadline) {
    if (signal.aborted) throw new ContentScriptError("The page request was paused.");
    try {
      const response = (await browser.tabs.sendMessage(tabId, message)) as ContentResponse | undefined;
      if (response) return response;
      lastError = new Error("The page returned an empty response.");
    } catch (error) {
      lastError = error;
    }

    if (!triedInjection && Date.now() > deadline - CONTENT_READY_TIMEOUT_MS * 0.7) {
      triedInjection = true;
      try {
        await browser.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
      } catch {
        // Restricted pages will keep failing; the final error below is clearer.
      }
    }

    try {
      await sleep(300, signal);
    } catch {
      throw new ContentScriptError("The page request was paused.");
    }
  }

  throw new ContentScriptError(
    `Could not reach the page's content script (${lastError instanceof Error ? lastError.message : "no response"}). The page may be a browser page, PDF, or otherwise restricted.`,
  );
}
