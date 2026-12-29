/**
 * The page the sidebar and the editor are on: how high it is with a
 * keyboard up, the sidebar beside the page or, on a phone, over it, and
 * the few buttons, which step back while you type.
 */
import { iconButton } from "../ui/icons.js";
import { isIOS, isPhone } from "../settings/settings-ui.js";
import { publishColumn } from "../editor/modes.js";
import { IN_APP } from "./library.js";
import { haptic } from "./native.js";
import * as icons from "./icons.js";

/** Narrower than this there is no room for both. */
const NARROW = 700;
const EDGE = 22;

export function createShell(state) {
  const html = document.documentElement;
  const app = document.getElementById("app");
  const side = document.getElementById("sidebar");
  const shade = document.getElementById("shade");
  const page = document.getElementById("page");
  const ios = isIOS();
  const phone = isPhone();
  html.classList.toggle("ios", ios);
  html.classList.toggle("phone", phone);
  html.classList.toggle("mac", IN_APP && !ios);

  document.getElementById("bar").innerHTML = `
    ${iconButton(icons.LIST, "Show the list", { attrs: 'data-do="toggle-sidebar"' })}
    <span class="jot-bar-space" data-tauri-drag-region></span>
    <span class="jot-bar-history">${iconButton(icons.UNDO, "Undo", { attrs: 'data-do="notebook-undo"' })}${iconButton(icons.REDO, "Redo", { attrs: 'data-do="notebook-redo"' })}</span>
    <span class="jot-bar-space" data-tauri-drag-region></span>
    ${iconButton(icons.COMMAND, "Commands", { attrs: 'data-do="toggle-palette"' })}
    ${iconButton(icons.NEW_DOC, "New doc", { attrs: 'data-do="new-doc"' })}`;
  document.getElementById("bar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-do]");
    if (b) state.emit(b.dataset.do);
  });

  const isNarrow = () => window.innerWidth < NARROW;
  let drawer = false; // open over a narrow page
  let keyed = false;
  const shell = {
    isPhone: phone,
    isTouch: ios || window.matchMedia("(pointer: coarse)").matches,
    isNarrow,
    /** Whether it is a finger that is asking. An iPad with a keyboard is
     *  asked with ⌘, which no keyboard on the glass has. */
    get byFinger() { return shell.isTouch && !keyed; },
    sidebarShown: () => (isNarrow() ? drawer : !!state.settings.sidebarOpen),
    openSidebar() { set(true); },
    /** After a row is chosen: only a drawer gets out of the way. */
    closeDrawer() { if (isNarrow()) set(false); },
    toggleSidebar() { set(!shell.sidebarShown()); },
  };

  function set(open) {
    if (isNarrow()) {
      drawer = open;
      if (open) document.activeElement?.blur?.();
    } else {
      void state.updateSettings({ sidebarOpen: open });
    }
    layout();
  }

  function layout() {
    const narrow = isNarrow();
    const open = shell.sidebarShown();
    html.classList.toggle("narrow", narrow);
    app.classList.toggle("sidebar-open", open);
    app.style.setProperty("--sidebar-width", `${state.settings.sidebarWidth}px`);
    side.inert = !open;
    page.inert = narrow && open;
    side.style.transform = shade.style.opacity = "";
    document.querySelector('[data-do="toggle-sidebar"]').title = open ? "Hide the list" : "Show the list";
    publishColumn(state);
    state.emit("layout-changed");
  }

  // ---- Height, and the keyboard's ----
  const vv = window.visualViewport;
  let tallest = 0;
  function fit() {
    const height = vv ? vv.height : window.innerHeight;
    if (vv && vv.scale > 1.01) return;
    tallest = Math.max(tallest, window.innerHeight);
    html.style.setProperty("--page-height", `${Math.round(height)}px`);
    // iOS slides the page up to show the caret; the page is already
    // short enough to show it, so it is put back.
    html.style.setProperty("--page-top", `${Math.round(vv?.offsetTop || 0)}px`);
    const keyboard = shell.isTouch && Math.max(window.innerHeight, tallest) - height > 140;
    if (html.classList.contains("keyboard-up") !== keyboard) {
      html.classList.toggle("keyboard-up", keyboard);
      state.emit("keyboard", keyboard);
    }
  }
  vv?.addEventListener("resize", fit);
  vv?.addEventListener("scroll", fit);
  window.addEventListener("resize", () => { fit(); layout(); });
  window.addEventListener("orientationchange", () => { tallest = 0; setTimeout(fit, 300); });
  window.addEventListener("scroll", () => { if (window.scrollY) window.scrollTo(0, 0); });
  fit();

  // ---- The drawer follows the finger ----
  let drag = null;
  document.addEventListener("touchstart", (e) => {
    if (!isNarrow() || e.touches.length !== 1 || document.querySelector(".ui-modal, .jot-palette-back, .zen-focus-overlay")) return;
    const { clientX: x, clientY: y } = e.touches[0];
    if (drawer ? shade.contains(e.target) : x < EDGE) drag = { x, y, at: x, live: false, t: e.timeStamp, width: side.offsetWidth };
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!drag) return;
    const { clientX: x, clientY: y } = e.touches[0];
    const dx = x - drag.x;
    if (!drag.live) {
      if (Math.abs(y - drag.y) > 12 && Math.abs(y - drag.y) > Math.abs(dx)) { drag = null; return; }
      if (Math.abs(dx) < 8) return;
      drag.live = true;
      if (!drawer) document.activeElement?.blur?.();
      app.classList.add("is-dragging");
    }
    e.preventDefault();
    drag.speed = (x - drag.at) / Math.max(1, e.timeStamp - drag.t);
    drag.at = x;
    drag.t = e.timeStamp;
    const shown = Math.max(0, Math.min(drag.width, (drawer ? drag.width : 0) + dx));
    drag.share = shown / drag.width;
    side.style.transform = `translateX(${shown - drag.width}px)`;
    shade.style.opacity = String(drag.share);
  }, { passive: false });
  const drop = () => {
    if (!drag) return;
    const { live, speed = 0, share = 0 } = drag;
    drag = null;
    if (!live) return;
    app.classList.remove("is-dragging");
    const open = Math.abs(speed) > 0.35 ? speed > 0 : share > 0.45;
    if (open !== drawer) haptic("light");
    // From where the finger left it to where it goes.
    requestAnimationFrame(() => set(open));
  };
  document.addEventListener("touchend", drop);
  document.addEventListener("touchcancel", drop);
  shade.addEventListener("click", () => set(false));

  // ---- The sidebar's edge, with a mouse ----
  document.getElementById("sidebar-edge").addEventListener("pointerdown", (e) => {
    e.preventDefault();
    const from = e.clientX - state.settings.sidebarWidth;
    const move = (ev) => {
      state.settings.sidebarWidth = Math.max(220, Math.min(420, ev.clientX - from));
      app.style.setProperty("--sidebar-width", `${state.settings.sidebarWidth}px`);
      publishColumn(state);
    };
    app.classList.add("is-dragging");
    e.target.setPointerCapture(e.pointerId);
    e.target.addEventListener("pointermove", move);
    e.target.addEventListener("lostpointercapture", () => {
      e.target.removeEventListener("pointermove", move);
      app.classList.remove("is-dragging");
      void state.updateSettings({ sidebarWidth: state.settings.sidebarWidth });
      layout();
    }, { once: true });
  });

  // ---- Out of the way while typing ----
  state.on("doc-typed", () => document.body.classList.add("is-typing"));
  document.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" && (e.movementX || e.movementY)) document.body.classList.remove("is-typing"); });
  document.addEventListener("pointerdown", () => document.body.classList.remove("is-typing"));

  window.addEventListener("keydown", (e) => { if (e.metaKey || e.ctrlKey) keyed = true; }, true);
  window.addEventListener("pointerdown", () => { keyed = false; }, true);

  // Links and images take ⌘ (editor.css shows them as such).
  const heldKey = (e) => document.body.classList.toggle("cmd-held", e.metaKey || e.ctrlKey);
  window.addEventListener("keydown", heldKey);
  window.addEventListener("keyup", heldKey);
  window.addEventListener("blur", () => document.body.classList.remove("cmd-held"));

  state.on("toggle-sidebar", () => shell.toggleSidebar());
  layout();
  return shell;
}
