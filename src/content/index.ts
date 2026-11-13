import browser from "webextension-polyfill";
import type { Runtime } from "webextension-polyfill";
import type { ContentRequest, ContentResponse } from "../shared/types";
import { extractAll, extractSelectors, preparePage } from "./extract";

browser.runtime.onMessage.addListener(
  (message: unknown, sender: Runtime.MessageSender): Promise<ContentResponse> | undefined => {
    if (sender.id !== browser.runtime.id) return undefined;
    if (!isContentRequest(message)) return undefined;
    return handleRequest(message);
  },
);

function isContentRequest(value: unknown): value is ContentRequest {
  if (!value || typeof value !== "object") return false;
  const type = (value as { type?: unknown }).type;
  return (
    type === "jls:ping" ||
    type === "jls:prepare" ||
    type === "jls:extractSelectors" ||
    type === "jls:extractAll"
  );
}

async function handleRequest(message: ContentRequest): Promise<ContentResponse> {
  try {
    switch (message.type) {
      case "jls:ping":
        return {
          ok: true,
          kind: "pong",
          url: location.href,
          title: document.title,
        };
      case "jls:prepare":
        return {
          ok: true,
          kind: "prepared",
          page: preparePage(),
        };
      case "jls:extractSelectors": {
        const selectors = Array.isArray(message.selectors)
          ? message.selectors.filter((selector): selector is string => typeof selector === "string").slice(0, 20)
          : [];
        return {
          ok: true,
          kind: "selectors",
          extractions: extractSelectors(selectors, message.maxChars),
          url: location.href,
          title: document.title,
        };
      }
      case "jls:extractAll":
        return {
          ok: true,
          kind: "all",
          extraction: extractAll(message.maxChars),
        };
    }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "The page extractor failed.",
    };
  }
}
