/**
 * The notebook on screen: Ennous's canvas (its notebook/notes-canvas.ts)
 * with what Jot has a use for. The page, the drawing layer over it, the
 * text box, the selection's toolbar and the tools; without the shelf, the
 * splits and grabs, bookmarks, cards, outlines and proofs. What a notebook
 * from Ennous has of those is drawn where the renderer draws it, and is
 * written back as it was found.
 */
import type { Camera, DrawingSlot, Shape } from "./types";
import type { BackgroundPattern } from "./state";
import type { AppearanceMode } from "./themes";
import { DrawingState } from "./state";
import { render } from "./renderer";
import { bindInputEvents, type NotebookShortcuts } from "./input-handler";
import { createToolbar } from "./ui/toolbar";
import { createReorderBanner } from "./ui/reorder-banner";
import { createSelectionToolbar } from "./ui/selection-toolbar";
import { createTextEditor } from "./ui/text-editor";
import { createBrainstormInput } from "./ui/brainstorm-input";
import { createHighlightColorPicker } from "./ui/highlight-color-picker";
import { createBgSettingsFixedButton } from "./ui/bg-settings-fixed-button";
import { createDrawingLayer } from "./drawing/drawing-layer";
import type { DrawingLayer } from "./drawing/drawing-layer";
import { createDrawingToolPanel } from "./drawing/tool-panel";
import { installScrollGuard } from "./scroll-guard";
import { writeCanvasPasteboard } from "./graph-pasteboard";
import { CanvasImages } from "./canvas-images";

const appSettings = () => (window as unknown as {
  __ennousState__?: { settings?: { flagColors?: Record<string, string>; touchMode?: boolean } };
}).__ennousState__?.settings;

/** The one that is open. The clipboard and the history keys go to it. */
let active: NotesCanvas | null = null;
export const getActiveNotebookState = (): DrawingState | null => active?.state ?? null;

/** Once a Pencil has touched the page, only it draws, and fingers move
 *  the page. */
let pencilOnly = false;
export function setNotebookPencilOnly(on: boolean): void {
  pencilOnly = on;
  active?.applyPencilOnly(on);
}

/** The Pencil's double-tap: between the eraser last used and the brush.
 *  From any other tool it picks the brush up. */
let lastEraser: "erase" | "slice" = "erase";
export function toggleNotebookEraser(): void {
  const s = active?.state;
  if (!s) return;
  if (s.tool !== "pen") {
    if (s.drawingToolbarMinimized) { s.setDrawingToolbarMinimized(false); return; }
    s.setDrawingSubTool("draw");
    s.tool = "pen";
    s.notify("tool");
    s.notify("drawingMode");
  } else {
    s.setDrawingSubTool(s.drawingSubTool === "erase" || s.drawingSubTool === "slice" ? "draw" : lastEraser);
  }
}

