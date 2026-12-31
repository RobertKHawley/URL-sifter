import { selectionTargetsAtPoint } from "./extract";
import type { PointSelection } from "./extract";
import type { ManualPickResult } from "../shared/types";

const STYLE_ID = "url-sifter-selection-style";
const HOVER_CLASS = "url-sifter-selection-hover";
const SELECTED_CLASS = "url-sifter-selection-selected";
const SELECTING_CLASS = "url-sifter-selecting";

export function pickTargetBoxes(
  targetName: string,
  targetDescription: string,
): Promise<ManualPickResult> {
  return new Promise((resolve) => {
    const selected = new Map<Element, string>();
    let hovered: Element | null = null;
    let hoverChain: PointSelection[] = [];
    let hoverIndex = 0;
    let settled = false;
    let dragging = false;
    let dragOffsetX = 0;
    let dragOffsetY = 0;
    let lastDragEndedAt = 0;

    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      html.${SELECTING_CLASS}, html.${SELECTING_CLASS} * { cursor: crosshair !important; }
      .${HOVER_CLASS} {
        outline: 3px dashed #f59e0b !important;
        outline-offset: 3px !important;
        box-shadow: 0 0 0 6px rgba(245, 158, 11, 0.16) inset !important;
      }
      .${SELECTED_CLASS} {
        outline: 3px solid #22c55e !important;
        outline-offset: 3px !important;
        box-shadow: 0 0 0 6px rgba(34, 197, 94, 0.14) inset !important;
      }
    `;
    document.head.append(style);
    document.documentElement.classList.add(SELECTING_CLASS);

    const panel = document.createElement("div");
    panel.setAttribute("data-url-sifter-selection-panel", "true");
    panel.style.cssText = [
      "position:fixed",
      "top:16px",
      "left:50%",
      "transform:translateX(-50%)",
      "z-index:2147483647",
      "width:min(660px, calc(100vw - 32px))",
      "padding:16px 18px",
      "border-radius:14px",
      "background:#0f172a",
      "color:#f8fafc",
      "box-shadow:0 18px 50px rgba(15, 23, 42, 0.45)",
      "font-family:system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      "font-size:14px",
      "line-height:1.45",
    ].join(";");

    const title = document.createElement("strong");
    title.textContent = `Select boxes for “${targetName}”`;
    title.style.cssText = "display:block;font-size:16px;margin-bottom:0;";

    const header = document.createElement("div");
    header.setAttribute("data-url-sifter-drag-handle", "true");
    header.setAttribute("title", "Drag to move this panel");
    header.style.cssText = [
      "display:flex",
      "align-items:flex-start",
      "gap:10px",
      "margin:-2px -2px 6px",
      "padding:2px",
      "cursor:move",
      "touch-action:none",
      "user-select:none",
    ].join(";");

    const grip = document.createElement("span");
    grip.textContent = "⠿";
    grip.setAttribute("aria-hidden", "true");
    grip.style.cssText =
      "color:#94a3b8;font-size:18px;line-height:1.1;flex:0 0 auto;margin-top:1px;";

    const headerCopy = document.createElement("div");
    headerCopy.style.cssText = "flex:1;min-width:0;";
    headerCopy.append(title);

    const dragHint = document.createElement("span");
    dragHint.textContent = "drag to move";
    dragHint.style.cssText =
      "color:#94a3b8;font-size:11px;white-space:nowrap;margin-top:3px;";
    header.append(grip, headerCopy, dragHint);

    const reason = document.createElement("div");
    reason.textContent =
      "Hover to highlight the most specific box under the cursor. If a larger box covers the one you want, press Tab or Shift+Tab to cycle overlapping boxes, then click to select or deselect. Use Site interrupted if this page is blocked or rate-limited; the run will pause so you can retry or skip it. Use Mark as error if no box contains the right text; no selector will be cached.";
    reason.style.cssText = "color:#cbd5e1;margin-bottom:8px;";

    const description = document.createElement("div");
    if (targetDescription.trim()) {
      description.textContent = `Target: ${targetDescription.trim()}`;
      description.style.cssText = "color:#94a3b8;font-size:12px;margin-bottom:10px;";
    }

    const boxCounter = document.createElement("div");
    boxCounter.setAttribute("data-url-sifter-box-counter", "true");
    boxCounter.style.cssText = "color:#fbbf24;font-size:12px;margin-bottom:6px;";

    const count = document.createElement("div");
    count.style.cssText = "color:#e2e8f0;font-size:12px;margin-bottom:12px;";

    const buttons = document.createElement("div");
    buttons.style.cssText = "display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;";

    const markError = document.createElement("button");
    markError.type = "button";
    markError.textContent = "Mark as error";
    markError.style.cssText = [
      buttonStyle(false),
      "margin-right:auto",
      "color:#fecaca",
      "border-color:#7f1d1d",
      "background:rgba(127,29,29,0.28)",
    ].join(";");

    const siteInterrupted = document.createElement("button");
    siteInterrupted.type = "button";
    siteInterrupted.textContent = "Site interrupted";
    siteInterrupted.style.cssText = [
      buttonStyle(false),
      "color:#fde68a",
      "border-color:#92400e",
      "background:rgba(146,64,14,0.28)",
    ].join(";");

    const skip = document.createElement("button");
    skip.type = "button";
    skip.textContent = "Skip target";
    skip.style.cssText = buttonStyle(false);

    const done = document.createElement("button");
    done.type = "button";
    done.textContent = "Use selection";
    done.style.cssText = buttonStyle(true);

    const updateCount = () => {
      count.textContent = `${selected.size} box${selected.size === 1 ? "" : "es"} selected.`;
      done.disabled = selected.size === 0;
      done.style.opacity = selected.size === 0 ? "0.5" : "1";
      done.style.cursor = selected.size === 0 ? "not-allowed" : "pointer";
    };

    const clearHover = () => {
      if (hovered) hovered.classList.remove(HOVER_CLASS);
      hovered = null;
    };

    const updateHover = (chain: PointSelection[], index: number) => {
      hoverChain = chain;
      hoverIndex =
        chain.length === 0 ? 0 : Math.min(Math.max(0, index), chain.length - 1);
      const next = chain[hoverIndex]?.element ?? null;
      if (next !== hovered) {
        clearHover();
        if (next) {
          hovered = next;
          hovered.classList.add(HOVER_CLASS);
        }
      }

      if (chain.length > 1) {
        boxCounter.textContent = `Box ${hoverIndex + 1} of ${chain.length} under the cursor. Press Tab / Shift+Tab to cycle.`;
      } else if (chain.length === 1) {
        boxCounter.textContent = "1 box under the cursor.";
      } else {
        boxCounter.textContent = "";
      }
    };

    const sameChain = (first: PointSelection[], second: PointSelection[]) =>
      first.length === second.length &&
      first.every((item, index) => item.element === second[index]?.element);

    const movePanel = (clientX: number, clientY: number) => {
      const width = panel.offsetWidth;
      const height = panel.offsetHeight;
      const left = Math.min(
        Math.max(8, clientX - dragOffsetX),
        Math.max(8, window.innerWidth - width - 8),
      );
      const top = Math.min(
        Math.max(8, clientY - dragOffsetY),
        Math.max(8, window.innerHeight - height - 8),
      );
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
      panel.style.transform = "none";
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!dragging) return;
      event.preventDefault();
      movePanel(event.clientX, event.clientY);
    };

    const onPointerUp = () => {
      if (!dragging) return;
      dragging = false;
      lastDragEndedAt = Date.now();
      document.removeEventListener("pointermove", onPointerMove, true);
      document.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("pointercancel", onPointerUp, true);
    };

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target as Element | null;
      if (target?.closest("button, a, input, textarea, select")) return;
      const rect = panel.getBoundingClientRect();
      dragOffsetX = event.clientX - rect.left;
      dragOffsetY = event.clientY - rect.top;
      dragging = true;
      clearHover();
      panel.style.left = `${rect.left}px`;
      panel.style.top = `${rect.top}px`;
      panel.style.transform = "none";
      event.preventDefault();
      document.addEventListener("pointermove", onPointerMove, true);
      document.addEventListener("pointerup", onPointerUp, true);
      document.addEventListener("pointercancel", onPointerUp, true);
    };

    const finish = (result: ManualPickResult) => {
      if (settled) return;
      settled = true;
      document.removeEventListener("mousemove", onMouseMove, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointermove", onPointerMove, true);
      document.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("pointercancel", onPointerUp, true);
      header.removeEventListener("pointerdown", onPointerDown);
      clearHover();
      for (const element of selected.keys()) element.classList.remove(SELECTED_CLASS);
      document.documentElement.classList.remove(SELECTING_CLASS);
      panel.remove();
      style.remove();
      resolve({
        ...result,
        selectors: [...new Set(result.selectors.filter((selector) => selector.trim()))],
      });
    };

    const onMouseMove = (event: MouseEvent) => {
      if (dragging) return;
      if (panel.contains(event.target as Node)) {
        // Keep the last page hover so Tab still works after moving to the panel.
        return;
      }
      const chain = selectionTargetsAtPoint(event.clientX, event.clientY);
      updateHover(chain, sameChain(chain, hoverChain) ? hoverIndex : 0);
    };

    const onClick = (event: MouseEvent) => {
      if (dragging) return;
      if (Date.now() - lastDragEndedAt < 200) return;
      if (panel.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();

      const chain = selectionTargetsAtPoint(event.clientX, event.clientY);
      if (chain.length === 0) return;
      const index = sameChain(chain, hoverChain)
        ? Math.min(hoverIndex, chain.length - 1)
        : 0;
      const picked = chain[index]!;
      if (selected.has(picked.element)) {
        selected.delete(picked.element);
        picked.element.classList.remove(SELECTED_CLASS);
      } else {
        selected.set(picked.element, picked.selector);
        picked.element.classList.add(SELECTED_CLASS);
      }
      updateHover(chain, index);
      updateCount();
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish({ status: "skipped", selectors: [] });
        return;
      }
      const forward =
        (event.key === "Tab" && !event.shiftKey) ||
        event.key === "]" ||
        event.key === "ArrowDown";
      const backward =
        (event.key === "Tab" && event.shiftKey) ||
        event.key === "[" ||
        event.key === "ArrowUp";
      if (!forward && !backward) return;
      if (hoverChain.length <= 1) return;
      event.preventDefault();
      const nextIndex =
        (hoverIndex + (forward ? 1 : -1) + hoverChain.length) % hoverChain.length;
      updateHover(hoverChain, nextIndex);
    };

    done.addEventListener("click", () =>
      finish({ status: "selected", selectors: [...selected.values()] }),
    );
    skip.addEventListener("click", () => finish({ status: "skipped", selectors: [] }));
    siteInterrupted.addEventListener("click", () =>
      finish({ status: "interrupted", selectors: [] }),
    );
    markError.addEventListener("click", () => {
      if (
        !window.confirm(
          "Mark this listing as an error? No selector will be cached, and this page will be recorded as an error.",
        )
      ) {
        return;
      }
      finish({
        status: "error",
        selectors: [],
        message: "No selector was cached.",
      });
    });
    header.addEventListener("pointerdown", onPointerDown);

    buttons.append(markError, siteInterrupted, skip, done);
    panel.append(header, reason);
    if (targetDescription.trim()) panel.append(description);
    panel.append(boxCounter, count, buttons);
    document.body.append(panel);
    updateCount();

    document.addEventListener("mousemove", onMouseMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown, true);
  });
}

function buttonStyle(primary: boolean): string {
  return [
    "appearance:none",
    "border:1px solid " + (primary ? "#22c55e" : "#475569"),
    "background:" + (primary ? "#16a34a" : "transparent"),
    "color:#f8fafc",
    "border-radius:8px",
    "padding:7px 12px",
    "font:inherit",
    "font-weight:600",
    "cursor:pointer",
  ].join(";");
}
