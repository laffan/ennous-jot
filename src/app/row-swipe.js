/**
 * Swiping a row, as Mail does it: a short swipe shows what letting go will
 * do, a long one does it. One finger, and only when it sets out sideways,
 * so the list still scrolls.
 */
import { haptic } from "./native.js";

/** How far, as a share of the row, before letting go does it. */
const FAR = 0.3;
const START = 10;

/**
 * @param {HTMLElement} list
 * @param {(row: HTMLElement) => { left: Swipe, right: Swipe }} actionsOf
 *   `left` is what a swipe to the left does; `{ icon, label, danger, run }`.
 */
export function installRowSwipe(list, actionsOf) {
  let on = null;

  const finish = (run) => {
    if (!on) return;
    const { row, under } = on;
    on = null;
    row.style.transition = "transform 180ms ease-out";
    row.style.transform = run ? `translateX(${under.dataset.dir === "left" ? "-100%" : "100%"})` : "";
    setTimeout(() => { under.remove(); row.style.transition = row.style.transform = ""; }, 190);
    if (run) { haptic("done"); setTimeout(run, 120); }
  };

  list.addEventListener("touchstart", (e) => {
    const row = e.touches.length === 1 && e.target.closest?.(".jot-row");
    if (!row || on) return;
    const t = e.touches[0];
    // The drawer's own edge.
    if (t.clientX < 16) return;
    on = { row, x: t.clientX, y: t.clientY, live: false, far: false, under: null, width: row.offsetWidth, does: actionsOf(row) };
  }, { passive: true });

  list.addEventListener("touchmove", (e) => {
    if (!on) return;
    const t = e.touches[0];
    const dx = t.clientX - on.x;
    const dy = t.clientY - on.y;
    if (!on.live) {
      if (Math.abs(dy) > START && Math.abs(dy) > Math.abs(dx)) { on = null; return; }
      if (Math.abs(dx) < START || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      on.live = true;
      on.row.dataset.swiped = "1";
      on.under = document.createElement("div");
      on.under.className = "jot-row-under";
      on.row.parentElement.insertBefore(on.under, on.row);
      on.under.style.top = `${on.row.offsetTop}px`;
      on.under.style.height = `${on.row.offsetHeight}px`;
    }
    e.preventDefault();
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
  }, { passive: false });

  const end = (e) => {
    if (!on) return;
    if (!on.live) { on = null; return; }
    if (e.type === "touchend") e.preventDefault();
    const { row, far, does, under } = on;
    setTimeout(() => { delete row.dataset.swiped; }, 50);
    finish(far ? does[under.dataset.dir]?.run : null);
  };
  list.addEventListener("touchend", end);
  list.addEventListener("touchcancel", () => finish(null));
  return { get busy() { return !!on?.live; } };
}
