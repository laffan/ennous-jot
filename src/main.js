/**
 * Jot starts with somewhere to write. The editor is made from what this
 * device remembers and is ready for keys before the library has been
 * found; what is typed meanwhile is kept once it has.
 */
/* global console */
import "./font-imports.js";
import { createState } from "./app/app-state.js";
import { createActions } from "./app/actions.js";
import { createCloud } from "./app/cloud.js";
import { createKeyboardBar } from "./app/keyboard-bar.js";
import { getLibrary, IN_APP } from "./app/library.js";
import { createLinks } from "./app/links.js";
import { onLink, onNative, raiseKeyboard, setNativeAppearance, setSummonShortcut } from "./app/native.js";
import { createPalette } from "./app/palette.js";
import { createSession } from "./app/session.js";
import { installSettings } from "./app/settings-modal.js";
import { createShell } from "./app/shell.js";
import { createSidebar } from "./app/sidebar.js";
import { builtInStyles } from "./app/styles.js";
import { installTaps } from "./app/taps.js";
import { buildEditorCommands } from "./editor/commands.js";
import { createEditor } from "./editor/editor.js";
import { installFileDrop } from "./editor/file-drop.js";
import { showImportToast as toast } from "./editor/import-toast.js";
import { openQuickFind } from "./editor/quick-find.js";
import { wireSystemTextChecks } from "./editor/system-text-checks.js";
import { initZenFocus } from "./editor/zen-focus.js";
import { installHistoryKeys } from "./history-keys.js";
import { dispatchDomShortcut, matchesDomEvent } from "./shortcuts.js";
import { applyActiveStyle, applyFocusModeOpacity } from "./style-application.js";
import { installIOSChromeRepaint } from "./theme-colors.js";
import { button } from "./ui/controls.js";
import { isDialogOpen } from "./ui/dialog.js";

const patches = { settings: {}, styles: {} };
let patchTimer = null;
let library = null;
/** A slider moves many times a second; the disk hears where it stopped. */
function keepSettings(name, patch) {
  Object.assign(patches[name], patch);
  clearTimeout(patchTimer);
  patchTimer = setTimeout(flushSettings, 400);
}
async function flushSettings() {
  clearTimeout(patchTimer);
  if (!library) return;
  for (const name of ["settings", "styles"]) {
    const patch = patches[name];
    if (!Object.keys(patch).length) continue;
    patches[name] = {};
    await library.updateStore(name, patch).catch((e) => console.error("[settings]", e));
  }
}

const state = createState({ builtInStyles, save: keepSettings });
window.__ennousState__ = state; // the notebook engine reads it by this name

let session = null;
const editor = createEditor(document.getElementById("editor-container"), state, () => session.edited());
session = createSession(state, editor);
const shell = createShell(state);
const actions = createActions(state, session);
const sidebar = createSidebar(state, session, actions, shell);
const palette = createPalette(state, session, actions, shell);
const cloud = createCloud(state, session, { before: flushSettings, note: (text) => sidebar.note(text) });
installSettings(state, shell, palette, cloud);
createKeyboardBar(state);
initZenFocus(state);
installFileDrop(state);
installHistoryKeys();
installTaps(state);
wireSystemTextChecks(state);
installIOSChromeRepaint?.(state);

const restyle = () => { applyActiveStyle(state); applyFocusModeOpacity(state); state.emit("theme-changed"); };
state.on("style-changed", restyle);
let appearance = null;
state.on("settings-changed", () => {
  applyFocusModeOpacity(state);
  if (state.settings.appearance !== appearance) setNativeAppearance(appearance = state.settings.appearance);
});
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", restyle);
restyle();
state.emit("settings-changed");
if (state.typewriterMode || state.ratchetMode) state.emit("mode-changed");

// ---- Starting something ----
state.on("new-doc", () => { shell.closeDrawer(); session.newDoc(); void raiseKeyboard(); });
state.on("new-notebook", () => { shell.closeDrawer(); void session.newNotebook(); });
state.on("find-here", () => openQuickFind(editor.view));
state.on("find-everywhere", () => sidebar.find());

