/**
 * Swiping a row, as Mail does it: a short swipe shows what letting go will
 * do, a long one does it. With one finger, or two on a trackpad, and only
 * when it sets out sideways, so the list still scrolls.
 */
import { haptic } from "./native.js";

/** How far, as a share of the row, before letting go does it. */
const FAR = 0.3;
const START = 10;
/** Sideways, and not a scroll that wavers. */
const isSideways = (dx, dy) => Math.abs(dx) > Math.abs(dy) * 1.4;

/** A trackpad says how far the fingers went, not that they have left. They
 *  have when nothing has come for QUIET, or when what comes has only been
 *  slowing down for GLIDE: that is the coasting afterwards. */
const QUIET = 130;
const GLIDE = 90;

/**
 * @param {HTMLElement} list
 * @param {(row: HTMLElement) => { left: Swipe, right: Swipe }} actionsOf
 *   `left` is what a swipe to the left does; `{ icon, label, danger, run }`.
 */
export function installRowSwipe(list, actionsOf) {
  let on = null;

  const begin = (row, x = 0, y = 0) => ({ row, x, y, live: false, far: false, under: null, width: row.offsetWidth, does: actionsOf(row) });

  /** The row, `dx` from where it was. */
  function drag(dx) {
    if (!on.live) {
      on.live = true;
      on.row.dataset.swiped = "1";
      on.under = document.createElement("div");
      on.under.className = "jot-row-under";
      on.row.parentElement.insertBefore(on.under, on.row);
      on.under.style.top = `${on.row.offsetTop}px`;
      on.under.style.height = `${on.row.offsetHeight}px`;
    }
    const dir = dx < 0 ? "left" : "right";
    const act = on.does[dir];
    if (on.under.dataset.dir !== dir) {
      on.under.dataset.dir = dir;
      on.under.classList.toggle("is-danger", !!act?.danger);
      on.under.innerHTML = act ? `${act.icon}<span>${act.label}</span>` : "";
    }
    // Past the mark it gives a little; with nothing to do, only a little.
    const mark = on.width * FAR;
    const pull = Math.abs(dx);
    const shown = !act ? pull / 6 : pull < mark ? pull : mark + (pull - mark) * 0.75;
    on.row.style.transform = `translateX(${dx < 0 ? -shown : shown}px)`;
    const far = !!act && pull >= mark;
    if (far !== on.far) { on.far = far; haptic("light"); on.under.classList.toggle("is-far", far); }
  }

  function finish(run) {
    if (!on) return;
    const { row, under } = on;
    on = null;
    // The click that ends a touch is part of it.
    setTimeout(() => { delete row.dataset.swiped; }, 50);
    if (!under) return;
    row.style.transition = "transform 180ms ease-out";
    row.style.transform = run ? `translateX(${under.dataset.dir === "left" ? "-100%" : "100%"})` : "";
    setTimeout(() => { under.remove(); row.style.transition = row.style.transform = ""; }, 190);
    if (run) { haptic("done"); setTimeout(run, 120); }
  }
  const letGo = () => finish(on?.far ? on.does[on.under.dataset.dir]?.run : null);

  // ---- A finger ----
  let finger = false;
  list.addEventListener("touchstart", (e) => {
    const row = e.touches.length === 1 && e.target.closest?.(".jot-row");
    if (!row || on) return;
    const t = e.touches[0];
    // The drawer's own edge.
    if (t.clientX < 16) return;
    on = begin(row, t.clientX, t.clientY);
    finger = true;
  }, { passive: true });

  list.addEventListener("touchmove", (e) => {
    if (!on || !finger) return;
    const t = e.touches[0];
    const dx = t.clientX - on.x;
    const dy = t.clientY - on.y;
    if (!on.live) {
      if (Math.abs(dy) > START && Math.abs(dy) > Math.abs(dx)) { on = null; return; }
      if (Math.abs(dx) < START || !isSideways(dx, dy)) return;
    }
    e.preventDefault();
    drag(dx);
  }, { passive: false });

  list.addEventListener("touchend", (e) => {
    if (!finger) return;
    finger = false;
    if (!on?.live) { on = null; return; }
    e.preventDefault();
    letGo();
  });
  list.addEventListener("touchcancel", () => { if (finger) { finger = false; finish(null); } });

  // ---- A trackpad ----
  let pad = null;
  let idle = null;
  const quiet = () => {
    const was = pad;
    pad = null;
    if (was?.doing === "row") letGo();
  };
  list.addEventListener("wheel", (e) => {
    // A pinch; a mouse's wheel held sideways; a finger that has the row.
    if (e.ctrlKey || e.shiftKey || finger) return;
    clearTimeout(idle);
    idle = setTimeout(quiet, QUIET);
    const speed = Math.abs(e.deltaX);
    // Another swipe can begin while the last one, or the list, still coasts.
    const again = pad?.doing === "list" ? speed > 3 && isSideways(e.deltaX, e.deltaY * 2) : pad?.doing === "coast" && speed > pad.speed * 1.5 + 3;
    if (!pad || again) pad = { x: 0, y: 0, doing: "", speed: 0, top: 0, since: 0 };
    if (pad.doing === "list") return;
    // The page goes the other way from the fingers.
    pad.x -= e.deltaX;
    pad.y -= e.deltaY;
    if (!pad.doing) {
      if (!isSideways(pad.x, pad.y)) { if (Math.abs(pad.y) > 4) pad.doing = "list"; return; }
      // From the first of it, or the system has it for a scroll.
      e.preventDefault();
      const row = e.target.closest?.(".jot-row");
      if (!row || Math.abs(pad.x) < START) return;
      pad.doing = "row";
      on = begin(row);
    }
    e.preventDefault();
    if (pad.doing === "row") drag(pad.x);
    if (speed > pad.speed) { pad.top = speed; pad.since = e.timeStamp; }
    pad.speed = speed;
    if (on?.far && speed < pad.top * 0.8 && e.timeStamp - pad.since > GLIDE) { pad.doing = "coast"; letGo(); }
  }, { passive: false });

  return { get busy() { return !!on?.live; } };
}
