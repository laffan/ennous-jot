/**
 * The notebook half of a session: one canvas, made when a notebook is
 * opened and gone when it is put down. session.js keeps it; this says what
 * there is to keep, and when is a good time.
 */
/* global localStorage */
import { NotesCanvas, setNotebookPencilOnly, toggleNotebookEraser } from "../notebook/notes-canvas.ts";
import { assembleNotebookContent, decodeNotebookContent, encodeNotebookBody } from "../notebook/notebook-content.ts";
import { computeNotebookSettings } from "../notebook/notebook-style-settings.js";
import { canvasToScreen, getShapeBounds } from "../notebook/utils.ts";
import { onPencilTap } from "./native.js";
import { matchesIn } from "./search-match.js";

/** Ennous's first brush and its highlighter, so a stroke drawn here is
 *  one it has the brush for. */
const PENS = {
  notebookBrush: { brushId: "brush-1", color: "auto", size: 3, streamline: 0.35, spacing: 0.12, mode: "normal" },
  notebookHighlighter: { brushId: "brush-highlighter", color: "#fde047", size: 20, streamline: 0.35, spacing: 0.12, mode: "highlighter" },
};
const PEN_SEEN = "jot.pencil";
const VIEWS = "jot.views";
/** There is no list of layers here, so one that was hidden or locked where
 *  there is shows, and can be drawn on. */
const openLayers = (layers) => layers?.map((l) => ({ ...l, hidden: false, locked: false }));

