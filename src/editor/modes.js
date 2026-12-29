/** What a mode does to the page around the text. */
import { applyTypewriterPadding } from "./plugins/typewriter.js";
import { isIOS } from "../settings/settings-ui.js";
import { IN_APP } from "../app/library.js";

/** Typewriter pads the scroller to hold the line; otherwise nothing does. */
export function applyEditorScrollerPadding(state) {
  const scroller = state.editor?.view.scrollDOM;
  if (!scroller) return;
  if (state.typewriterMode) applyTypewriterPadding(state.editor.view, state);
  else scroller.style.paddingTop = scroller.style.paddingBottom = "";
}

export function applyModes(state) {
  const app = document.getElementById("app");
  const dummy = state.privateMode && state.settings.privacyMode === "dummy";
  app.classList.toggle("ratchet-active", state.ratchetMode);
  app.classList.toggle("typewriter-mode", state.typewriterMode);
  document.body.classList.toggle("focus-mode-active", state.focusMode);
  // On both: Ennous's stylesheets look for these in either place.
  for (const el of [app, document.body]) {
    el.classList.toggle("private-mode", state.privateMode);
    el.classList.toggle("dummy-mode", dummy);
  }
}

/** Full screen is the Mac's; iPadOS sizes its own windows. */
export async function applyFullscreen(state) {
  document.getElementById("app").classList.toggle("fullscreen-mode", state.isFullscreen);
  if (!IN_APP || isIOS()) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const win = getCurrentWindow();
  try { await win.setSimpleFullscreen(state.isFullscreen); } catch { await win.setFullscreen(state.isFullscreen); }
  await win.setFocus();
}

/** Where the text column is, for what hangs over it: the word count and
 *  the Ratchet clock. The column itself is placed by the stylesheet. */
export function publishColumn(state) {
  const root = document.documentElement.style;
  root.setProperty("--doc-column-width", `${state.settings.columnWidth}px`);
  const box = document.getElementById("editor-container")?.getBoundingClientRect();
  if (box?.width) root.setProperty("--doc-column-center", `${Math.round(box.left + box.width / 2)}px`);
}

let tick = null;
/** The Ratchet clock, or the way out of a session that has none. */
export function updateRatchetTimer(state) {
  clearTimeout(tick);
  document.querySelector(".ratchet-timer")?.remove();
  if (!state.ratchetMode) return;
  const el = document.createElement(state.ratchetEndTime ? "div" : "button");
  el.className = `ratchet-timer${state.ratchetEndTime ? "" : " untimed"}`;
  document.body.appendChild(el);
  if (!state.ratchetEndTime) {
    el.textContent = "End Ratchet";
    // The press must not take the caret out of the text.
    for (const press of ["pointerdown", "mousedown"]) el.addEventListener(press, (e) => e.preventDefault());
    el.addEventListener("click", () => state.stopRatchet());
    return;
  }
  const show = () => {
    const left = state.ratchetEndTime - Date.now();
    if (left <= 0) { state.stopRatchet(); return; }
    el.textContent = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, "0")}`;
    tick = setTimeout(show, left % 1000 || 1000);
  };
  show();
}
