/**
 * Zen Focus: the text alone over the whole window, one lit line at a time.
 * It is an editor of its own that takes the Doc's text (or a notebook text
 * box's) on the way in and hands it back on the way out.
 */
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createBaseExtensions } from "./base-extensions.js";
import { applyBlockCursor } from "./block-cursor.js";
import { mountFocusBar, zenCells } from "./focus-bar.js";
import { bindLineIndicatorToContainer } from "./line-indicator.js";
import { settleZenTitleLock, zenTitleLock } from "./zen-title-lock.js";
import { shortcutText } from "../ui/shortcut-text.js";
import { ICON_CLOSE, iconButton } from "../ui/icons.js";

const FROST = [2, 5, 10];
let active = null;

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const centredLines = (state) => ([3, 5, 7].includes(state.settings.zenFocusWindow) ? state.settings.zenFocusWindow : 1);

/** How strongly the text blurs away from the middle, and where it starts. */
function frost(overlay, state, view) {
  const much = clamp(Number(state.settings.zenFocusBlur ?? 1), 0, 5);
  for (const el of overlay.querySelectorAll(".zen-focus-frost")) {
    el.hidden = much === 0;
    el.querySelectorAll("span").forEach((band, i) => {
      band.style.webkitBackdropFilter = band.style.backdropFilter = `blur(${(FROST[i] * much).toFixed(2)}px)`;
    });
  }
  const place = (line) => overlay.style.setProperty("--zen-frost-inner", `${Math.round((centredLines(state) * line) / 2)}px`);
  const guess = (Number(state.settings.zenFocusFontSize) || 30) * 1.5;
  if (view) view.requestMeasure({ read: (v) => v.defaultLineHeight || guess, write: place });
  else place(guess);
}

/** Keep the caret within the lines that are lit. */
function follow(view, state) {
  const head = view.state.selection.main.head;
  const lines = centredLines(state);
  const at = lines > 1 ? view.coordsAtPos(head) : null;
  if (!at) { view.dispatch({ effects: EditorView.scrollIntoView(head, { y: "center" }) }); return; }
  const box = view.scrollDOM.getBoundingClientRect();
  const off = (at.top + at.bottom) / 2 - (box.top + box.bottom) / 2;
  const room = ((lines - 1) / 2) * view.defaultLineHeight;
  if (Math.abs(off) > room) view.scrollDOM.scrollTop += off > 0 ? off - room : off + room;
}

function centre(view, pos) {
  const go = () => { if (view.dom.isConnected) view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: "center" }) }); };
  go();
  requestAnimationFrame(go);
  setTimeout(go, 60);
}

/** Where the text comes from and goes back to. */
function source(state) {
  const box = window.__activeNotebookTextEditor?.textarea;
  if (box?.isConnected) {
    return {
      text: box.value, anchor: box.selectionStart, head: box.selectionEnd,
      giveBack(text, sel) {
        box.value = text;
        box.setSelectionRange(Math.min(sel.anchor, sel.head), Math.max(sel.anchor, sel.head));
        box.dispatchEvent(new Event("input", { bubbles: true }));
        box.focus();
      },
    };
  }
  if (state.surface !== "doc") return null;
  const { view } = state.editor;
  const { anchor, head } = view.state.selection.main;
  const text = state.editor.getContent();
  return {
    text, anchor, head,
    giveBack(next, sel) {
      const changed = next !== text;
      view.dispatch({
        ...(changed ? { changes: { from: 0, to: view.state.doc.length, insert: next } } : {}),
        selection: { anchor: sel.anchor, head: sel.head },
      });
      centre(view, sel.head);
      view.focus();
    },
  };
}