export async function createNotebookHalf(state, schedule) {
  const container = document.getElementById("notebook-container");
  let canvas = null;
  let locked = false;
  let background = null; // what this notebook says for itself
  let body = null; // its shapes as text, until one changes
  let text = ""; // the whole of it as it was read or last written, until something changes
  let penTimer = null;
  let mounting = false;

  // ---- What it looks like ----
  function dress() {
    if (!canvas) return;
    canvas.applySettings(computeNotebookSettings(state));
    if (background) dressPage();
  }
  function dressPage() {
    const s = canvas.state;
    if (background.pattern) s.backgroundPattern = background.pattern;
    if (typeof background.spacing === "number") s.gridSpacing = background.spacing;
    if (typeof background.opacity === "number") s.gridOpacity = background.opacity;
    if (typeof background.rotationEnabled === "boolean") s.setCanvasRotationEnabled(background.rotationEnabled);
    if (typeof background.snapToGrid === "boolean") s.setSnapToGrid(background.snapToGrid);
    if (typeof background.snapGridSize === "number") s.setSnapGridSize(background.snapGridSize);
    s.notify("theme");
  }
  // The canvas is told its shapes changed whenever it is dressed, and that
  // is no change to keep: any setting, the item last opened among them,
  // would save the notebook again and bring it to the top of the list. In
  // a turn of its own, so that no real change is waiting to be told of too.
  let dressing = false;
  const redress = () => queueMicrotask(() => {
    dressing = true;
    dress();
    queueMicrotask(() => { dressing = false; });
  });
  state.on("theme-changed", redress);
  state.on("settings-changed", redress);
  document.addEventListener("notebook-bg-changed", (e) => {
    const { state: of, pattern, spacing, opacity, rotationEnabled, snapToGrid, snapGridSize } = e.detail || {};
    if (!canvas || (of && of !== canvas.state)) return;
    background = { pattern, spacing, opacity, rotationEnabled, snapToGrid, snapGridSize };
    changed();
  });

  // ---- What there is to keep ----
  /** Writing waits for the hand to lift: a save in the middle of a stroke
   *  is long enough to lose points of it. */
  function changed() {
    if (!canvas || locked) return;
    text = null;
    if (canvas.isStrokeInFlight()) { setTimeout(changed, 300); return; }
    schedule();
  }
  container.addEventListener("notebook-change", () => {
    if (mounting || dressing) return;
    body = null;
    changed();
  });

  function encode() {
    const s = canvas.state;
    body ??= encodeNotebookBody({ shapes: s.shapes, layers: s.layers, flowEdges: s.flowchart.serialize(), bookmarks: s.bookmarks, splits: s.splits, proof: s.proof });
    return assembleNotebookContent(body, s.camera, {
      pattern: s.backgroundPattern, spacing: s.gridSpacing, opacity: s.gridOpacity,
      rotationEnabled: s.canvasRotationEnabled, snapToGrid: s.snapToGrid, snapGridSize: s.snapGridSize,
    });
  }

  // ---- The two pens, kept as they were left ----
  function pens() {
    return Object.entries(PENS).map(([key, usual]) => ({ ...usual, ...(state.settings[key] || {}) }));
  }
  function keepPens() {
    const [notebookBrush, notebookHighlighter] = canvas.state.brushSlots.map((s) => ({ ...s }));
    void state.updateSettings({ notebookBrush, notebookHighlighter });
  }

  // ---- Where the page was left ----
  // On this device, and not in the notebook: looking round one is no
  // change to it, and shouldn't bring it to the top of the list.
  const views = () => JSON.parse(localStorage.getItem(VIEWS) || "[]");
  function keepView(id) {
    if (!id || !canvas) return;
    const { x, y, zoom, rotation } = canvas.state.camera;
    localStorage.setItem(VIEWS, JSON.stringify([[id, { x, y, zoom, ...(rotation ? { rotation } : {}) }], ...views().filter(([of]) => of !== id)].slice(0, 60)));
  }

  // ---- The Pencil ----
  // Fingers draw until a Pencil has; from then on they move the page.
  if (localStorage.getItem(PEN_SEEN)) setNotebookPencilOnly(true);
  container.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "pen" || localStorage.getItem(PEN_SEEN)) return;
    localStorage.setItem(PEN_SEEN, "1");
    setNotebookPencilOnly(true);
  }, true);
  void onPencilTap(() => { if (state.surface === "notebook") toggleNotebookEraser(); });

  state.on("notebook-undo", () => canvas?.state.undo());
  state.on("notebook-redo", () => canvas?.state.redo());

  // ---- What a search found ----
  let shown = null; // the box last gone to
  /** A box over each shape with the words in it. The words themselves are
   *  paint, and can't be lit one by one. */
  function light(shapes) {
    const { state: s } = canvas;
    for (const shape of shapes) {
      const b = getShapeBounds(shape, s.fontFamily);
      const at = [[b.minX, b.minY], [b.maxX, b.minY], [b.minX, b.maxY], [b.maxX, b.maxY]].map(([x, y]) => canvasToScreen({ x, y }, s.camera));
      const [left, top] = [Math.min(...at.map((p) => p.x)), Math.min(...at.map((p) => p.y))];
      const box = document.createElement("div");
      box.className = `jot-nb-match${shape.id === shown ? " is-here" : ""}`;
      Object.assign(box.style, { left: `${left - 4}px`, top: `${top - 4}px`, width: `${Math.max(...at.map((p) => p.x)) - left + 8}px`, height: `${Math.max(...at.map((p) => p.y)) - top + 8}px` });
      container.append(box);
    }
  }
  const unlight = () => { for (const box of container.querySelectorAll(".jot-nb-match")) box.remove(); };
  container.addEventListener("pointerdown", unlight, true);

  function destroy() {
    unlight();
    shown = null;
    clearTimeout(penTimer);
    canvas?.destroy();
    canvas = null;
  }

  return {
    get canvas() { return canvas; },

    async mount(content, opts = {}) {
      destroy();
      mounting = true;
      locked = !!opts.locked;
      background = null;
      body = null;
      text = content; // never the last one's, whenever it is asked for
      container.classList.remove("hidden");
      const s = state.settings;
      const shortcuts = Object.fromEntries(Object.entries(s).filter(([key]) => key.startsWith("shortcutNb")));
      canvas = new NotesCanvas(container, { shortcuts: { ...shortcuts, shortcutNbSplit: "", shortcutNbGrab: "" }, slots: pens() });
      const found = decodeNotebookContent(content);
      if (!found && content.trim()) { locked = true; text = content; mounting = false; throw new Error("This notebook couldn't be read. It is left as it is."); }
      if (found) {
        canvas.loadShapes(found.shapes, openLayers(found.layers), undefined, { splits: found.splits, proof: found.proof || null, bookmarks: found.bookmarks, flowEdges: found.flowEdges });
        const view = views().find(([id]) => id === opts.id)?.[1] || found.camera;
        if (view) {
          canvas.state.camera = { ...view };
          canvas.state.notify("camera");
          canvas.state.rebasePinAnchor();
        }
        background = found.background ? { ...found.background } : null;
      }
      dress();
      container.inert = locked;
      const made = canvas;
      canvas.state.addEventListener("change", (e) => {
        if (!e.detail?.keys?.includes("brushSlots") || canvas !== made) return;
        clearTimeout(penTimer);
        penTimer = setTimeout(keepPens, 500);
      });
      // A new page is for drawing or writing on at once.
      if (!content) {
        canvas.state.tool = "pen";
        canvas.state.setDrawingSubTool("draw");
        canvas.state.notify("tool");
        canvas.state.notify("drawingMode");
      }
      // What loading set off is not a change to keep.
      await Promise.resolve();
      text = content;
      mounting = false;
    },

    unmount(id) {
      keepView(id);
      destroy();
      container.classList.add("hidden");
      container.inert = false;
    },

    /** The same notebook, changed on another device. This one's own undo
     *  steps back over it, and its view stays where it is. */
    async receive(content) {
      const found = decodeNotebookContent(content);
      if (!canvas || !found) return;
      mounting = true;
      canvas.mirrorContent({ ...found, layers: openLayers(found.layers), bookmarks: Array.isArray(found.bookmarks) ? found.bookmarks : undefined, proof: found.proof || null });
      if (found.background) { background = { ...found.background }; dressPage(); }
      await Promise.resolve();
      body = null;
      text = content;
      mounting = false;
    },

    /** Bring what a search found into view and light it: the "first", or
     *  the "next" after the last one shown. "" puts the light out. */
    light(query, go = "") {
      if (!canvas) return;
      unlight();
      if (!query || !go) return;
      const all = canvas.state.shapes.filter((shape) => shape.text && matchesIn(shape.text, query).length);
      if (!all.length) return;
      const next = (go === "next" ? all.findIndex((shape) => shape.id === shown) + 1 : 0) % all.length;
      shown = all[next].id;
      canvas.state.focusShape(shown);
      canvas.state.selectedIds = new Set();
      canvas.state.notify("selectedIds");
      light(all);
      // The boxes don't move with the page, so they go when it does. Its
      // move just now is told of at the end of this turn.
      const { state: s } = canvas;
      queueMicrotask(() => s.addEventListener("change", function moved(e) {
        if (!e.detail?.keys?.includes("camera")) return;
        s.removeEventListener("change", moved);
        unlight();
      }));
    },

    content: () => (text ??= canvas ? encode() : ""),
    /** Whether `content` is a page nothing was put on. */
    isEmpty(content) {
      const found = decodeNotebookContent(content);
      return found ? !found.shapes.length : !content.trim();
    },
  };
}
