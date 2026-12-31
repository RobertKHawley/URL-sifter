import { MAX_CANDIDATES } from "../shared/constants";
import { hashString } from "../shared/hash";
import { detectInterruptionSignal } from "../shared/interruption";
import type {
  CandidateSummary,
  FullTextExtraction,
  PageInterruption,
  PreparedPage,
  SelectorExtraction,
} from "../shared/types";

const EXCLUDED_SUBTREES = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEMPLATE",
  "NAV",
  "FOOTER",
  "ASIDE",
  "HEADER",
  "IFRAME",
  "OBJECT",
  "EMBED",
  "VIDEO",
  "AUDIO",
  "CANVAS",
  "SVG",
]);

const CANDIDATE_TAGS = new Set([
  "MAIN",
  "ARTICLE",
  "SECTION",
  "DIV",
  "P",
  "LI",
  "BLOCKQUOTE",
  "PRE",
  "TD",
  "TH",
  "DD",
  "DL",
  "FIGURE",
  "TABLE",
  "UL",
  "OL",
  "ADDRESS",
]);

const LEAF_TAGS = new Set(["P", "LI", "BLOCKQUOTE", "DD", "TD", "TH", "PRE", "ADDRESS"]);
const SEMANTIC_TAGS = new Set(["MAIN", "ARTICLE", "SECTION"]);

const SELECTABLE_BOX_TAGS = new Set([
  "MAIN",
  "ARTICLE",
  "SECTION",
  "DIV",
  "P",
  "LI",
  "TD",
  "TH",
  "TR",
  "TABLE",
  "UL",
  "OL",
  "DL",
  "DT",
  "DD",
  "FIGURE",
  "FIGCAPTION",
  "BLOCKQUOTE",
  "PRE",
  "ADDRESS",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "FORM",
  "FIELDSET",
  "DETAILS",
  "SUMMARY",
]);

const HEADING_SELECTOR = "h1,h2,h3,h4,h5,h6";
const candidateSelectors = new Map<Element, string>();
const dynamicSelectors = new WeakMap<Element, string>();

interface RawCandidate {
  element: Element;
  textContentLength: number;
  hasHeading: boolean;
  blockChildren: number;
  order: number;
}

interface BuiltCandidate {
  candidate: CandidateSummary;
  textHash: string;
}

interface ScoredCandidate {
  element: Element;
  textContentLength: number;
  hasHeading: boolean;
  blockChildren: number;
  order: number;
  score: number;
}

export function preparePage(): PreparedPage {
  candidateSelectors.clear();
  const raw = collectCandidates();
  const selected = selectCandidates(raw);
  const built = selected
    .map((item, index) => buildCandidate(item.element, index))
    .filter((candidate): candidate is BuiltCandidate => candidate !== null);
  const textByHash = new Set<string>();
  const deduped = built
    .filter((item) => {
      if (textByHash.has(item.textHash)) return false;
      textByHash.add(item.textHash);
      return true;
    })
    .map((item) => item.candidate);

  return {
    url: location.href,
    title: pageTitle(),
    host: location.hostname,
    pathKey: pathKey(),
    fingerprint: fingerprint(),
    candidates: deduped,
    bodyChars: (document.body?.innerText ?? "").length,
    interruption: detectPageInterruption() ?? undefined,
  };
}

export function detectPageInterruption(): PageInterruption | null {
  const text = normalizeVisibleText(
    document.body?.innerText ?? document.documentElement?.innerText ?? "",
  );
  const main = document.querySelector("main, [role='main'], article");
  const mainText = main
    ? normalizeVisibleText((main as HTMLElement).innerText ?? main.textContent ?? "")
    : "";
  return detectInterruptionSignal({
    url: location.href,
    title: pageTitle(),
    text,
    mainText: mainText || undefined,
    hasChallengeFrame: Boolean(
      document.querySelector(
        'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], iframe[src*="challenge"]',
      ),
    ),
    hasChallengeForm: Boolean(
      document.querySelector(
        'form[action*="challenge"], #challenge-form, .g-recaptcha, .h-captcha, [name="cf-turnstile-response"]',
      ),
    ),
  });
}

