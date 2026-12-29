/**
 * The decoded pictures of the open notebook. A photo from a phone is
 * fifty megabytes once decoded, so on a page with many of them only those
 * near the screen are held, to the allowance image-budget.ts sets, and
 * they arrive a few at a time.
 */
import type { ImageShape, Shape } from "./types";
import type { DrawingState } from "./state";
import {
  ASSUMED_MEGAPIXELS, MAX_INFLIGHT_MEGAPIXELS, budgetNeedsRecompute, imageBudgetShare, imageKeepSet, needsImageBudget,
  type BudgetView,
} from "./image-budget";

/** What an image that is let go is pointed at, so WebKit drops its pixels
 *  now; "" would load the page itself. */
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const ZOOM_SETTLES_MS = 180;
const RETRY_MS = 150;

type Loaded = HTMLImageElement & { variant?: string };

export class CanvasImages {
  readonly cache = new Map<string, HTMLImageElement>();
  private keep: Set<string> | null = null;
  private keptFor: { shapes: Shape[] | null; view: BudgetView | null; readAhead: boolean } = { shapes: null, view: null, readAhead: true };
  /** What each cost when it was last in. Without it the budget would let
   *  one in as a guess and put it out as its real size, every pass. */
  private megapixels = new Map<string, number>();
  private camera: { x: number; y: number; zoom: number } | null = null;
  private zoomingUntil = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private state: DrawingState, private canvas: HTMLCanvasElement, private repaint: () => void) {}

  soon(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.sync(); this.repaint(); }, ms);
  }

  clear(): void {
    clearTimeout(this.timer);
    for (const id of [...this.cache.keys()]) this.drop(id);
  }

  private drop(id: string): void {
    const img = this.cache.get(id);
    if (img) img.src = BLANK;
    this.cache.delete(id);
  }

  /** While the zoom is moving, only what is on screen: a sweep passes
   *  through a dozen views nobody looks at. */
  private mayReadAhead(): boolean {
    const { x, y, zoom } = this.state.camera;
    if (this.camera && this.camera.zoom !== zoom) this.zoomingUntil = performance.now() + ZOOM_SETTLES_MS;
    this.camera = { x, y, zoom };
    return performance.now() >= this.zoomingUntil;
  }

  sync(): void {
    const { shapes } = this.state;
    const images = new Map<string, ImageShape>();
    for (const s of shapes) if (s.type === "image") images.set(s.id, s);
    if (!images.size && !this.cache.size) return;

    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const readAhead = this.mayReadAhead();
    const view: BudgetView = { camera: this.state.camera, w, h };
    const was = this.keptFor;
    if (was.shapes !== shapes || was.readAhead !== readAhead || budgetNeedsRecompute(was.view, view)) {
      this.keptFor = { shapes, view: { camera: { ...this.state.camera }, w, h }, readAhead };
      this.keep = needsImageBudget(shapes)
        ? imageKeepSet(shapes, this.state.camera, w, h, { maxMegapixels: imageBudgetShare(1), readAhead, costOf: (id) => this.megapixels.get(id) })
        : null;
    }
    const { keep } = this;
    for (const id of [...this.cache.keys()]) if (!images.has(id) || (keep && !keep.has(id))) this.drop(id);

    let arriving = 0;
    for (const [id, img] of this.cache) if (!img.complete) arriving += this.megapixels.get(id) ?? ASSUMED_MEGAPIXELS;
    let waiting = false;
    const { variant } = this.state.theme;
    for (const id of keep ?? images.keys()) {
      const shape = images.get(id);
      const src = shape && (shape.dataUrlDark && variant === "dark" ? shape.dataUrlDark : shape.dataUrl);
      if (!shape || !src) continue;
      const have = this.cache.get(id) as Loaded | undefined;
      if (have) {
        if (shape.dataUrlDark && have.variant !== variant) { have.src = src; have.variant = variant; }
        continue;
      }
      const cost = this.megapixels.get(id) ?? ASSUMED_MEGAPIXELS;
      // The first always comes, whatever it costs.
      if (arriving > 0 && arriving + cost > MAX_INFLIGHT_MEGAPIXELS) { waiting = true; continue; }
      arriving += cost;
      const img: Loaded = new Image();
      const done = () => {
        if (img.src === BLANK) return;
        const mp = (img.naturalWidth * img.naturalHeight) / 1e6;
        if (mp > 0) this.megapixels.set(id, mp);
        this.sync();
        this.repaint();
      };
      img.addEventListener("load", done);
      img.addEventListener("error", done);
      img.src = src;
      img.variant = variant;
      this.cache.set(id, img);
    }
    for (const id of this.megapixels.keys()) if (!images.has(id)) this.megapixels.delete(id);

    // A camera that has stopped asks for nothing more by itself.
    if (!w || !h) return;
    if (waiting) this.soon(RETRY_MS);
    else if (!readAhead) this.soon(Math.max(16, this.zoomingUntil - performance.now()));
  }
}
