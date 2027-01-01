/**
 * Swiping a row, as Mail does it. To the right there is one thing to do: a
 * short swipe shows it, a long one does it. To the left there can be more: a
 * short swipe leaves them open beside the row, to be pressed, and a long one
 * does the first. With one finger, or two on a trackpad, and only when it
 * sets out sideways, so the list still scrolls.
 */
import { haptic } from "./native.js";

/** How far, as a share of the row, before letting go does it: further where
 *  there are options on the way. */
const FAR = { right: 0.3, left: 0.6 };
/** An option's width, and the least there is between the last and FAR. */
const OPTION = 72;
const PAST = 40;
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
 * @param {(row: HTMLElement) => { left: Swipe[], right: Swipe }} actionsOf
 *   `left` is what there is to do to the left, the first of them by the edge
 *   and the one a long swipe does. A Swipe is `{ icon, label, run }`, and on
 *   the left `danger`.
 */
export function installRowSwipe(list, actionsOf) {
  let on = null; // the row that is being pulled
  let open = null; // or the one left open at its options

  /** A pull begins, from where an open row is. */
  function begin(row, x = 0, y = 0) {
    if (open && open.row !== row) finish();
    const it = open || { row, far: false, under: null, width: row.offsetWidth, does: actionsOf(row) };
    open = null;
    return Object.assign(it, { x, y, live: false, from: it.under ? -it.reach : 0 });
  }

  /** The row, `x` from its place, and its options as wide as the room. */
  function put(it, x, smooth = false) {
    const over = (what) => (smooth ? `${what} 180ms ease-out` : "");
    it.at = x;
    it.row.style.transition = over("transform");
    it.row.style.transform = x ? `translateX(${x}px)` : "";
    if (it.under.dataset.dir !== "left") return;
    it.under.style.transition = over("width");
    it.under.style.width = `${Math.max(-x, it.reach) - 4}px`;
  }

  function fill(it, dir) {
    const { under, does } = it;
    under.dataset.dir = dir;
    under.style.width = "";
    under.innerHTML = dir === "right" ? `${does.right.icon}<span>${does.right.label}</span>` : does.left
      .map((act, i) => `<button type="button" class="${i ? "" : "is-it"}${act.danger ? " is-danger" : ""}" data-i="${i}">${act.icon}<span>${act.label}</span></button>`).join("");
    it.reach = dir === "left" ? does.left.length * OPTION : 0;
  }

  /** The row, `dx` from where the pull began. */
  function drag(dx) {
    if (!on.live) {
      on.live = true;
      on.row.dataset.swiped = "1";
    }
    if (!on.under) {
      on.under = document.createElement("div");
      on.under.className = "jot-row-under";
      on.row.parentElement.insertBefore(on.under, on.row);
      on.under.style.top = `${on.row.offsetTop}px`;
      on.under.style.height = `${on.row.offsetHeight}px`;
    }
    // An open row goes back as far as its place.
    const x = on.from ? Math.min(0, on.from + dx) : dx;
    const dir = x < 0 || on.from ? "left" : "right";
    if (on.under.dataset.dir !== dir) fill(on, dir);
    // Past the mark it gives a little.
    const mark = Math.max(on.width * FAR[dir], on.reach && on.reach + PAST);
    const pull = Math.abs(x);
    const shown = pull < mark ? pull : mark + (pull - mark) * 0.75;
    put(on, x < 0 ? -shown : shown);
    const far = pull >= mark;
    if (far !== on.far) { on.far = far; haptic("light"); on.under.classList.toggle("is-far", far); }
  }

  /** Back in its place, or right across when there is `act` to do. */
  function finish(act) {
    const it = on || open;
    on = open = null;
    if (!it?.under) return;
    const { row, under } = it;
    // The click that ends a touch is part of it.
    setTimeout(() => { delete row.dataset.swiped; }, 50);
    put(it, !act ? 0 : under.dataset.dir === "left" ? -it.width : it.width, true);
    setTimeout(() => {
      under.remove();
      if ((on || open)?.row !== row) row.style.transition = row.style.transform = "";
    }, 190);
    if (act) { haptic("done"); setTimeout(act.run, 120); }
  }

  /** Whether it has been pulled far enough to stay open. */
  const stays = () => on.under.dataset.dir === "left" && -on.at >= on.reach * (on.from ? 0.8 : 0.4);
  function letGo() {
    if (!on?.under) { on = null; return; }
    if (on.far) finish(on.under.dataset.dir === "left" ? on.does.left[0] : on.does.right);
    else if (stays()) { open = on; on = null; put(open, -open.reach, true); }
    else finish();
  }

  // ---- While one is open ----
  list.addEventListener("click", (e) => {
    const b = open && e.target.closest?.(".jot-row-under > button");
    if (!b) return;
    open.under.querySelector(".is-it").classList.remove("is-it");
    b.classList.add("is-it");
    open.under.classList.add("is-far");
    finish(open.does.left[+b.dataset.i]);
  });
  // A press anywhere else shuts it, and in the list does nothing more.
  let spent = false;
  document.addEventListener("pointerdown", (e) => {
    spent = false;
    if (!open || open.under.contains(e.target)) return;
    spent = list.contains(e.target);
    // A finger on the row itself may be about to pull it: touchend knows.
    if (e.pointerType === "mouse" || !open.row.contains(e.target)) finish();
  }, true);
  list.addEventListener("click", (e) => { if (spent) { spent = false; e.stopPropagation(); } }, true);
  document.addEventListener("keydown", () => { spent = false; if (open) finish(); }, true);
  list.addEventListener("scroll", () => { if (open) finish(); }, { passive: true });
  const rowAt = (target) => (open?.under.contains(target) ? open.row : target.closest?.(".jot-row"));

  // ---- A finger ----
  let finger = false;
  list.addEventListener("touchstart", (e) => {
    const row = e.touches.length === 1 && rowAt(e.target);
    if (!row || on) return;
    const t = e.touches[0];
    // The drawer's own edge.
    if (t.clientX < 16) { finish(); return; }
    on = begin(row, t.clientX, t.clientY);
    finger = true;
  }, { passive: true });

  list.addEventListener("touchmove", (e) => {
    if (!on || !finger) return;
    const t = e.touches[0];
    const dx = t.clientX - on.x;
    const dy = t.clientY - on.y;
    if (!on.live) {
      if (Math.abs(dy) > START && Math.abs(dy) > Math.abs(dx)) { finish(); return; }
      if (Math.abs(dx) < START || !isSideways(dx, dy)) return;
    }
    e.preventDefault();
    drag(dx);
  }, { passive: false });

  list.addEventListener("touchend", (e) => {
    if (!finger) return;
    finger = false;
    if (!on) return;
    // A tap: an option's click is still to come, and an open row is shut.
    if (!on.live && on.under?.contains(e.target)) { open = on; on = null; return; }
    if (!on.live && !on.under) { on = null; return; }
    e.preventDefault();
    if (on.live) letGo(); else finish();
  });
  list.addEventListener("touchcancel", () => { if (finger) { finger = false; finish(); } });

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
      const row = rowAt(e.target);
      if (!row || Math.abs(pad.x) < START) return;
      pad.doing = "row";
      on = begin(row);
    }
    e.preventDefault();
    if (pad.doing === "row") drag(pad.x);
    if (speed > pad.speed) { pad.top = speed; pad.since = e.timeStamp; }
    pad.speed = speed;
    if (on && (on.far || stays()) && speed < pad.top * 0.8 && e.timeStamp - pad.since > GLIDE) { pad.doing = "coast"; letGo(); }
  }, { passive: false });

  return { get busy() { return !!(on || open)?.under; } };
}