export function extractSelectors(selectors: string[], maxChars: number): SelectorExtraction[] {
  const limit = clampMaxChars(maxChars);
  return selectors.map((selector) => {
    try {
      const matches = topLevelMatches(matchNodes(selector));
      if (matches.length === 0) {
        return {
          selector,
          text: "",
          chars: 0,
          truncated: false,
          matches: 0,
          error: "Expression did not match any visible element.",
        };
      }
      const rawText = matches
        .map((node) => normalizeVisibleText(textOfNode(node)))
        .filter(Boolean)
        .join("\n\n")
        .trim();
      const characters = rawText.length;
      return {
        selector,
        text: rawText.slice(0, limit),
        chars: characters,
        truncated: characters > limit,
        matches: matches.length,
      };
    } catch (error) {
      return {
        selector,
        text: "",
        chars: 0,
        truncated: false,
        matches: 0,
        error: error instanceof Error ? error.message : "Selector or XPath expression failed.",
      };
    }
  });
}

function matchNodes(expression: string): Node[] {
  const trimmed = expression.trim();
  if (!trimmed) return [];
  if (/^(?:\/|\(|\.\.?\/)/.test(trimmed)) {
    const result = document.evaluate(
      trimmed,
      document,
      null,
      7, // XPathResult.ORDERED_NODE_SNAPSHOT_TYPE
      null,
    );
    const nodes: Node[] = [];
    for (let index = 0; index < result.snapshotLength; index += 1) {
      const node = result.snapshotItem(index);
      if (node) nodes.push(node);
    }
    return nodes;
  }
  return Array.from(document.querySelectorAll(trimmed));
}

function topLevelMatches(nodes: Node[]): Node[] {
  const nodeSet = new Set(nodes);
  return nodes.filter((node) => {
    let parent = node.parentNode;
    while (parent) {
      if (nodeSet.has(parent)) return false;
      parent = parent.parentNode;
    }
    return true;
  });
}

function textOfNode(node: Node): string {
  return node.nodeType === 1 ? textOf(node as Element) : (node.textContent ?? "");
}

export function extractAll(maxChars: number): FullTextExtraction {
  const limit = clampMaxChars(maxChars);
  const rawText = normalizeVisibleText(
    document.body?.innerText ?? document.documentElement?.innerText ?? "",
  );
  return {
    url: location.href,
    title: pageTitle(),
    text: rawText.slice(0, limit),
    chars: rawText.length,
    truncated: rawText.length > limit,
  };
}

export function normalizeVisibleText(value: string): string {
  return value
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function collectCandidates(): RawCandidate[] {
  const raw: RawCandidate[] = [];
  let order = 0;
  let visited = 0;

  const walk = (element: Element, depth: number) => {
    if (visited > 6000 || depth > 70 || raw.length >= 400) return;
    visited += 1;

    const tag = element.tagName;
    if (EXCLUDED_SUBTREES.has(tag)) return;
    if (element.getAttribute("aria-hidden") === "true") return;

    const childElements = element.children;
    const textContentLength = (element.textContent ?? "").trim().length;

    if (
      CANDIDATE_TAGS.has(tag) &&
      tag !== "BODY" &&
      textContentLength >= 30 &&
      textContentLength <= 250_000
    ) {
      raw.push({
        element,
        textContentLength,
        hasHeading: element.querySelector(HEADING_SELECTOR) !== null,
        blockChildren: element.querySelectorAll(
          ":scope > p, :scope > li, :scope > div, :scope > section, :scope > article, :scope > ul, :scope > ol, :scope > table",
        ).length,
        order,
      });
      order += 1;
    }

    for (const child of Array.from(childElements)) {
      walk(child, depth + 1);
      if (visited > 6000 || raw.length >= 400) break;
    }
  };

  if (document.body) walk(document.body, 0);
  return raw;
}

function selectCandidates(raw: RawCandidate[]): ScoredCandidate[] {
  const scored = raw.map((item) => ({
    ...item,
    score: scoreCandidate(item),
  }));
  const picked = new Set<Element>();
  const output: ScoredCandidate[] = [];

  const take = (list: ScoredCandidate[], count: number) => {
    for (const item of list) {
      if (output.length >= MAX_CANDIDATES) return;
      if (picked.has(item.element)) continue;
      picked.add(item.element);
      output.push(item);
      if (--count <= 0) break;
    }
  };

  const semantic = scored.filter(
    (item) =>
      SEMANTIC_TAGS.has(item.element.tagName) ||
      item.element.getAttribute("role") === "main",
  );
  take(semantic.sort((a, b) => a.order - b.order), 8);

  const headings = scored.filter(
    (item) =>
      item.hasHeading &&
      item.element.tagName !== "HEADER" &&
      item.textContentLength >= 120 &&
      item.textContentLength <= 120_000,
  );
  take(headings.sort((a, b) => b.textContentLength - a.textContentLength), 22);

  const leaves = scored.filter(
    (item) =>
      LEAF_TAGS.has(item.element.tagName) &&
      item.textContentLength >= 120 &&
      item.textContentLength <= 30_000,
  );
  take(leaves.sort((a, b) => a.order - b.order), 20);

  const containers = scored.filter(
    (item) =>
      ["DIV", "SECTION", "TABLE", "UL", "OL", "DL", "FIGURE"].includes(item.element.tagName) &&
      item.textContentLength >= 200 &&
      item.textContentLength <= 150_000,
  );
  take(containers.sort((a, b) => b.score - a.score), 18);

  if (output.length < 3) {
    take(scored.sort((a, b) => b.score - a.score), 10);
  }

  return output.sort((a, b) => a.order - b.order);
}

function scoreCandidate(item: RawCandidate): number {
  const tag = item.element.tagName;
  let score = Math.log2(item.textContentLength + 1) * 3;
  if (SEMANTIC_TAGS.has(tag)) score += 12;
  if (item.hasHeading) score += 10;
  score += Math.min(8, item.blockChildren * 1.5);
  if (LEAF_TAGS.has(tag)) score -= 6;
  if (tag === "DIV") score += 1;
  if (item.textContentLength > 120_000) score -= 20;
  return score;
}

function buildCandidate(element: Element, index: number): BuiltCandidate | null {
  if (!isVisible(element)) return null;
  const text = normalizeVisibleText(textOf(element));
  if (text.length < 20) return null;

  const anchors = element.querySelectorAll("a");
  let linkChars = 0;
  for (const anchor of Array.from(anchors).slice(0, 100)) {
    linkChars += normalizeVisibleText(anchor.innerText ?? anchor.textContent ?? "").length;
  }
  const linkDensity = anchors.length === 0 ? 0 : Math.min(1, linkChars / Math.max(1, text.length));
  if (linkDensity > 0.75) return null;

  const selector = selectorForElement(element);
  candidateSelectors.set(element, selector);
  return {
    candidate: {
      id: `c${String(index + 1).padStart(2, "0")}`,
      tag: element.tagName.toLowerCase(),
      selector,
      heading: headingForElement(element),
      snippet: text.slice(0, 320),
      snippetEnd: text.length > 420 ? text.slice(-180) : "",
      textChars: text.length,
      paragraphs: element.querySelectorAll("p, li").length,
      linkDensity,
    },
    textHash: hashString(text),
  };
}

export interface PointSelection {
  element: Element;
  selector: string;
}

/**
 * Every selectable text box at a viewport point, ordered from the deepest
 * (most specific) box outward. `elementsFromPoint` includes elements that are
 * visually covered by a larger overlay, so those boxes stay reachable.
 */
export function selectionTargetsAtPoint(
  clientX: number,
  clientY: number,
): PointSelection[] {
  let hits: Element[] = [];
  try {
    hits =
      typeof document.elementsFromPoint === "function"
        ? document.elementsFromPoint(clientX, clientY)
        : [];
  } catch {
    hits = [];
  }
  if (hits.length === 0) {
    const hit = document.elementFromPoint(clientX, clientY);
    if (hit) hits = [hit];
  }
  if (hits.length === 0) return [];

  const candidates = new Map<Element, PointSelection>();
  for (const hit of hits) {
    let current: Element | null = hit;
    while (current && current !== document.body && current !== document.documentElement) {
      if (
        SELECTABLE_BOX_TAGS.has(current.tagName) &&
        hasSelectableText(current) &&
        !candidates.has(current)
      ) {
        candidates.set(current, {
          element: current,
          selector:
            candidateSelectors.get(current) ??
            dynamicSelectors.get(current) ??
            cacheDynamicSelector(current),
        });
      }
      current = current.parentElement;
    }
  }

  return [...candidates.values()]
    .sort((first, second) => {
      const depthDifference = elementDepth(second.element) - elementDepth(first.element);
      if (depthDifference !== 0) return depthDifference;
      return elementArea(first.element) - elementArea(second.element);
    })
    .slice(0, 40);
}

export function selectorAtPoint(
  clientX: number,
  clientY: number,
): PointSelection | null {
  return selectionTargetsAtPoint(clientX, clientY)[0] ?? null;
}

function cacheDynamicSelector(element: Element): string {
  const selector = selectorForElement(element);
  dynamicSelectors.set(element, selector);
  return selector;
}

function hasSelectableText(element: Element): boolean {
  return (element.textContent ?? "").trim().length > 0;
}

function elementDepth(element: Element): number {
  let depth = 0;
  let current: Element | null = element;
  while (current.parentElement) {
    depth += 1;
    current = current.parentElement;
  }
  return depth;
}

function elementArea(element: Element): number {
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return Number.MAX_SAFE_INTEGER;
  return rect.width * rect.height;
}

function isVisible(element: Element): boolean {
  const html = element as HTMLElement;
  const style = getComputedStyle(element);
  if (
    style.display === "none" ||
    style.visibility === "hidden" ||
    style.visibility === "collapse" ||
    Number(style.opacity) === 0
  ) {
    return false;
  }
  const rect = html.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function headingForElement(element: Element): string {
  if (element.matches(HEADING_SELECTOR)) {
    return normalizeLine(element.textContent ?? "");
  }

  const inside = element.querySelector(HEADING_SELECTOR);
  if (inside) {
    const text = normalizeLine(inside.textContent ?? "");
    if (text) return text;
  }

  let current: Element | null = element;
  for (let depth = 0; current && depth < 4; depth += 1) {
    let sibling = current.previousElementSibling;
    let attempts = 0;
    while (sibling && attempts < 8) {
      if (sibling.matches(HEADING_SELECTOR)) {
        const text = normalizeLine(sibling.textContent ?? "");
        if (text) return text;
      }
      const nested = sibling.querySelector(HEADING_SELECTOR);
      if (nested) {
        const text = normalizeLine(nested.textContent ?? "");
        if (text) return text;
      }
      sibling = sibling.previousElementSibling;
      attempts += 1;
    }
    current = current.parentElement;
  }

  return "";
}

function selectorForElement(element: Element): string {
  if (element.id) {
    const idSelector = `#${cssEscape(element.id)}`;
    try {
      if (document.querySelectorAll(idSelector).length === 1) return idSelector;
    } catch {
      // Fall through to the path selector.
    }
  }

  const parts: string[] = [];
  let current: Element | null = element;
  while (current && current !== document.documentElement && parts.length < 14) {
    if (current.id) {
      const idSelector = `#${cssEscape(current.id)}`;
      try {
        if (document.querySelectorAll(idSelector).length === 1) {
          parts.unshift(idSelector);
          const candidate = parts.join(" > ");
          if (safeMatches(candidate, element)) return candidate;
        }
      } catch {
        // Keep building the nth-of-type path.
      }
    }

    let part = current.tagName.toLowerCase();
    const currentTag = current.tagName;
    const parent: Element | null = current.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(
        (sibling) => sibling.tagName === currentTag,
      );
      if (siblings.length > 1) {
        part += `:nth-of-type(${siblings.indexOf(current) + 1})`;
      }
    }
    parts.unshift(part);
    const candidate = parts.join(" > ");
    if (safeMatches(candidate, element)) return candidate;
    current = parent;
  }

  return parts.join(" > ");
}

function safeMatches(selector: string, element: Element): boolean {
  try {
    return document.querySelector(selector) === element;
  } catch {
    return false;
  }
}

function cssEscape(value: string): string {
  return typeof CSS !== "undefined" && typeof CSS.escape === "function"
    ? CSS.escape(value)
    : value.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

function fingerprint(): string {
  const parts: string[] = [`${location.hostname}/${pathKey()}`];
  let count = 0;

  const walk = (element: Element, depth: number) => {
    if (depth > 4 || count > 300) return;
    count += 1;
    if (EXCLUDED_SUBTREES.has(element.tagName)) return;
    const id = element.id ? `#${element.id}` : "";
    const classes = Array.from(element.classList)
      .slice(0, 3)
      .sort()
      .map((name) => `.${name}`)
      .join("");
    parts.push(`${depth}:${element.tagName.toLowerCase()}${id}${classes}`);
    for (const child of Array.from(element.children)) walk(child, depth + 1);
  };

  if (document.body) walk(document.body, 0);
  return hashString(parts.join("|"));
}

function pathKey(): string {
  const segments = location.pathname.split("/").filter(Boolean).filter(isMeaningfulPathSegment);
  return segments[0] ?? "root";
}

function isMeaningfulPathSegment(segment: string): boolean {
  return !/^\d+$/.test(segment) && !/^[0-9a-f-]{12,}$/i.test(segment) && !/^[0-9a-f]{8,}$/i.test(segment);
}

function pageTitle(): string {
  const title = normalizeLine(document.title);
  if (title) return title;
  const heading = document.querySelector("h1");
  return normalizeLine(heading?.textContent ?? "");
}

function textOf(element: Element): string {
  return (element as HTMLElement).innerText ?? element.textContent ?? "";
}

function normalizeLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function clampMaxChars(value: number): number {
  if (!Number.isFinite(value)) return 24_000;
  return Math.max(1000, Math.min(60_000, Math.floor(value)));
}