const isField = (el: Element | null) => !!el && ((el as HTMLElement).isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

document.addEventListener("copy", (e: ClipboardEvent) => {
  if (active && !isField(document.activeElement)) active.handleCopy(e);
});

export class NotesCanvas {
  readonly container: HTMLElement;
  readonly state: DrawingState;

  private canvas: HTMLCanvasElement;
  private images: CanvasImages;
  private drawingLayer: DrawingLayer;
  private rafId = 0;
  private needsRender = true;
  private cleanups: (() => void)[] = [];

  constructor(container: HTMLElement, { shortcuts, slots }: { shortcuts?: Partial<NotebookShortcuts>; slots?: DrawingSlot[] } = {}) {
    this.container = container;
    this.state = new DrawingState();
    const state = this.state;
    if (slots) state.brushSlots = slots;
    // Pulled in by the Pencil and by the state's own "new notebook" paths:
    // the first of the two is the brush.
    state.activeBrushSlot = 0;
    // The app's own face, for the controls; what is written on the page
    // asks for its own.
    container.style.fontFamily = "var(--ui-font-family)";

    this.canvas = document.createElement("canvas");
    Object.assign(this.canvas.style, { position: "absolute", top: "0", left: "0", width: "100%", height: "100%", touchAction: "none" });
    container.appendChild(this.canvas);
    state.canvasEl = this.canvas;
    this.images = new CanvasImages(state, this.canvas, this.scheduleRender);
    // There are no cards here, so ⌘ makes none.
    const doubleClick = state.handleDoubleClick.bind(state);
    state.handleDoubleClick = (e: MouseEvent) => { if (!e.metaKey && !e.ctrlKey) doubleClick(e); };
    this.cleanups.push(bindInputEvents(this.canvas, state, shortcuts));

    const cursors: Record<string, string> = { select: "default", text: "text", "drag-area": "crosshair" };
    state.addEventListener("change", ((e: CustomEvent) => {
      const keys: string[] = e.detail?.keys || [];
      const cursor = state.isPanning ? "grab" : state.brainstormMode ? "default" : cursors[state.tool] || "default";
      if (this.canvas.style.cursor !== cursor) this.canvas.style.cursor = cursor;
      this.images.sync();
      const sub = state.drawingSubTool;
      if (keys.includes("drawingSubTool") && (sub === "erase" || sub === "slice")) lastEraser = sub;
      container.style.background = state.canvasBackgroundOverride || state.theme.canvasBackground;
    }) as EventListener);

    // Two fingers pan and zoom while a drawing tool has the page: the
    // engine owns the touches then, and says what they did.
    // Frame of reference for the multi-touch gesture that's currently
    // active. Pan and pinch both run off the same start camera so a
    // combined spread+drift produces one coherent transform — the
    // world point under the gesture's start midpoint stays under the
    // user's current midpoint.
    let touchGestureCamStart: Camera | null = null;
    let touchPinchStartMid = { x: 0, y: 0 };
    let touchPinchStartDist = 0;
    let touchPinchStartAngle = 0;
    let touchPinching = false;
    // Zoom + rotation each engage with their own hysteresis inside the
    // pinch stream, mirroring input-handler.ts's PINCH_ENGAGE_PX: until
    // the spread (or pair angle) drifts deliberately, the gesture is a
    // pure midpoint pan. Every engagement rebaselines the start refs to
    // the current frame so the camera continues from where it is — no
    // snap-back to the gesture-start position.
    let touchZoomEngaged = false;
    let touchRotateEngaged = false;
    const TOUCH_ZOOM_ENGAGE_PX = 12;
    const TOUCH_ROTATE_ENGAGE_RAD = 0.15;
    const angDelta = (a: number, b: number) => {
      const d = a - b;
      return Math.atan2(Math.sin(d), Math.cos(d));
    };
    this.drawingLayer = createDrawingLayer({
      container,
      state: state as unknown as import("./drawing/sync-shim").ShimState,
      theme: state.theme,
      camera: state.camera,
      onTouchGestureStart: () => {
        // Every burst starts from a clean frame. The pan and pinch
        // handlers below share `touchGestureCamStart` and `touchPinching`,
        // and the pan handler defers to the pinch outright — so a
        // `touchPinching` left standing by a burst that ended without its
        // end callback (iPadOS has several such paths: palm rejection, a
        // system edge swipe, a cancelled contact) silently killed
        // two-finger panning from then on. Tying the frame's lifetime to
        // the burst rather than to matched start/end pairs caps the cost
        // of any such leak at the gesture it happened in.
        touchGestureCamStart = null;
        touchPinching = false;
        touchZoomEngaged = false;
        touchRotateEngaged = false;
      },
      onTouchPanStart: () => {
        if (!touchGestureCamStart) touchGestureCamStart = { ...state.camera };
      },
      onTouchPanMove: (dx, dy) => {
        if (!touchGestureCamStart) return;
        // Pinch path owns the camera while it's active — the pinch
        // formula already accounts for midpoint translation.
        if (touchPinching) return;
        state.camera = {
          x: touchGestureCamStart.x + dx,
          y: touchGestureCamStart.y + dy,
          zoom: touchGestureCamStart.zoom,
          rotation: touchGestureCamStart.rotation,
        };
        state.notify("camera");
      },
      onTouchPanEnd: () => {
        if (!touchPinching) touchGestureCamStart = null;
      },
      onTouchPinchStart: (mid, dist, angle) => {
        // Rebaseline the shared gesture frame at the engage instant.
        // The pan path has usually been moving the camera since
        // pan-start; keeping the original camStart here snapped the
        // camera back to its pre-pan position the moment the spread
        // drifted 12 px — the "two-finger pan doesn't work in pen
        // mode" bug.
        touchGestureCamStart = { ...state.camera };
        touchPinchStartMid = mid;
        touchPinchStartDist = dist;
        touchPinchStartAngle = angle;
        touchZoomEngaged = false;
        touchRotateEngaged = false;
        touchPinching = true;
      },
      onTouchPinchMove: (mid, dist, angle) => {
        if (!touchGestureCamStart || touchPinchStartDist <= 0) return;
        // Zoom + rotation hysteresis. Each engagement rebaselines every
        // start ref to the current frame so the transform continues
        // seamlessly from the camera's present state.
        const rebase = () => {
          touchGestureCamStart = { ...state.camera };
          touchPinchStartMid = mid;
          touchPinchStartDist = dist;
          touchPinchStartAngle = angle;
        };
        if (!touchZoomEngaged && Math.abs(dist - touchPinchStartDist) > TOUCH_ZOOM_ENGAGE_PX) {
          rebase();
          touchZoomEngaged = true;
        }
        if (state.canvasRotationEnabled && !touchRotateEngaged &&
            Math.abs(angDelta(angle, touchPinchStartAngle)) > TOUCH_ROTATE_ENGAGE_RAD) {
          rebase();
          touchRotateEngaged = true;
        }
        const cs = touchGestureCamStart;
        // Match the wheel handler's zoom envelope: [0.25, 1].
        const rawScale = touchZoomEngaged && touchPinchStartDist > 1 ? dist / touchPinchStartDist : 1;
        const newZoom = Math.min(1, Math.max(0.25, cs.zoom * rawScale));
        const k = newZoom / cs.zoom;
        const dTheta = touchRotateEngaged ? angDelta(angle, touchPinchStartAngle) : 0;
        // One coherent transform: the world point that was under the
        // start midpoint stays under the current midpoint while zoom
        // scales and (opt-in) rotation turns about it. With k = 1 and
        // dTheta = 0 this reduces to a pure midpoint pan.
        const vx = touchPinchStartMid.x - cs.x;
        const vy = touchPinchStartMid.y - cs.y;
        const cos = Math.cos(dTheta), sin = Math.sin(dTheta);
        state.camera = {
          x: mid.x - k * (vx * cos - vy * sin),
          y: mid.y - k * (vx * sin + vy * cos),
          zoom: newZoom,
          rotation: dTheta !== 0 ? (cs.rotation || 0) + dTheta : cs.rotation,
        };
        state.notify("camera");
      },
      onTouchPinchEnd: () => {
        touchPinching = false;
        touchZoomEngaged = false;
        touchRotateEngaged = false;
        touchGestureCamStart = null;
      },
    });
    const layer = this.drawingLayer;
    layer.setLassoHoldMs(state.lassoHoldMs);
    state.addEventListener("change", ((e: CustomEvent) => {
      const keys: string[] = e.detail?.keys || [];
      if (keys.includes("camera")) layer.setCamera(state.camera);
      if (keys.includes("theme")) layer.setTheme(state.theme);
      if (keys.includes("drawingMode") || keys.includes("tool") || keys.includes("isPanning")) {
        // While the page is being moved the canvas has the pointer, in
        // the pen too.
        layer.setInputEnabled(state.drawingMode && !state.isPanning);
        layer.setDrawingActive(state.drawingMode);
      }
      if (keys.includes("lassoHoldMs")) layer.setLassoHoldMs(state.lassoHoldMs);
    }) as EventListener);

    const toolbar = createToolbar(state);
    container.append(
      createSelectionToolbar(state, { getImageCache: () => this.images.cache, getDrawingLayer: () => layer }),
      createTextEditor(state), createHighlightColorPicker(state), createBrainstormInput(state), createReorderBanner(state), toolbar,
    );
    const tools = createDrawingToolPanel(state, layer, toolbar);
    container.append(tools.flyout, tools.dragTab, createBgSettingsFixedButton(state));
    const watch = new ResizeObserver(() => { tools.relayout(); this.images.soon(0); });
    watch.observe(toolbar);
    watch.observe(container);
    this.cleanups.push(() => watch.disconnect());
    requestAnimationFrame(() => tools.relayout());

    // Dragged strokes move as one picture, not point by point.
    state.onShapeDragStart = (ids) => {
      const strokes = state.shapes.filter((s) => s.type === "draw" && ids.has(s.id)).map((s) => s.id);
      return strokes.length ? layer.beginSelectionDrag(strokes) : null;
    };
    state.onShapeDragMove = (dx, dy) => { layer.updateSelectionDrag(dx, dy); };
    state.onShapeDragEnd = () => { layer.endSelectionDrag(); };

    state.addEventListener("change", ((e: CustomEvent) => {
      const keys: string[] = e.detail?.keys || [];
      if (["shapes", "bookmarks", "splits"].some((k) => keys.includes(k))) container.dispatchEvent(new CustomEvent("notebook-change"));
      if (keys.includes("camera")) container.dispatchEvent(new CustomEvent("notebook-camera-change"));
    }) as EventListener);

    // A stroke leaves the focus where it was, so a press on the page takes
    // the keyboard from a field outside it.
    const press = () => {
      const a = document.activeElement as HTMLElement | null;
      if (isField(a) && !container.contains(a)) a!.blur();
    };
    container.addEventListener("pointerdown", press, true);
    this.cleanups.push(() => container.removeEventListener("pointerdown", press, true), installScrollGuard(container));

    state.initHistory();
    active = this;
    if (pencilOnly) this.applyPencilOnly(true);
    state.addEventListener("change", this.scheduleRender);
    this.scheduleRender();
  }

  applyPencilOnly(on: boolean): void { this.drawingLayer.setPencilOnly(on); }

  loadShapes(
    shapes: Shape[],
    layers?: import("./types").Layer[],
    activeLayerId?: string,
    extras?: {
      splits?: import("./types").Split[];
      proof?: import("./types").ProofMeta | null;
      bookmarks?: import("./types").NotebookBookmark[];
      flowEdges?: import("./flowchart").FlowEdge[];
    },
  ) {
    const s = this.state;
    s.splits = extras?.splits ? extras.splits.slice() : [];
    s.bookmarks = extras?.bookmarks ? extras.bookmarks.slice() : [];
    s.proof = extras?.proof ?? null;
    s.applyProofTextDefaults();
    // Every shape is on a layer.
    const nextLayers = layers?.length ? layers : s.layers;
    const top = nextLayers[0]?.id ?? s.activeLayerId;
    s.layers = nextLayers;
    s.activeLayerId = activeLayerId && nextLayers.some((l) => l.id === activeLayerId) ? activeLayerId : top;
    s.shapes = shapes.map((shape) => (shape.layerId ? shape : { ...shape, layerId: top }));
    s.flowchart.deserialize(extras?.flowEdges || []);
    // The first checkpoint, so everything above has to be in by now.
    s.initHistory();
    for (const key of ["layers", "activeLayerId", "shapes", "bookmarks"] as const) s.notify(key);
  }

  /** Mirror externally-produced content for the SAME notebook onto this
   *  canvas: an edit made on another device,
   *  without resetting the undo history the way `loadShapes` (a fresh
   *  hydration) does. The applied state is recorded as a checkpoint, so
   *  ⌘Z on this surface steps back through changes made on the other
   *  surface instead of finding an empty history. */
  mirrorContent(snapshot: {
    shapes: Shape[];
    layers?: import("./types").Layer[];
    flowEdges?: import("./flowchart").FlowEdge[];
    bookmarks?: import("./types").NotebookBookmark[];
    splits?: import("./types").Split[];
    proof?: import("./types").ProofMeta | null;
  }) {
    // No-op guard: mirror events can fire for changes that don't touch
    // the shape content (or echo content this side already has).
    // Recording a checkpoint for those would silently clear this
    // surface's redo stack.
    const sameShapes = JSON.stringify(this.state.shapes) === JSON.stringify(snapshot.shapes);
    const sameEdges = !snapshot.flowEdges
      || JSON.stringify(this.state.flowchart.serialize()) === JSON.stringify(snapshot.flowEdges);
    const sameLayers = !snapshot.layers || !snapshot.layers.length
      || JSON.stringify(this.state.layers) === JSON.stringify(snapshot.layers);
    // Split lines are content: a remote device that only dragged one
    // still has a change to mirror, even though every shape matches.
    const sameSplits = !snapshot.splits
      || JSON.stringify(this.state.splits) === JSON.stringify(snapshot.splits);
    // Bookmarks are content and ride the checkpoint: one renamed, moved
    // or stamped on the other surface is a change to mirror.
    const sameBookmarks = !Array.isArray(snapshot.bookmarks)
      || JSON.stringify(this.state.bookmarks) === JSON.stringify(snapshot.bookmarks);
    if (sameShapes && sameEdges && sameLayers && sameSplits && sameBookmarks) return;
    if (!sameBookmarks) {
      this.state.bookmarks = snapshot.bookmarks!.slice();
      this.state.notify("bookmarks");
    }

    const nextLayers = snapshot.layers && snapshot.layers.length ? snapshot.layers : this.state.layers;
    const topLayerId = nextLayers[0]?.id ?? this.state.activeLayerId;
    this.state.layers = nextLayers;
    if (!nextLayers.some((l) => l.id === this.state.activeLayerId)) {
      this.state.activeLayerId = topLayerId;
      this.state.notify("activeLayerId");
    }
    this.state.shapes = snapshot.shapes.map((s) => s.layerId ? s : ({ ...s, layerId: topLayerId }));
    if (snapshot.splits) this.state.splits = snapshot.splits.slice();
    if (snapshot.proof !== undefined) {
      this.state.proof = snapshot.proof;
      this.state.applyProofTextDefaults();
    }
    if (snapshot.flowEdges) this.state.flowchart.deserialize(snapshot.flowEdges);
    // Keep whatever part of the selection survived the mirror.
    const surviving = new Set(this.state.shapes.map((s) => s.id));
    const nextSel = new Set([...this.state.selectedIds].filter((id) => surviving.has(id)));
    if (nextSel.size !== this.state.selectedIds.size) {
      this.state.selectedIds = nextSel;
      this.state.notify("selectedIds");
    }
    this.state.recordHistory();
    this.state.notify("layers");
    this.state.notify("splits");
    this.state.notify("shapes");
  }

  getShapes(): Shape[] { return this.state.shapes; }
  // What notebook-export.ts draws from.
  getImageCache(): Map<string, HTMLImageElement> { return this.images.cache; }
  getDrawingLayer() { return this.drawingLayer; }

  /** A stroke is being drawn: nothing is written to disk until it ends. */
  isStrokeInFlight(): boolean { return this.drawingLayer.hasActiveStroke(); }

  /** Apply notebook settings from Ennous settings */
  applySettings(opts: {
    appearanceMode?: AppearanceMode;
    themeId?: string;
    backgroundPattern?: BackgroundPattern;
    gridSpacing?: number;
    gridOpacity?: number;
    fontFamily?: string;
    fontSize?: number;
    canvasBackgroundOverride?: string;
    foregroundOverride?: string; headingColorOverride?: string; linkColorOverride?: string;
    backgroundImage?: any;
    maxTextWidth?: number;
    flowConnectMode?: "closest" | "horizontal";
  }) {
    if (opts.appearanceMode !== undefined) this.state.setAppearance(opts.appearanceMode);
    if (opts.themeId !== undefined) this.state.setTheme(opts.themeId);
    if (opts.backgroundPattern !== undefined) { this.state.backgroundPattern = opts.backgroundPattern; this.state.notify("theme"); }
    if (opts.gridSpacing !== undefined) { this.state.gridSpacing = opts.gridSpacing; this.state.notify("theme"); }
    if (opts.gridOpacity !== undefined) { this.state.gridOpacity = opts.gridOpacity; this.state.notify("theme"); }
    if (opts.fontFamily !== undefined) { this.state.fontFamily = opts.fontFamily; this.state.notify("theme"); }
    if (opts.fontSize !== undefined) { this.state.fontSize = opts.fontSize; this.state.notify("fontSize"); }
    if (opts.backgroundImage !== undefined) { this.state.backgroundImage = opts.backgroundImage; this.state.notify("theme"); }
    for (const k of ["canvasBackgroundOverride", "foregroundOverride", "headingColorOverride", "linkColorOverride"] as const) {
      if (opts[k] !== undefined) { (this.state as any)[k] = opts[k]; this.state.notify("theme"); }
    }
    if (opts.maxTextWidth !== undefined && opts.maxTextWidth > 0) {
      this.state.maxTextWidth = opts.maxTextWidth;
    }
    if (opts.flowConnectMode !== undefined) {
      this.state.flowchart.setConnectMode(opts.flowConnectMode);
      this.state.notify("shapes");
    }
  }

  destroy() {
    cancelAnimationFrame(this.rafId);
    this.rafId = -1; // nothing schedules another
    for (const done of this.cleanups) done();
    this.drawingLayer.destroy();
    this.images.clear();
    this.container.replaceChildren();
    if (active === this) active = null;
    (window as unknown as { __activeNotebookTextEditor: unknown }).__activeNotebookTextEditor = null;
  }

  /** The selection as text any canvas app reads (`canvas-clipboard@1`),
   *  and natively as Ennous's own pasteboard type beside it. */
  handleCopy(e: ClipboardEvent): void {
    const json = this.state.serializeSelection();
    if (!json || !e.clipboardData) return;
    e.clipboardData.setData("text/plain", json);
    (window as unknown as { __ennousNotebookClipboard?: string }).__ennousNotebookClipboard = json;
    e.preventDefault();
    void writeCanvasPasteboard(json);
  }

  // ---- Drawing the page ----
  // Only when something changed: a notebook left open draws nothing.

  private scheduleRender = () => {
    this.needsRender = true;
    if (!this.rafId) this.rafId = requestAnimationFrame(this.renderLoop);
  };

  private renderLoop = () => {
    const s = this.state;
    const moving = s.isActiveDrag || s.strokeEngineDragging || s.isPanning || s.selectionBox != null || s.creatingDragArea != null || s.reorderDragAreaId != null;
    try {
      if (this.needsRender || moving) {
        this.needsRender = false;
        this.renderFrame();
      }
    } finally {
      // Even after a throw: a handle left standing would stop the loop.
      this.rafId = moving || this.needsRender ? requestAnimationFrame(this.renderLoop) : 0;
    }
  };

  private renderFrame() {
    const s = this.state;
    const settings = appSettings();
    render(this.canvas, {
      shapes: s.shapes,
      selectedIds: s.selectedIds,
      camera: s.camera,
      selectionBox: s.selectionBox,
      creatingDragArea: s.creatingDragArea,
      editingShapeId: s.editingText?.shapeId ?? null,
      imageCache: this.images.cache,
      theme: s.theme,
      canvasBackgroundOverride: s.canvasBackgroundOverride,
      backgroundImage: (s as any).backgroundImage,
      onBgImageLoad: () => s.notify("theme"),
      croppingImageId: s.croppingImageId,
      fontFamily: s.fontFamily,
      backgroundPattern: s.backgroundPattern,
      gridSpacing: s.gridSpacing,
      gridOpacity: s.gridOpacity,
      layers: s.layers,
      drawingLayer: this.drawingLayer,
      isDragging: s.isActiveDrag,
      pocketProximity: s.pocketProximity,
      pocketInZone: s.pocketInZone,
      leftInset: s.leftInset,
      shadowHeaders: s.shadowHeaders,
      dpr: window.devicePixelRatio || 1,
      flowchart: s.flowchart,
      flowDropTargetId: s.flowDropTargetId,
      flowHoveredEdgeId: s.flowHoveredEdgeId,
      flowArrowAlpha: s.flowArrowAlpha,
      flowArrowWidth: s.flowArrowWidth ?? undefined,
      flowArrowHeadSize: s.flowArrowHeadSize ?? undefined,
      flowArrowLineCap: s.flowArrowLineCap ?? undefined,
      flowEdgesLocked: s.flowEdgesLocked,
      strokeEngineDragging: s.strokeEngineDragging,
      snapGrid: s.snapGuideVisible ? s.snapGridSize : null,
      reorderDragAreaId: s.reorderDragAreaId,
      reorderPreview: s.reorderPreview,
      flagColors: settings?.flagColors,
      touchMode: !!settings?.touchMode,
    });
  }
}
