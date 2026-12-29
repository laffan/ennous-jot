/**
 * The box a notebook's text is typed in: Ennous's (its
 * notebook/ui/text-editor.ts), without the pickers for wikilinks and
 * citations, which have nothing to link to here.
 */
import type { DrawingState } from "../state";
import { FONT_FAMILY, LINE_HEIGHT_RATIO } from "../types";
import { canvasToScreen } from "../utils";
import { attachTextFocusMode } from "./text-focus-mode";
import { attachTextCampfire } from "./text-campfire";
import { h } from "./dom-helpers";

/**
 * Handle exposing minimal controls to outside callers (e.g. the Zotero
 * search modal). Set when a text-shape editor is actively open; cleared
 * on commit or end-editing. Used to let the modal suspend blur-commit
 * while it owns focus, then insert text back into the textarea.
 */
export interface ActiveNotebookTextEditor {
  textarea: HTMLTextAreaElement;
  state: DrawingState;
  suspendCommitOnBlur: () => void;
  resumeCommitOnBlur: () => void;
  insertAtSelection: (text: string) => void;
  focus: () => void;
}

let _activeNotebookTextEditor: ActiveNotebookTextEditor | null = null;

export function getActiveNotebookTextEditor(): ActiveNotebookTextEditor | null {
  return _activeNotebookTextEditor;
}

/** Mirror the active handle onto `window` so consumers that can't do an
 *  async `import()` before focus-stealing (e.g. the command palette,
 *  which needs to suspend commit-on-blur before its own input focuses)
 *  can reach it synchronously. */
function setActiveHandle(handle: ActiveNotebookTextEditor | null) {
  _activeNotebookTextEditor = handle;
  if (typeof window !== "undefined") {
    (window as unknown as { __activeNotebookTextEditor: ActiveNotebookTextEditor | null }).__activeNotebookTextEditor = handle;
  }
}

