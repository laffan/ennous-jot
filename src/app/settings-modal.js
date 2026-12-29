/**
 * Settings: four pages beside a list of them, or on a phone under a row
 * of tabs. Each change is kept as it is made.
 */
import { createDefaults } from "./settings-defaults.js";
import { conflictWith, SHORTCUTS } from "./shortcuts-list.js";
import { mountStyles } from "./styles-page.js";
import { button, escAttr, row, segmented, select, slider, switchBox, syncSegmented } from "../ui/controls.js";
import { ICON_CLOSE, iconButton } from "../ui/icons.js";
import { openDialog } from "../ui/dialog.js";
import { shortcutKeyFromEvent } from "../shortcuts.js";
import { shortcutText } from "../ui/shortcut-text.js";
import { assignTripleTap, TRIPLE_TAP_GESTURES } from "../ui/triple-tap-gestures.js";
import { TAPS, tapFor } from "./taps.js";
import { beginCampfire, endCampfire } from "../campfire/campfire.js";
import { campfireAvailable, isCampfireOn, LIMITS, readCampfireOptions, saveCampfireOptions } from "../campfire/campfire-store.js";

const TABS = [["general", "General"], ["editor", "Editor"], ["styles", "Styles"], ["shortcuts", "Shortcuts"]];

export function installSettings(state, shell, palette) {
  let dialog = null;
  let tab = "general";
  let endPage = null;

  function open(at) {
    if (at) tab = at;
    if (dialog) { showTab(); return; }
    if (shell.isTouch) document.activeElement?.blur?.();
    dialog = openDialog({
      title: "Settings", cancelLabel: "Close", tall: true, light: true, width: 640, className: "jot-settings",
      head: `${segmented({ options: TABS, value: tab, label: "Settings", attrs: { "data-tabs": true } })}${iconButton(ICON_CLOSE, "Close", { attrs: "data-close" })}`,
      body: `<div class="jot-settings-page"></div>`,
      onClose: () => { endPage?.(); endPage = null; dialog = null; },
    });
    const { el } = dialog;
    el.querySelector("[data-close]").addEventListener("click", () => dialog.cancel());
    el.querySelector(".ui-dialog-head").addEventListener("click", (e) => {
      const b = e.target.closest("[data-value]");
      if (b) { tab = b.dataset.value; showTab(); }
    });
    showTab();
  }

  function showTab() {
    const { el } = dialog;
    syncSegmented(el.querySelector(".ui-dialog-head .ui-segmented"), tab);
    endPage?.();
    endPage = null;
    const old = el.querySelector(".jot-settings-page");
    const page = document.createElement("div");
    page.className = `jot-settings-page is-${tab}`;
    old.replaceWith(page);
    if (tab === "styles") endPage = mountStyles(page, state, palette);
    else if (tab === "shortcuts") endPage = mountShortcuts(page);
    else mountRows(page, tab === "general" ? general() : editing());
    if (tab === "editor") mountCampfire(page);
  }

  const group = (label, ...rows) => `<section class="ui-section">${label ? `<h3 class="ui-label">${label}</h3>` : ""}${rows.filter(Boolean).join("")}</section>`;
  const s = () => state.settings;
  /** `data-key` names the setting a control writes. */
  const pick = (key, label, options, help) => row({ label, help, for: `set-${key}`, control: select(`set-${key}`, options, s()[key], { "data-key": key }) });
  const choose = (key, label, options, help) => row({ label, help, control: segmented({ options, value: s()[key], label, attrs: { "data-key": key } }) });
  const turn = (key, label, help) => row({ label, help, for: `set-${key}`, control: switchBox(`set-${key}`, s()[key], { "data-key": key }) });
  const amount = (key, label, range, unit = "", help = "") => row({
    label, help, for: `set-${key}`, className: "is-form",
    control: slider({ id: `set-${key}`, ...range, value: s()[key], text: shown(s()[key], unit), attrs: { "data-key": key, "data-unit": unit } }),
  });
  const shown = (v, unit) => (unit === "%" ? `${Math.round(v * 100)}%` : unit ? `${v}${unit}` : Number(v).toFixed(2).replace(/0$/, ""));

  function general() {
    const { cloud = "unsupported" } = state.runtime;
    const sync = {
      ready: "On. Everything here is on all your devices.",
      off: "Off. Sign in to iCloud, and turn on iCloud Drive for Jot, to have what is here on all your devices. Until then it is kept on this one, and moves over when you do.",
      unsupported: "Not available in this build. What is here stays on this device.",
    }[cloud];
    return [
      group("iCloud", `<p class="ui-help">${sync}</p>`),
      group("When Jot opens",
        choose("onOpen", "Start with", [["new", "New doc"], ["last", "Last item"], ["inbox", "Inbox"]]),
        pick("newAfterMinutes", "Also after being away", [[0, "Every time"], [1, "1 minute"], [5, "5 minutes"], [30, "30 minutes"], [-1, "Never"]], "A doc nothing is written in is never kept.")),
      group("Ennous", choose("afterSend", "After sending", [["archive", "Archive"], ["trash", "Trash"], ["keep", "Leave it"]], "Ennous gets a copy. This is what happens to the one here.")),
      group("Look", choose("appearance", "Appearance", [["auto", "System"], ["light", "Light"], ["dark", "Dark"]])),
    ].join("");
  }

  function editing() {
    return [
      group("Page",
        amount("columnWidth", "Text width", { min: 400, max: 1200, step: 20 }, "px"),
        turn("wordCountVisible", "Show the word count"),
        turn("systemTextChecks", "Spelling and autocorrect", "The system's, as you type.")),
      group("Focus",
        amount("focusModeOpacity", "Dimmed text", { min: 0.1, max: 0.9, step: 0.05 }, "%"),
        amount("zenFocusFontSize", "Zen text size", { min: 16, max: 60, step: 1 }, "px"),
        pick("zenFocusWindow", "Zen lines in focus", [[1, "1"], [3, "3"], [5, "5"], [7, "7"]])),
      campfire(),
      group("Typewriter",
        turn("typewriterMode", "Typewriter scrolling", "The line you are on stays where it is, and the page moves."),
        amount("typewriterLineOpacity", "Its line", { min: 0, max: 0.5, step: 0.01 }, "%")),
      group("Ratchet and private mode",
        turn("ratchetEncourageTyping", "Ratchet fades the text when you stop"),
        choose("privacyMode", "Private mode shows", [["blackout", "Blocks"], ["dummy", "Other text"]])),
      group("Notebooks",
        pick("notebookBackgroundPattern", "Background", [["blank", "Plain"], ["dot-grid", "Dots"], ["grid", "Grid"], ["lined", "Lines"]], "For a new one. Each keeps its own after that.")),
    ].join("");
  }

  // ---- Campfire Cursor ----
  // Its options are one setting, and whether it is lit isn't a setting at
  // all: it goes out when Jot closes. Lit, it burns as they are changed.
  const FIRE = {
    baseOpacity: ["Unlit text", 0.005, (v) => `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%`],
    brightness: ["Brightness", 0.05, (v) => `${Math.round(v * 100)}%`],
    range: ["Reach, in lines", 0.5, (v) => String(v)],
  };
  function campfire() {
    const o = readCampfireOptions(s());
    const can = campfireAvailable(s());
    const sliders = Object.entries(FIRE).map(([key, [label, step, show]]) => row({
      label, className: "is-form", for: `fire-${key}`,
      control: slider({ id: `fire-${key}`, min: LIMITS[key][0], max: LIMITS[key][1], step, value: o[key], text: show(o[key]), attrs: { "data-fire": key } }),
    }));
    return group("Campfire Cursor",
      row({
        label: "On", for: "fire-on", control: switchBox("fire-on", isCampfireOn(state), { disabled: !can }),
        help: can ? "Only the text round the caret is lit." : "Only the text round the caret is lit. It needs a Block, Underline or Thick Line caret, which you choose in Styles.",
      }),
      ...sliders,
      row({ label: "Light only the line you are on", for: "fire-currentLine", control: switchBox("fire-currentLine", o.currentLine, { "data-fire": "currentLine" }) }),
      row({ label: "In the caret's colour", for: "fire-matchCursor", control: switchBox("fire-matchCursor", o.matchCursor, { "data-fire": "matchCursor" }) }));
  }
  function mountCampfire(page) {
    page.addEventListener("input", (e) => {
      const { target } = e;
      if (target.id === "fire-on") { if (target.checked) beginCampfire(state, readCampfireOptions(s())); else endCampfire(state); return; }
      const key = target.dataset.fire;
      if (!key) return;
      const value = target.type === "checkbox" ? target.checked : Number(target.value);
      if (target.type === "range") target.nextElementSibling.textContent = FIRE[key][2](value);
      const options = { ...readCampfireOptions(s()), [key]: value };
      if (isCampfireOn(state)) beginCampfire(state, options);
      else void saveCampfireOptions(state, options);
    });
  }

  const numbers = new Set(["newAfterMinutes", "zenFocusWindow"]);
  function write(key, value) {
    if (key === "typewriterMode") { state.toggleTypewriter(); return; }
    void state.updateSettings({ [key]: numbers.has(key) ? Number(value) : value });
    if (key === "appearance") state.emit("style-changed");
  }

  function mountRows(page, html) {
    page.innerHTML = html;
    page.addEventListener("input", (e) => {
      const { key, unit } = e.target.dataset;
      if (e.target.type !== "range" || !key) return;
      const v = Number(e.target.value);
      e.target.nextElementSibling.textContent = shown(v, unit);
      write(key, v);
    });
    page.addEventListener("change", (e) => {
      const { key } = e.target.dataset;
      if (!key || e.target.type === "range") return;
      write(key, e.target.type === "checkbox" ? e.target.checked : e.target.value);
    });
    page.addEventListener("click", (e) => {
      const b = e.target.closest("[data-value]");
      const holder = b?.closest("[data-key]");
      if (!holder) return;
      syncSegmented(holder, b.dataset.value);
      write(holder.dataset.key, b.dataset.value);
    });
  }

  // ---- Shortcuts ----
  function mountShortcuts(page) {
    let recording = null;
    let query = "";
    page.innerHTML = `<div class="shortcut-search"><input type="search" class="ui-field" placeholder="Search shortcuts" aria-label="Search shortcuts" autocomplete="off" spellcheck="false" /></div><div class="jot-shortcuts"></div>`;
    const list = page.querySelector(".jot-shortcuts");
    const line = ([key, label]) => {
      if (key === "shortcutOpenEditor" && shell.isTouch) return "";
      const keys = s()[key];
      const clash = conflictWith(s(), key);
      return row({
        label: escAttr(label),
        help: clash ? `Also “${escAttr(clash)}”. The first one in this list wins.` : "",
        control: `<button type="button" class="shortcut-record${keys ? "" : " is-unset"}" data-shortcut="${key}" aria-label="${escAttr(label)}: ${escAttr(keys || "not set")}">${keys ? `<kbd>${escAttr(shortcutText(keys))}</kbd>` : "Record"}</button>`,
      });
    };
    // A key tapped by itself can't be recorded: it is the start of the others.
    const taps = (has) => {
      const shown = TAPS.filter(([, label]) => !query || has(label) || has("triple taps"));
      return shown.length ? group("Triple taps", ...shown.map(([action, label]) => row({
        label, for: `tap-${action}`, help: "Quickly, with nothing else pressed.",
        control: select(`tap-${action}`, [["", "None"], ...TRIPLE_TAP_GESTURES.map((g) => [g.id, g.label])], tapFor(s(), action), { "data-tap": action }),
      }))) : "";
    };
    function draw() {
      const has = (text) => text.toLowerCase().includes(query);
      list.innerHTML = SHORTCUTS.map(([name, all]) => {
        const rows = all.filter(([key, label]) => !query || has(label) || has(shortcutText(s()[key]) || "")).map(line).join("");
        return rows ? group(name, rows) : "";
      }).join("") + taps(has) + `<p class="ui-section">${button("Put all shortcuts back", { kind: "quiet", attrs: { "data-reset": true } })}</p>`;
    }
    const stop = () => { if (recording) { document.removeEventListener("keydown", onKey, true); recording = null; draw(); } };
    function onKey(e) {
      e.preventDefault();
      e.stopPropagation();
      if (["Meta", "Control", "Alt", "Shift"].includes(e.key)) return;
      const bare = !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey;
      if (e.key === "Escape" && bare) { stop(); return; }
      if (["Backspace", "Delete"].includes(e.key) && bare && !recording.startsWith("shortcutNb")) {
        void state.updateSettings({ [recording]: "" });
        stop();
        return;
      }
      const key = shortcutKeyFromEvent(e);
      if (!key) return;
      const parts = [e.metaKey && "Cmd", e.ctrlKey && "Ctrl", e.shiftKey && "Shift", e.altKey && "Alt", key].filter(Boolean);
      void state.updateSettings({ [recording]: parts.join("+") });
      stop();
    }
    page.addEventListener("change", (e) => {
      const { tap } = e.target.dataset;
      if (tap) void state.updateSettings({ tripleTaps: assignTripleTap(s(), tap, e.target.value) });
    });
    page.addEventListener("click", (e) => {
      if (e.target.closest("[data-reset]")) {
        const defaults = createDefaults();
        void state.updateSettings(Object.fromEntries(SHORTCUTS.flatMap(([, all]) => all.map(([key]) => [key, defaults[key]])).concat([["tripleTaps", defaults.tripleTaps]])));
        draw();
        return;
      }
      const b = e.target.closest("[data-shortcut]");
      if (!b) return;
      stop();
      recording = b.dataset.shortcut;
      const live = list.querySelector(`[data-shortcut="${recording}"]`);
      live.classList.add("recording");
      live.textContent = "Press keys… (⌫ for none)";
      // Or the dialog has the keys: a click doesn't focus a button in WebKit.
      live.dataset.ownKeys = "Enter Escape";
      live.focus();
      document.addEventListener("keydown", onKey, true);
    });
    page.querySelector("input").addEventListener("input", (e) => { query = e.target.value.trim().toLowerCase(); draw(); });
    draw();
    return () => { if (recording) document.removeEventListener("keydown", onKey, true); };
  }

  state.on("open-settings", (at) => open(at));
}