/** What the settings say to open with. */
function start({ launch = false } = {}) {
  const { onOpen, lastItemId } = state.settings;
  if (state.ratchetMode) { editor.focus(); return; }
  if (onOpen === "inbox") {
    if (!launch) session.newDoc({ focus: false });
    sidebar.show("inbox");
    shell.openSidebar();
  } else if (onOpen === "last") {
    if (launch && lastItemId && session.isBlank) void session.openItem(lastItemId, { focus: true });
  } else {
    if (!launch) session.newDoc();
    editor.focus();
    void raiseKeyboard();
  }
}

// ---- Keys, wherever the focus is ----
const commands = buildEditorCommands();
window.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || isDialogOpen()) return;
  if (matchesDomEvent(e, "Mod+P")) { e.preventDefault(); state.emit("toggle-palette"); return; }
  if (matchesDomEvent(e, "Mod+,")) { e.preventDefault(); state.emit("open-settings"); return; }
  const inField = e.target?.closest?.("input, textarea, [contenteditable]") && !e.target.closest(".cm-editor");
  if (inField && !e.metaKey && !e.ctrlKey) return;
  const view = state.surface === "doc" ? state.runtime.zenView || editor.view : null;
  if (dispatchDomShortcut(e, state, commands, view)) e.preventDefault();
});

// ---- Read-only, and why ----
const note = document.getElementById("trash-note");
note.innerHTML = `<span>In the Trash</span>${button("Put back", { kind: "quiet" })}`;
note.querySelector("button").addEventListener("click", () => actions.move(state.item, "inbox"));
const showTrash = () => { note.hidden = state.item?.place !== "trash"; };
state.on("item-opened", showTrash);
state.on("items-changed", showTrash);

// ---- Leaving and coming back ----
let away = 0;
function leaving() {
  away = Date.now();
  void session.save();
  void flushSettings();
}
function returning() {
  const minutes = away ? (Date.now() - away) / 60000 : 0;
  away = 0;
  const after = state.settings.newAfterMinutes;
  if (state.runtime.ready) void refresh();
  if (after >= 0 && minutes >= after && !isDialogOpen() && !state.zenFocus) start();
}
document.addEventListener("visibilitychange", () => {
  // A Mac window is "hidden" when another covers it, which isn't leaving.
  if (IN_APP && !shell.isTouch) { if (document.hidden) void session.save(); return; }
  if (document.hidden) leaving(); else if (away) returning();
});
window.addEventListener("pagehide", leaving);
window.addEventListener("blur", () => void session.save());
void onNative("window-hidden", leaving);
void onNative("summoned", () => { if (away) returning(); else editor.focus(); });

let refreshing = null;
/** iCloud tells of changes one file at a time; one look answers them all. */
function refresh() {
  refreshing ??= new Promise((r) => { setTimeout(r, 250); }).then(() => { refreshing = null; return session.refresh(); })
    .catch((e) => console.warn("[refresh]", e));
  return refreshing;
}

// ---- Links, from Shortcuts, Control Center and other apps ----
let came = false;
const links = createLinks(session, shell, palette, { library: () => opening, refresh });
/** Whoever comes by a link has said what they came for, and isn't also
 *  given what the settings start with. */
function come(link) {
  came = true;
  if (away) {
    away = 0;
    if (state.runtime.ready) void refresh();
  }
  return links.follow(link).catch((e) => console.error("[link]", e));
}
state.on("new-from-clipboard", () => void links.fromClipboard());

// ---- The library ----
if (state.settings.onOpen === "new" || state.ratchetMode) start({ launch: true });
async function openLibrary() {
  try {
    library = await getLibrary();
    const opened = await library.open();
    Object.assign(state.runtime, { ready: true, cloud: opened.icloud, cloudOn: opened.on });
    state.items = opened.items;
    session.connect(library);
    state.receiveSettings(opened.settings, opened.styles);
    state.emit("items-changed");
    cloud.say();
    if (state.settings.onOpen !== "new" && !state.ratchetMode && !came) start({ launch: true });
    await library.onChange(() => void refresh());
  } catch (e) {
    console.error("[library]", e);
    toast(`The library couldn't be opened. ${e?.message || e}`, "error");
  }
}
const opening = openLibrary();
void setSummonShortcut(state.settings.shortcutOpenEditor);
let summon = state.settings.shortcutOpenEditor;
state.on("settings-changed", () => {
  if (state.settings.shortcutOpenEditor === summon) return;
  summon = state.settings.shortcutOpenEditor;
  void setSummonShortcut(summon);
});
void onLink(come);
window.__jot = { state, session, editor, shell, come }; // for the tests
