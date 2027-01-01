/**
 * The state object Ennous's modules are handed: `settings`, the modes, and
 * events under the names they listen for. Jot's is a page long because
 * there is one surface, one list and no tree.
 */
/* global localStorage, console */
import { createDefaults, DEVICE } from "./settings-defaults.js";
import { isPhone } from "../settings/settings-ui.js";

const read = (key) => {
  try { return JSON.parse(localStorage.getItem(key) || "{}") || {}; } catch { return {}; }
};
const keep = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { console.warn("[settings]", e); }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** What is kept is a copy: the editors change the objects they are given. */
const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

export function createState({ builtInStyles = [], save = async () => {} } = {}) {
  const defaults = createDefaults({ phone: isPhone() });
  const listeners = new Map();
  // What synced last time paints this launch; the library's copy follows.
  let synced = read("jot.settings");
  let savedStyles = read("jot.styles");
  const device = read("jot.device");

  function allStyles() {
    const mine = Object.values(savedStyles).filter((s) => s && !s.hidden).sort((a, b) => (a.order || 0) - (b.order || 0));
    const taken = new Set(Object.keys(savedStyles));
    return copy([...builtInStyles.filter((s) => !taken.has(s.id)), ...mine]);
  }

  /** The style that was chosen, or null for the Default: it may be gone. */
  const chosenIn = (s) => (s.styles.some((x) => x.id === s.globalStyleId) ? s.globalStyleId : null);
  let trying = null;

  const state = {
    settings: {},
    /** "doc" | "notebook" */
    surface: "doc",
    /** The open item, or null for a Doc that has no words yet. */
    item: null,
    items: [],
    editor: null,
    runtime: {},

    typewriterMode: !!(device.typewriterMode ?? defaults.typewriterMode),
    // On a phone the keyboard has the lower half.
    typewriterPosition: isPhone() ? 0.3 : 0.45,
    focusMode: false,
    zenFocus: false,
    privateMode: false,
    ratchetMode: false,
    ratchetEndTime: null,
    isFullscreen: false,
    dryMode: false,
    spellcheckMode: false,
    proofreadMode: false,
    fileTree: [],

    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
      return () => state.off(name, fn);
    },
    off(name, fn) { listeners.get(name)?.delete(fn); },
    emit(name, detail) {
      for (const fn of [...(listeners.get(name) || [])]) {
        try { fn(detail); } catch (e) { console.error(`[${name}]`, e); }
      }
    },

    /** Set settings, here and wherever they are kept. */
    async updateSettings(patch) {
      const forStore = {};
      const forStyles = {};
      for (const [key, value] of Object.entries(patch)) {
        if (key === "styles") {
          Object.assign(forStyles, stylesPatch(value));
        } else if (key === "activeStyleId") {
          clearTimeout(trying);
          state.settings.activeStyleId = value;
        } else if (DEVICE.has(key)) {
          device[key] = value;
          state.settings[key] = value;
        } else {
          // Against what is kept, not what is showing: a slider has shown
          // its value already by the time it is asked to keep it.
          state.settings[key] = value;
          if (same(key in synced ? synced[key] : defaults[key], value)) continue;
          synced[key] = copy(value);
          forStore[key] = copy(value);
        }
      }
      if (Object.keys(forStyles).length) {
        Object.assign(savedStyles, forStyles);
        for (const id of Object.keys(savedStyles)) if (savedStyles[id] === null) delete savedStyles[id];
        state.settings.styles = allStyles();
      }
      keep("jot.device", device);
      keep("jot.settings", synced);
      keep("jot.styles", savedStyles);
      state.emit("settings-changed");
      if (Object.keys(forStore).length) await save("settings", forStore);
      if (Object.keys(forStyles).length) await save("styles", forStyles);
    },

    /** The library's copy, at launch and when another device changed it. */
    receiveSettings(settings, styles) {
      if (same(settings, synced) && same(styles, savedStyles)) return;
      synced = { ...settings };
      savedStyles = { ...styles };
      keep("jot.settings", synced);
      keep("jot.styles", savedStyles);
      assemble();
      state.emit("settings-changed");
      state.emit("style-changed");
    },

    chosenStyleId: () => chosenIn(state.settings),
    /** Show a style without choosing it, and without an id the chosen one
     *  again. `activeStyleId` is only what is drawn, so there is nothing to
     *  keep or to put back. It waits a moment: a pointer on its way down a
     *  list would have every style in it drawn. */
    previewStyle(id = state.chosenStyleId()) {
      clearTimeout(trying);
      trying = setTimeout(() => {
        if (state.settings.activeStyleId === id) return;
        state.settings.activeStyleId = id;
        // A style whose caret can't light the campfire puts it out. One that
        // is only being looked at doesn't.
        const { campfire } = state.runtime;
        state.runtime.campfire = false;
        state.emit("style-changed");
        state.runtime.campfire = campfire;
      }, 60);
    },

    getDeskGlobalStyleId: () => state.settings.globalStyleId || null,
    setDeskGlobalStyleId(id) { return state.updateSettings({ globalStyleId: id || null }); },

    toggleFocus() { state.focusMode = !state.focusMode; state.emit("mode-changed"); },
    togglePrivate() { state.privateMode = !state.privateMode; state.emit("mode-changed"); },
    toggleTypewriter() {
      if (state.ratchetMode) return;
      state.typewriterMode = !state.typewriterMode;
      state.emit("mode-changed");
      void state.updateSettings({ typewriterMode: state.typewriterMode });
    },
    toggleZenFocus() {
      state.zenFocus = !state.zenFocus;
      state.emit("mode-changed");
      state.emit("zen-focus-changed");
    },
    toggleFullscreen() { state.isFullscreen = !state.isFullscreen; state.emit("fullscreen-changed"); },
    /** `minutes` null runs until it is stopped, over a relaunch too. */
    startRatchet(minutes) {
      state.ratchetMode = true;
      state.ratchetEndTime = minutes == null ? null : Date.now() + minutes * 60000;
      localStorage.setItem("jot.ratchet", String(state.ratchetEndTime ?? "untimed"));
      state.emit("mode-changed");
    },
    stopRatchet() {
      state.ratchetMode = false;
      state.ratchetEndTime = null;
      localStorage.removeItem("jot.ratchet");
      state.emit("mode-changed");
    },

    // Asked of every surface by the shared modules; nothing to do here.
    markDirty() {},
    trackKeystroke() {},
  };

  /** What changed between the list the caller has and what is stored. */
  function stylesPatch(next) {
    const patch = {};
    const builtIn = new Map(builtInStyles.map((s) => [s.id, s]));
    next.forEach((style, i) => {
      const was = savedStyles[style.id] || builtIn.get(style.id);
      if (!was || !same({ ...was, order: 0 }, { ...style, order: 0 })) {
        patch[style.id] = copy({ ...style, order: style.order ?? was?.order ?? Date.now() + i });
      }
    });
    const left = new Set(next.map((s) => s.id));
    for (const style of allStyles()) {
      if (!left.has(style.id)) patch[style.id] = builtIn.has(style.id) ? { id: style.id, hidden: true } : null;
    }
    return patch;
  }

  function assemble() {
    const s = { ...defaults, ...synced };
    for (const key of DEVICE) if (key in device) s[key] = device[key];
    s.styles = allStyles();
    s.activeStyleId = chosenIn(s);
    state.settings = s;
  }
  assemble();

  const ratchet = localStorage.getItem("jot.ratchet");
  if (ratchet === "untimed" || Number(ratchet) > Date.now()) {
    state.ratchetMode = true;
    state.ratchetEndTime = ratchet === "untimed" ? null : Number(ratchet);
  }
  return state;
}