export function createTextEditor(state: DrawingState): HTMLElement {
  const container = h("div", { style: { position: "absolute", top: "0", left: "0", width: "0", height: "0", overflow: "visible", zIndex: "200", pointerEvents: "none" } });

  const measureDiv = h("div", {
    style: { position: "absolute", visibility: "hidden", height: "auto", width: "auto", padding: "0", border: "none", pointerEvents: "none", whiteSpace: "pre", wordBreak: "keep-all" },
    attrs: { "aria-hidden": "true" },
  });
  container.appendChild(measureDiv);

  const textarea = document.createElement("textarea");
  textarea.className = "inline-text-editor";
  Object.assign(textarea.style, {
    position: "absolute", background: "transparent", border: "none", outline: "none",
    padding: "0", margin: "0", resize: "none", overflow: "hidden",
    minWidth: "20px", zIndex: "200", boxSizing: "content-box",
    whiteSpace: "pre", wordBreak: "keep-all", pointerEvents: "auto", display: "none",
  });
  container.appendChild(textarea);
  // Focus mode (⌘S): sentence dimming and the typing veil (text-focus-mode.ts).
  const focusMode = attachTextFocusMode(state, container, textarea);
  // Campfire Cursor: the text lit only round the caret (text-campfire.ts).
  const campfire = attachTextCampfire(state, container, textarea);
  // When a caller (e.g. the Zotero search modal) wants to temporarily
  // steal focus without triggering the commit-on-blur flow, they flip
  // `commitSuspended = true` and restore it when done.
  let commitSuspended = false;

  textarea.addEventListener("input", () => {
    if (!state.editingText) return;
    state.updateEditingText(textarea.value);
  });

  // In brainstorm mode, Enter commits text (Shift+Enter for newline)
  textarea.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && state.brainstormMode && state.editingText) {
      e.preventDefault();
      state.endEditingText();
      return;
    }
    // The Docs editing shortcuts, by the user's own bindings
    // (editor/textarea-commands.js). The flowchart's ⌘-arrows aren't
    // among them, so they still reach the branch below.
    const docsKey = (window as unknown as { __ennousInlineTextKey?: (e: KeyboardEvent, t: HTMLTextAreaElement) => boolean }).__ennousInlineTextKey;
    if (docsKey && !e.isComposing && docsKey(e, textarea)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const mod = e.metaKey || e.ctrlKey;
    if (!mod || e.altKey) return;

    // Cmd+Arrow flowchart shortcuts. Commit the current edit, then open
    // a new editing context relative to that node:
    //   ⌘→  edit a new child (added to the flowchart on commit)
    //   ⌘↓  edit a new sibling (or new node below if no parent)
    //   ⌘↑  jump back to the most recently edited node
    //   ⌘←  re-enter the flowchart parent
    // ⌘↑ works even from an empty new edit; the others need a current
    // node — otherwise let the textarea handle the cursor key normally.
    if (!e.shiftKey && (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "ArrowLeft")) {
      const editing = state.editingText;
      if (!editing) return;
      const hasText = editing.text.trim().length > 0;
      const wouldHaveCurrent = editing.shapeId || hasText;
      if (e.key !== "ArrowUp" && !wouldHaveCurrent) return;
      e.preventDefault();
      let currentId: string | null = editing.shapeId;
      if (hasText) {
        const committed = state.commitText(editing);
        if (committed) currentId = committed;
      }
      state.editingText = null;
      state.notify("editingText");
      if (e.key === "ArrowRight" && currentId) state.startEditingFlowchartChild(currentId);
      else if (e.key === "ArrowDown" && currentId) state.startEditingFlowchartSibling(currentId);
      else if (e.key === "ArrowUp") state.startEditingMostRecent(currentId ?? undefined);
      else if (e.key === "ArrowLeft" && currentId) state.startEditingFlowchartParent(currentId);
      return;
    }

    // Markdown formatting shortcuts — mirror the main editor's defaults
    // so muscle memory works inside text shapes too. ⌘B / ⌘I / ⌘= are a
    // fallback for a host without the Docs bridge above.
    const key = e.key.toLowerCase();
    if (e.shiftKey) return;
    if (docsKey && key !== "k") return;
    if (key === "b") { e.preventDefault(); applyTextareaWrap(textarea, state, "**"); return; }
    if (key === "i") { e.preventDefault(); applyTextareaWrap(textarea, state, "*"); return; }
    if (key === "=" || key === "+") { e.preventDefault(); applyTextareaWrap(textarea, state, "=="); return; }
    if (key === "k") { e.preventDefault(); applyTextareaLink(textarea, state); return; }
  });

  // Which editing session the textarea is serving — bumped each time one
  // opens. A blur's deferred commit belongs to the session it blurred:
  // the last box's blur used to land 150 ms later on whatever session
  // was open by then, so a double-click that opened a new box straight
  // after leaving one had it closed under the user's first keystrokes,
  // and the letters fell through to the canvas as tool shortcuts (S for
  // Split, G for Grab).
  let session = 0;
  let wasEditing = false;

  textarea.addEventListener("blur", () => {
    const blurred = session;
    setTimeout(() => {
      if (!state.editingText || session !== blurred) return;
      if (document.activeElement === textarea) return;
      if (commitSuspended) return;
      state.endEditingText();
    }, 150);
  });

  const handle: ActiveNotebookTextEditor = {
    textarea,
    state,
    suspendCommitOnBlur: () => { commitSuspended = true; },
    resumeCommitOnBlur: () => { commitSuspended = false; },
    insertAtSelection: (text: string) => {
      if (!state.editingText) return;
      const start = textarea.selectionStart ?? textarea.value.length;
      const end = textarea.selectionEnd ?? textarea.value.length;
      const before = textarea.value.slice(0, start);
      const after = textarea.value.slice(end);
      const next = before + text + after;
      textarea.value = next;
      const caret = start + text.length;
      textarea.setSelectionRange(caret, caret);
      state.updateEditingText(next);
    },
    focus: () => {
      setTimeout(() => {
        textarea.focus();
        const pos = textarea.selectionEnd ?? textarea.value.length;
        textarea.setSelectionRange(pos, pos);
      }, 0);
    },
  };

  function update() {
    let opened = false;
    if (!!state.editingText !== wasEditing) {
      wasEditing = !!state.editingText;
      if (wasEditing) { session++; opened = true; }
    }
    if (!state.editingText) {
      textarea.style.display = "none";
      focusMode.sync();
      campfire.sync();
      if (_activeNotebookTextEditor === handle) setActiveHandle(null);
      commitSuspended = false;
      return;
    }
    // Register this editor as the globally-active notebook text editor so
    // outside callers (like the Zotero modal, the command palette) can
    // find it — both via the exported accessor and synchronously via
    // `window.__activeNotebookTextEditor`.
    setActiveHandle(handle);

    const et = state.editingText;
    const scaledFontSize = et.fontSize * state.camera.zoom;
    const scaledLineHeight = scaledFontSize * LINE_HEIGHT_RATIO;
    const screenPos = canvasToScreen(et.position, state.camera);

    const fontStyle = {
      // The shape's own face / weight when it has one (proof notes), so
      // what the user types looks like what commits.
      fontFamily: `${et.fontFamily || state.fontFamily}, ${FONT_FAMILY}`,
      fontWeight: et.bold ? "bold" : "normal",
      fontSize: scaledFontSize + "px",
      lineHeight: scaledLineHeight + "px",
    };

    Object.assign(measureDiv.style, fontStyle);
    const resolvedColor = et.color === "#000000" ? state.theme.foreground : et.color;
    const isEmpty = !et.text;
    Object.assign(textarea.style, fontStyle, {
      display: "block",
      left: screenPos.x + "px",
      top: screenPos.y + "px",
      color: resolvedColor,
      // Hide native caret when showing custom blinking border; show it once typing
      caretColor: isEmpty ? "transparent" : resolvedColor,
      minHeight: (scaledLineHeight + 4) + "px",
      // Blinking left border as cursor indicator when empty
      borderLeft: isEmpty ? `2px solid ${resolvedColor}` : "none",
      paddingLeft: isEmpty ? "2px" : "0",
    });
    textarea.classList.toggle("empty-cursor", isEmpty);

    // Sync value if different (avoid cursor jump)
    if (textarea.value !== et.text) textarea.value = et.text;

    // Auto-resize — respect width constraint if the shape has one
    const hasWidth = et.width && et.width > 0;
    const scaledWidth = hasWidth ? et.width! * state.camera.zoom : 0;

    if (hasWidth) {
      // Fixed width: textarea wraps within the shape's width
      textarea.style.whiteSpace = "pre-wrap";
      textarea.style.wordBreak = "break-word";
      textarea.style.width = scaledWidth + "px";
      measureDiv.style.whiteSpace = "pre-wrap";
      measureDiv.style.wordBreak = "break-word";
      measureDiv.style.width = scaledWidth + "px";
    } else {
      // Auto-width: grow with content
      textarea.style.whiteSpace = "pre";
      textarea.style.wordBreak = "keep-all";
      textarea.style.width = "auto";
      measureDiv.style.whiteSpace = "pre";
      measureDiv.style.wordBreak = "keep-all";
      measureDiv.style.width = "auto";
    }

    measureDiv.textContent = et.text || "\u00A0";
    if (et.text.endsWith("\n")) measureDiv.textContent += "\u00A0";

    if (!hasWidth) {
      textarea.style.width = (measureDiv.scrollWidth + 2) + "px";
    }
    textarea.style.height = measureDiv.scrollHeight + "px";
    focusMode.sync(resolvedColor);
    campfire.sync();

    // Focus now *and* after a beat. The immediate call is for iOS: a
    // focus() only raises the on-screen keyboard while the tap that asked
    // for it is still being handled, and `notify` dispatches in a
    // microtask of that same pointer event — a timer is already outside
    // it. With only the delayed call, a tap with the Text tool opened the
    // box with no keyboard and a second tap on it was needed to type. The
    // delayed call stays because on a mouse the press's own default
    // action (mousedown on the canvas) takes the focus straight back.
    if (document.activeElement !== textarea) {
      if (opened) {
        try {
          textarea.focus();
          textarea.setSelectionRange(textarea.value.length, textarea.value.length);
        } catch { /* detached mid-update */ }
      }
      setTimeout(() => {
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
      }, 20);
    }
  }

  state.addEventListener("change", update);
  update();
  return container;
}

