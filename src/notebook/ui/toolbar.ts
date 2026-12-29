/* The notebook toolbar: Ennous's (its notebook/ui/toolbar.ts), without
 * split, grab and bookmarks. One bar, grouped by what the tools are for:
 * choose (select, lasso), add (text, drag area, brainstorm), draw (the
 * brush, the highlighter, slice, erase), and the layers at its end.
 * drawing/tool-panel.ts adds the grip, the lasso and the drawing tools,
 * finding their places by `data-nb-tool` and `data-nb-end`.
 *
 * It can be dragged to the top, the bottom, the left, or anywhere. On a
 * phone it stays along the foot of the page, above the app's own buttons
 * (styles/jot-notebook.css).
 */

import type { DrawingState } from "../state";
import type { Tool } from "../types";
import { h } from "./dom-helpers";
import { visibleInsets } from "./visible-insets";
import { toolButton } from "./tool-button";
import { createLayersPanel } from "../drawing/layers-panel";

interface ToolDef { iconName: string; label: string; tool: Tool | "brainstorm"; shortcut: string }

const TOOLS: ToolDef[] = [
  { iconName: "select", label: "Select", tool: "select", shortcut: "1" },
  { iconName: "text", label: "Text", tool: "text", shortcut: "T" },
  { iconName: "drag-area", label: "Drag Area", tool: "drag-area", shortcut: "A" },
  { iconName: "brainstorm", label: "Brainstorm", tool: "brainstorm", shortcut: "B" },
];

/** Where a new group starts. */
const GROUP_STARTS = new Set(["text"]);

const EDGE_PAD = 20;

export function createToolbar(state: DrawingState): HTMLElement {
  const buttons = new Map<string, HTMLButtonElement>();

  function makeBtn(def: ToolDef): HTMLButtonElement {
    const btn = toolButton(def, () => {
      if (state.isPanning) { state.isPanning = false; state.notify("isPanning"); }
      if (def.tool === "brainstorm") {
        state.brainstormMode = !state.brainstormMode;
        if (state.brainstormMode) { state.tool = "text"; state.notify("tool"); }
        state.notify("brainstormMode");
        return;
      }
      if (def.tool === "drag-area" && state.wrapSelectionInDragArea()) {
        return;
      }
      state.tool = def.tool;
      state.brainstormMode = false;
      state.notify("tool");
      state.notify("brainstormMode");
    });
    // How createDrawingToolPanel finds where the lasso goes.
    btn.dataset.nbTool = def.tool;
    buttons.set(def.tool, btn);
    return btn;
  }

  const end = h("hr");
  end.dataset.nbEnd = "";
  const container = h("div", {
    cls: "notebook-toolbar ui ui-float ui-bar",
    attrs: { role: "toolbar", "aria-label": "Notebook tools" },
    children: [
      ...TOOLS.flatMap((def) => (GROUP_STARTS.has(def.tool) ? [h("hr"), makeBtn(def)] : [makeBtn(def)])),
      end,
      createLayersPanel(state).root,
    ],
  });

  // It centres on its parent, which the sidebar makes narrower without
  // the window changing. Lazily: the bar isn't in it yet.
  let observedParent: HTMLElement | null = null;
  let parentRO: ResizeObserver | null = null;
  function ensureParentObserver() {
    const parentEl = container.parentElement;
    if (!parentEl || parentEl === observedParent || typeof ResizeObserver === "undefined") return;
    parentRO?.disconnect();
    observedParent = parentEl;
    parentRO = new ResizeObserver(() => update());
    parentRO.observe(parentEl);
  }

  const onPhone = () => document.documentElement.classList.contains("narrow");

  function update() {
    ensureParentObserver();
    for (const [key, btn] of buttons) {
      const active = key === "brainstorm" ? state.brainstormMode : state.tool === key && !state.brainstormMode;
      btn.setAttribute("aria-pressed", String(active));
    }
    if (onPhone()) {
      container.removeAttribute("style");
      container.classList.remove("is-compact", "is-vertical");
      return;
    }
    container.style.left = "auto";
    container.style.right = "auto";
    container.style.top = "auto";
    container.style.bottom = "auto";
    container.style.transform = "none";

    const parentEl = container.parentElement;
    const ins = visibleInsets(state, parentEl);
    const leftInset = ins.left;
    const rightInset = ins.right;
    const topInset = ins.top;
    const bottomInset = ins.bottom;
    const offset = state.drawingToolbarOffset || { x: 0, y: 0 };
    const parentW = parentEl?.clientWidth || window.innerWidth;
    const parentH = parentEl?.clientHeight || window.innerHeight;
    const usableW = Math.max(0, parentW - leftInset - rightInset);
    const usableH = Math.max(0, parentH - topInset - bottomInset);

    // Smaller buttons, on two rows, when the bar would come close to the
    // edges at its full size — or the canvas is too short to have it and
    // still leave room under it (a shallow pane). A bar at the side needs
    // it in a low window, or a very narrow host.
    const vertical = state.drawingToolbarVertical;
    const count = (sel: string) => container.querySelectorAll(sel).length;
    const touch = window.matchMedia("(pointer: coarse)").matches;
    const natural = count("button") * (touch ? 38 : 34) + count("hr") * 11;
    const compact = vertical ? parentW < 120 || natural > parentH - 2 * EDGE_PAD : natural > usableW - 40 || parentH < 180;
    container.classList.toggle("is-compact", compact);
    container.classList.toggle("is-vertical", vertical);

    // Edge-anchored positions add env(safe-area-inset-*) so the bar
    // clears the iOS notch / status bar (top) and home indicator
    // (bottom) instead of hiding underneath them. env() resolves to 0
    // on desktop, so these are no-ops off-device. A pane-hosted canvas
    // skips them entirely — its edges are interior, not the screen's.
    const safe = (side: "top" | "bottom" | "left", px: number) =>
      state.paneHosted ? `${px}px` : `calc(env(safe-area-inset-${side}, 0px) + ${px}px)`;
    switch (state.drawingToolbarPosition) {
      case "left": {
        container.style.top = (topInset + usableH / 2) + "px";
        container.style.transform = "translateY(-50%)";
        container.style.left = safe("left", leftInset + 16);
        break;
      }
      case "bottom": {
        const center = leftInset + usableW / 2;
        container.style.left = center + "px";
        container.style.transform = "translateX(-50%)";
        container.style.bottom = safe("bottom", EDGE_PAD + bottomInset);
        break;
      }
      case "custom": {
        const center = leftInset + usableW / 2;
        container.style.left = (center + offset.x) + "px";
        container.style.transform = "translateX(-50%)";
        container.style.top = safe("top", EDGE_PAD + topInset + offset.y);
        break;
      }
      case "top":
      default: {
        const center = leftInset + usableW / 2;
        container.style.left = center + "px";
        container.style.transform = "translateX(-50%)";
        container.style.top = safe("top", EDGE_PAD + topInset);
        break;
      }
    }
  }

  state.addEventListener("change", update);
  window.addEventListener("resize", update);
  update();
  return container;
}