function enter(state) {
  const from = source(state);
  if (active || !from) { state.zenFocus = !!active; state.emit("mode-changed"); return; }

  const overlay = document.createElement("div");
  overlay.className = "zen-focus-overlay";
  overlay.style.setProperty("--zen-font-size", `${state.settings.zenFocusFontSize || 30}px`);
  const stage = document.createElement("div");
  stage.className = "zen-focus-stage";
  overlay.append(stage);
  for (const edge of ["top", "bottom"]) {
    const el = document.createElement("div");
    el.className = `zen-focus-frost zen-focus-frost-${edge}`;
    el.append(...FROST.map(() => document.createElement("span")));
    overlay.append(el);
  }
  frost(overlay, state, null);
  // The bar and Escape are a keyboard's and a mouse's way out.
  overlay.insertAdjacentHTML("beforeend", iconButton(ICON_CLOSE, "Leave Zen Focus", { className: "zen-touch-exit" }));
  const out = overlay.querySelector(".zen-touch-exit");
  out.addEventListener("click", () => state.toggleZenFocus());

  const wasFocusMode = state.focusMode;
  state.focusMode = true;
  document.body.classList.add("zen-focus-active");
  document.body.append(overlay);
  applyBlockCursor(state);
  const unbindIndicator = bindLineIndicatorToContainer(overlay, state);

  const { extensions } = createBaseExtensions(state, null, {
    extra: [
      zenTitleLock(),
      EditorView.updateListener.of((u) => {
        if (u.selectionSet || u.docChanged || u.viewportChanged) follow(u.view, state);
      }),
    ],
  });
  const max = from.text.length;
  const view = new EditorView({
    parent: stage,
    state: EditorState.create({
      doc: from.text,
      selection: EditorSelection.range(clamp(from.anchor, 0, max), clamp(from.head, 0, max)),
      extensions,
    }),
  });
  settleZenTitleLock(view);
  frost(overlay, state, view);
  const ink = getComputedStyle(document.documentElement).getPropertyValue("--style-fg").trim();
  if (ink) view.dom.style.color = ink;

  const measure = () => {
    const width = Number(state.settings.zenColumnWidth) || Number(state.settings.columnWidth) || 720;
    stage.style.width = `calc(${clamp(width, 200, Math.max(200, window.innerWidth - 40))}px + 2 * var(--overlay-gutter, 28px))`;
  };
  measure();
  window.addEventListener("resize", measure);

  const onKey = (e) => {
    if (e.key !== "Escape" || (e.target !== document.body && !overlay.contains(e.target))) return;
    e.preventDefault();
    e.stopPropagation();
    state.toggleZenFocus();
  };
  document.addEventListener("keydown", onKey, true);
  const onMode = () => view.dispatch({ effects: [] });
  state.on("mode-changed", onMode);

  const unmountBar = window.matchMedia("(pointer: coarse)").matches ? () => {} : mountFocusBar(overlay, state, {
    cells: zenCells(state),
    exitKeys: shortcutText(state.settings.shortcutZenFocus || "Escape"),
    onExit: () => state.toggleZenFocus(),
    onDone: () => view.focus(),
  });

  state.runtime.zenView = view;
  active = {
    overlay, view,
    leave() {
      active = null;
      state.runtime.zenView = null;
      const text = view.state.doc.toString();
      const sel = view.state.selection.main;
      window.removeEventListener("resize", measure);
      document.removeEventListener("keydown", onKey, true);
      state.off("mode-changed", onMode);
      unmountBar();
      unbindIndicator?.();
      view.destroy();
      overlay.remove();
      document.body.classList.remove("zen-focus-active");
      state.focusMode = wasFocusMode;
      state.emit("mode-changed");
      from.giveBack(text, sel);
    },
  };
  state.emit("mode-changed");
  view.focus();
  centre(view, view.state.selection.main.head);
}

export function initZenFocus(state) {
  state.on("zen-focus-changed", () => {
    if (state.zenFocus) enter(state);
    else active?.leave();
  });
  state.on("settings-changed", () => {
    if (!active) return;
    active.overlay.style.setProperty("--zen-font-size", `${state.settings.zenFocusFontSize || 30}px`);
    frost(active.overlay, state, active.view);
  });
}

/** Zen's text while it is open, for a save that can't wait for the exit. */
export const zenText = () => active?.view.state.doc.toString() ?? null;