/** Toggle a paired marker (e.g. `**`, `*`, `==`) around the textarea's
 *  current selection. Mirrors the main editor's `toggleWrap` semantics:
 *  insert markers when nothing is selected, unwrap markers that already
 *  hug the selection (inside or outside), otherwise wrap. */
function applyTextareaWrap(textarea: HTMLTextAreaElement, state: DrawingState, marker: string) {
  const value = textarea.value;
  const start = textarea.selectionStart ?? value.length;
  const end = textarea.selectionEnd ?? value.length;
  const mLen = marker.length;

  let next: string;
  let caretStart: number;
  let caretEnd: number;

  if (start === end) {
    next = value.slice(0, start) + marker + marker + value.slice(end);
    caretStart = caretEnd = start + mLen;
  } else {
    const selected = value.slice(start, end);
    if (selected.startsWith(marker) && selected.endsWith(marker) && selected.length >= mLen * 2) {
      const inner = selected.slice(mLen, -mLen);
      next = value.slice(0, start) + inner + value.slice(end);
      caretStart = start;
      caretEnd = start + inner.length;
    } else {
      const before = value.slice(Math.max(0, start - mLen), start);
      const after = value.slice(end, end + mLen);
      if (before === marker && after === marker) {
        next = value.slice(0, start - mLen) + selected + value.slice(end + mLen);
        caretStart = start - mLen;
        caretEnd = end - mLen;
      } else {
        next = value.slice(0, start) + marker + selected + marker + value.slice(end);
        caretStart = start + mLen;
        caretEnd = end + mLen;
      }
    }
  }

  textarea.value = next;
  textarea.setSelectionRange(caretStart, caretEnd);
  if (state.editingText) state.updateEditingText(next);
}

/** Insert a `[text](url)` link at the current selection. With selected
 *  text, the URL placeholder is the selection target so the user can
 *  start typing it immediately; with no selection the cursor lands
 *  inside the empty `[]` so they can type the link text first. */
function applyTextareaLink(textarea: HTMLTextAreaElement, state: DrawingState) {
  const value = textarea.value;
  const start = textarea.selectionStart ?? value.length;
  const end = textarea.selectionEnd ?? value.length;
  const selected = value.slice(start, end);
  const URL_PLACEHOLDER = "url";
  const inserted = `[${selected}](${URL_PLACEHOLDER})`;
  const next = value.slice(0, start) + inserted + value.slice(end);
  textarea.value = next;

  if (selected.length === 0) {
    const caret = start + 1; // inside the empty [
    textarea.setSelectionRange(caret, caret);
  } else {
    const urlStart = start + 1 + selected.length + 2; // after "[selected]("
    const urlEnd = urlStart + URL_PLACEHOLDER.length;
    textarea.setSelectionRange(urlStart, urlEnd);
  }
  if (state.editingText) state.updateEditingText(next);
}
