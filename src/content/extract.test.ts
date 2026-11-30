import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { extractAll, extractSelectors, normalizeVisibleText, preparePage, selectionTargetsAtPoint } from "./extract";

interface LoadedPage {
  dom: JSDOM;
  close: () => void;
}

function loadPage(fileName: string): LoadedPage {
  const html = readFileSync(resolve(process.cwd(), "demo/site", fileName), "utf8");
  const dom = new JSDOM(html, {
    url: `http://localhost:8000/demo/site/${fileName}`,
  });
  const { window } = dom;
  const url = new URL(window.location.href);

  Object.defineProperty(globalThis, "window", { value: window, configurable: true });
  Object.defineProperty(globalThis, "document", { value: window.document, configurable: true });
  Object.defineProperty(globalThis, "location", {
    value: {
      href: url.href,
      hostname: url.hostname,
      pathname: url.pathname,
      protocol: url.protocol,
      host: url.host,
    },
    configurable: true,
  });
  Object.defineProperty(globalThis, "getComputedStyle", {
    value: () => ({ display: "block", visibility: "visible", opacity: "1" }),
    configurable: true,
  });
  Object.defineProperty(globalThis, "CSS", {
    value: {
      escape: (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, "\\$&"),
    },
    configurable: true,
  });
  Object.defineProperty(window.HTMLElement.prototype, "innerText", {
    configurable: true,
    get() {
      return this.textContent ?? "";
    },
  });
  Object.defineProperty(window.Element.prototype, "getBoundingClientRect", {
    configurable: true,
    value() {
      return {
        width: 800,
        height: 600,
        top: 0,
        left: 0,
        right: 800,
        bottom: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      };
    },
  });

  return { dom, close: () => dom.window.close() };
}

describe("page extraction", () => {
  it("finds candidate regions and extracts a target's text", () => {
    const page = loadPage("item-a.html");
    try {
      const prepared = preparePage();
      expect(prepared.title).toContain("Aurora Headphones");
      expect(prepared.candidates.length).toBeGreaterThan(2);
      expect(prepared.candidates.some((candidate) => candidate.heading.includes("Product overview"))).toBe(
        true,
      );

      const description = prepared.candidates.find(
        (candidate) => candidate.heading.includes("Product overview") && candidate.textChars > 500,
      );
      expect(description).toBeDefined();
      const extraction = extractSelectors([description!.selector], 24_000)[0];
      expect(extraction.error).toBeUndefined();
      expect(extraction.text).toContain("Northline Audio builds calm, durable audio gear");
      expect(extraction.text).toContain("This item is not in stock");
    } finally {
      page.close();
    }
  });

  it("uses the same fingerprint for the same template and a different one for a new template", () => {
    const pageA = loadPage("item-a.html");
    const preparedA = preparePage();
    pageA.close();

    const pageB = loadPage("item-b.html");
    const preparedB = preparePage();
    pageB.close();

    const pageC = loadPage("item-c.html");
    const preparedC = preparePage();
    pageC.close();

    expect(preparedB.fingerprint).toBe(preparedA.fingerprint);
    expect(preparedC.fingerprint).not.toBe(preparedA.fingerprint);
  });

  it("extracts full page text and can truncate it", () => {
    const page = loadPage("item-a.html");
    try {
      const all = extractAll(100_000);
      expect(all.text).toContain("We use cookies");
      expect(all.text).toContain("fictional company");

      const truncated = extractAll(1000);
      expect(truncated.truncated).toBe(true);
      expect(truncated.text.length).toBe(1000);
      expect(truncated.chars).toBe(all.chars);
    } finally {
      page.close();
    }
  });

  it("combines every CSS match and supports XPath expressions", () => {
    const page = loadPage("item-a.html");
    try {
      const [css] = extractSelectors(
        [".product-overview-card, .details-card"],
        24_000,
      );
      expect(css.error).toBeUndefined();
      expect(css.matches).toBe(2);
      expect(css.text).toContain("Northline Audio builds calm");
      expect(css.text).toContain("Specifications");

      const [xpath] = extractSelectors(
        ["//section[contains(concat(' ', normalize-space(@class), ' '), ' product-overview-card ')]"],
        24_000,
      );
      expect(xpath.error).toBeUndefined();
      expect(xpath.matches).toBe(1);
      expect(xpath.text).toContain("Product overview");
      expect(xpath.text).toContain("Availability");
    } finally {
      page.close();
    }
  });

  it("reports a missing selector instead of throwing", () => {
    const page = loadPage("item-a.html");
    try {
      const [result] = extractSelectors([".missing-target"], 24_000);
      expect(result.error).toContain("did not match");
      expect(result.text).toBe("");
      expect(result.matches).toBe(0);
    } finally {
      page.close();
    }
  });

  it("offers deeper and covered boxes at the same point", () => {
    const page = loadPage("item-a.html");
    try {
      const outer = document.querySelector(".product-overview-card")!;
      const inner = document.querySelector(".stock-callout")!;
      Object.defineProperty(document, "elementsFromPoint", {
        configurable: true,
        value: () => [outer, inner],
      });

      const targets = selectionTargetsAtPoint(10, 10);
      expect(targets[0]?.element).toBe(inner);
      expect(targets.some((target) => target.element === outer)).toBe(true);
    } finally {
      page.close();
    }
  });

  it("normalizes visible text without flattening paragraph breaks", () => {
    expect(normalizeVisibleText("  A  \r\n\r\n\r\n B\t C  ")).toBe("A\n\nB C");
  });
});
