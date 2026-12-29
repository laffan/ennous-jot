/**
 * The two pens on the toolbar: a brush and a highlighter. Each button
 * shows a short stroke in its own colour. Tapping one draws with it; the
 * strip that hangs from the bar (mini-palette.ts) has its colour and size.
 * With strokes selected, tapping one restyles them to it.
 */
import type { DrawingState } from "../state";
import type { DrawingLayer } from "./drawing-layer";
import { h } from "../ui/dom-helpers";
import { createMiniPalette } from "./mini-palette";

const NAMES = ["Brush", "Highlighter"];

export interface BrushSlotsHandle {
  buttons: HTMLElement[];
  /** Outside the bar, so that the bar can clip; append it to the canvas
   *  container. */
  miniPalette: HTMLElement;
}

export function createBrushSlots(state: DrawingState, layer: DrawingLayer, bar: HTMLElement): BrushSlotsHandle {
  const drawing = () => state.tool === "pen" && state.drawingSubTool === "draw";

  function pick(i: number): void {
    if (layer.hasSelection()) {
      const { brushId, color, size, mode } = state.brushSlots[i];
      const before = layer.snapshotSelectedStyle();
      layer.applyStyleToSelection({ brushId, color, size, mode });
      layer.commitStyleHistory(before);
    }
    if (state.isPanning) { state.isPanning = false; state.notify("isPanning"); }
    state.brainstormMode = false;
    if (state.tool !== "pen") {
      state.tool = "pen";
      state.notify("tool");
      state.notify("drawingMode");
    }
    if (state.drawingSubTool !== "draw") state.setDrawingSubTool("draw");
    state.setActiveBrushSlot(i);
  }

  const buttons = state.brushSlots.map((_, i) => h("button", {
    cls: "ui-icon-button nb-brush",
    title: NAMES[i],
    attrs: { type: "button", "aria-label": NAMES[i] },
    children: [document.createElement("canvas")],
    onClick: () => pick(i),
  }));
  const redraw = () => buttons.forEach((btn, i) => {
    const slot = state.brushSlots[i];
    const canvas = btn.firstElementChild as HTMLCanvasElement;
    btn.setAttribute("aria-pressed", String(drawing() && i === state.activeBrushSlot));
    // Not laid out yet: the observer draws it once it has a size.
    if (canvas.clientWidth) layer.renderDemoStroke(canvas, { ...slot, size: Math.min(9, 2.5 + slot.size * 0.35) }, { wave: !slot.straightLine, inset: 2 });
  });
  const observer = new ResizeObserver(redraw);
  for (const btn of buttons) observer.observe(btn.firstElementChild!);

  const mini = createMiniPalette({ state, layer, bar, buttons, isEditing: () => false });
  state.addEventListener("change", ((e: CustomEvent) => {
    const keys: string[] = e.detail?.keys || [];
    if (["activeBrushSlot", "brushSlots", "theme", "drawingSubTool", "tool"].some((k) => keys.includes(k))) redraw();
    // The bar settles its own place a frame later (toolbar.ts).
    mini.update();
    requestAnimationFrame(mini.update);
  }) as EventListener);
  layer.onBrushAtlasLoaded(redraw);
  redraw();
  requestAnimationFrame(mini.update);

  return { buttons, miniPalette: mini.root };
}
