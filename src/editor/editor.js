/**
 * The Doc editor: one CodeMirror view, a state for each Doc opened lately
 * so that undo and the caret are where they were left.
 */
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { getActiveTheme } from "../themes/index.js";
import {
  buildShortcutExtension, createBaseExtensions, headingHighlight, isProgrammaticUpdate, programmaticAnnotations, readOnly,
} from "./base-extensions.js";
import { matchesIn } from "../app/search-match.js";
import { applyBlockCursor } from "./block-cursor.js";
import { setFindHighlights, setFindHighlightsEffect } from "./find-decorations.js";
import { flashRange } from "./flash-range.js";
import { bindLineIndicatorToContainer } from "./line-indicator.js";
import { applyEditorScrollerPadding, applyFullscreen, applyModes, publishColumn, updateRatchetTimer } from "./modes.js";
import { createMainEditorRunway } from "./plugins/bottom-runway.js";
import { clearEncourageTyping, initEncourageTyping, onEncourageKeystroke } from "./plugins/encourage-typing.js";
import { updateStickyHeaders } from "./plugins/sticky-headers.js";
import {
  applyTypewriterPadding, ensureTypewriterRunway, getTypewriterBoundary, removeTypewriterBoundary, repositionTypewriterBoundary,
  scrollCursorToTypewriterLine, setupTypewriterBoundary, stripTypewriterRunway, stripTypewriterRunwayText,
  typewriterDocEnd, typewriterRunwayAnnotation,
} from "./plugins/typewriter.js";
import { scheduleWordCountRecompute, updateWordCountDisplay } from "./plugins/word-count.js";
import { bypassRatchet, setRatchetAnchor } from "./ratchet.js";

const KEPT = 20;

/** @param {(text: string) => void} onEdit  Called after typing. */
export function createEditor(container, state, onEdit) {
  const runwayOnly = (u) => u.docChanged && u.transactions.every((tr) => tr.annotation(typewriterRunwayAnnotation));

  const listener = EditorView.updateListener.of((u) => {
    if (u.docChanged || u.selectionSet) scheduleWordCountRecompute(state);
    if (u.docChanged && !isProgrammaticUpdate(u) && !runwayOnly(u)) {
      if (state.ratchetMode) onEncourageKeystroke(u.view, state);
      onEdit();
    }
    if (state.typewriterMode && !runwayOnly(u) && (u.docChanged || u.selectionSet || u.focusChanged)) {
      requestAnimationFrame(() => {
        if (u.docChanged) ensureTypewriterRunway(u.view, state);
        scrollCursorToTypewriterLine(u.view, state);
      });
    }
    // Ratchet writes at the end, whatever put the caret elsewhere.
    if (state.ratchetMode && u.selectionSet) {
      const end = u.state.doc.length;
      const { anchor, head } = u.state.selection.main;
      if (anchor !== end || head !== end) u.view.dispatch({ selection: { anchor: end } });
    }
  });

  const { extensions, themeComp, highlightComp, shortcutComp, editableComp } = createBaseExtensions(state, null, {
    main: true,
    extra: [listener, createMainEditorRunway(state), typewriterDocEnd(state)],
  });
  const fresh = () => EditorState.create({ doc: "", extensions });
  const view = new EditorView({ state: fresh(), parent: container });
  const kept = new Map();

  /** Make the text `text` by the smallest change that will do, so the
   *  caret and the undo history come through it. */
  function become(text) {
    const cur = view.state.doc.toString();
    if (cur === text) return;
    let from = 0;
    const max = Math.min(cur.length, text.length);
    while (from < max && cur.charCodeAt(from) === text.charCodeAt(from)) from++;
    let a = cur.length;
    let b = text.length;
    while (a > from && b > from && cur.charCodeAt(a - 1) === text.charCodeAt(b - 1)) { a--; b--; }
    view.dispatch({
      changes: { from, to: a, insert: text.slice(from, b) },
      annotations: [bypassRatchet.of(true), ...programmaticAnnotations()],
    });
  }

  const holdLine = () => {
    if (!state.typewriterMode || !getTypewriterBoundary()) return;
    repositionTypewriterBoundary(state);
    applyTypewriterPadding(view, state);
    requestAnimationFrame(() => scrollCursorToTypewriterLine(view, state));
  };
  window.addEventListener("resize", () => { publishColumn(state); holdLine(); });
  window.visualViewport?.addEventListener("resize", holdLine);

  let ratcheting = false;
  state.on("mode-changed", () => {
    const top = view.scrollDOM.scrollTop;
    applyModes(state);
    updateRatchetTimer(state);
    updateWordCountDisplay(state);
    view.dispatch({ effects: [] });
    if (state.ratchetMode !== ratcheting) {
      ratcheting = state.ratchetMode;
      if (ratcheting) {
        // From here on: what is written stays written.
        setRatchetAnchor(view, view.state.selection.main.head);
        view.focus();
        initEncourageTyping(view, state, bypassRatchet);
      } else {
        setRatchetAnchor(view, 0);
        clearEncourageTyping();
      }
    }
    if (state.typewriterMode) {
      setupTypewriterBoundary(view, state);
    } else {
      stripTypewriterRunway(view);
      removeTypewriterBoundary(view, state);
      applyEditorScrollerPadding(state);
      if (!state.ratchetMode) view.scrollDOM.scrollTop = top;
    }
  });

  state.on("fullscreen-changed", async () => {
    await applyFullscreen(state);
    // The Mac's transition leaves CodeMirror deaf to keys until it has
    // been blurred and focused.
    setTimeout(() => {
      const target = state.runtime.zenView || view;
      target.contentDOM.blur();
      target.focus();
      publishColumn(state);
      holdLine();
    }, 100);
  });

  state.on("theme-changed", () => {
    view.dispatch({ effects: [
      themeComp.reconfigure(getActiveTheme(state.settings)?.extension || []),
      highlightComp.reconfigure(headingHighlight(state)),
    ] });
  });
  state.on("settings-changed", () => {
    const s = state.settings;
    const style = s.activeStyleId ? s.styles.find((x) => x.id === s.activeStyleId) : null;
    document.documentElement.style.setProperty("--font-size", `${style?.fontSize || s.fontSize}px`);
    document.documentElement.style.setProperty("--line-height", style?.lineHeight || s.lineHeight);
    publishColumn(state);
    view.dispatch({ effects: [
      highlightComp.reconfigure(headingHighlight(state)),
      shortcutComp.reconfigure(buildShortcutExtension(state)),
    ] });
    if (getTypewriterBoundary()) getTypewriterBoundary().style.opacity = s.typewriterLineOpacity ?? 0.08;
    updateStickyHeaders(view, state);
    applyBlockCursor(state);
    updateWordCountDisplay(state);
  });
  state.on("style-changed", () => applyBlockCursor(state));
  state.on("item-opened", () => updateWordCountDisplay(state));

  const editor = {
    view,
    /** The text, without the blank lines Typewriter adds to scroll on. */
    getContent() {
      const text = view.state.doc.toString();
      return state.typewriterMode ? stripTypewriterRunwayText(text) : text;
    },
    /** Another Doc: its own undo history, never the last one's. */
    load(key, text, { locked = false } = {}) {
      const live = [themeComp, highlightComp, shortcutComp].map((c) => [c, c.get(view.state)]);
      view.setState(kept.get(key) || fresh());
      kept.delete(key);
      view.dispatch({ effects: [
        ...live.map(([c, value]) => c.reconfigure(value || [])),
        editableComp.reconfigure(locked ? readOnly : []),
        // What a search had lit when this one was put away.
        setFindHighlightsEffect.of({ matches: [], current: -1 }),
      ] });
      become(text);
      if (state.typewriterMode) ensureTypewriterRunway(view, state);
      if (state.ratchetMode) setRatchetAnchor(view, text.length);
      scheduleWordCountRecompute(state);
      requestAnimationFrame(() => applyEditorScrollerPadding(state));
    },
    /** Put the open Doc's history away under `key`. */
    stash(key) {
      if (!key) return;
      kept.delete(key);
      kept.set(key, view.state);
      while (kept.size > KEPT) kept.delete(kept.keys().next().value);
    },
    /** The open Doc changed somewhere else. */
    receive(text) {
      become(text);
      if (state.typewriterMode) ensureTypewriterRunway(view, state);
    },
    /** Light what a search found in here; "" puts it out. With `go` one of
     *  them comes into view, the caret with it: "first", or the "next"
     *  after the caret, and round to the first again. */
    light(query, go = "") {
      const all = query ? matchesIn(editor.getContent(), query) : [];
      setFindHighlights(view, all, -1);
      if (!go || !all.length) return;
      const { head } = view.state.selection.main;
      const to = (go === "next" && all.find((m) => m.from > head)) || all[0];
      view.dispatch({ selection: { anchor: to.from }, effects: EditorView.scrollIntoView(to.from, { y: "center" }) });
      flashRange(view, to.from, to.to);
    },
    focus: () => view.focus(),
  };
  state.editor = editor;
  applyModes(state);
  publishColumn(state);
  applyBlockCursor(state);
  bindLineIndicatorToContainer(container, state);
  updateRatchetTimer(state);
  if (state.typewriterMode) requestAnimationFrame(() => setupTypewriterBoundary(view, state));
  return editor;
}
