/**
 * Everything a Doc is written with, in one list: the main editor and Zen
 * are both made of it. Ennous's list (its editor/base-extensions.js and
 * editor/editor.js), less what needs a desk around it: wikilinks,
 * citations, panes, cards, outlines, properties. Their markdown is left as
 * typed, and Ennous reads it when the Doc gets there.
 */
import { EditorView, ViewPlugin, drawSelection, keymap, placeholder } from "@codemirror/view";
import { Annotation, Compartment, EditorState, Prec, Transaction } from "@codemirror/state";
import { markdown } from "@codemirror/lang-markdown";
import { syntaxHighlighting } from "@codemirror/language";
import { Strikethrough, Table } from "@lezer/markdown";
import { history, historyKeymap } from "@codemirror/commands";
import { getActiveTheme } from "../themes/index.js";
import { buildCodeMirrorKeymap, isPhysicalKey, modifiersMatch, parseShortcut, PUNCTUATION_KEYS } from "../shortcuts.js";
import { buildEditorCommands, buildFixedKeymap } from "./commands.js";
import { ennousDefaultKeymap } from "./default-keymap.js";
import { multiCursorExtension } from "./multi-cursor.js";
import { phoneTextInputAttributes } from "./phone-text-input.js";
import { systemTextChecks } from "./system-text-checks.js";
import { createPlainCopy } from "./plain-copy.js";
import { wrapOnSelection } from "./wrap-on-selection.js";
import { formatCloseOnSpace, toggleStrikethrough } from "./formatting.js";
import { headingIndentPlugin } from "./heading-indent.js";
import { findHighlightField } from "./find-decorations.js";
import { instanceHighlightField } from "./select-instance-highlight.js";
import { createCommentAfterPlugin, createMultiLineCommentPlugin } from "./comment-plugins.js";
import { createImagePasteExtension } from "./image-paste.js";
import { caretFollowPlugin } from "./caret-follow.js";
import { caretRestPlugin } from "./caret-rest.js";
import { createGoogleDocsPasteExtension } from "./google-docs/paste-extension.js";
import { getMarkdownHighlight, headingSizeOf, resolveHeaderColorOverride } from "./markdown-highlight.js";
import { CardFenceExtension, CommentExtension, HighlightExtension } from "./markdown-extensions.js";
import { createFlagHighlightPlugin } from "./flag-highlight.js";
import { createLineIndicatorPlugin } from "./line-indicator.js";
import { buildFoldingExtension } from "./folding.js";
import { createFoldArrowPlugin } from "./fold-arrow.js";
import { createRatchetExtensions } from "./ratchet.js";
import { createFootnotePlugin } from "./plugins/footnotes.js";
import { createFocusModePlugin } from "./plugins/focus-mode.js";
import { createCampfirePlugin } from "./plugins/campfire.js";
import { createPrivacyExtensions } from "./plugins/private-mode.js";
import { createCalloutPlugin } from "./plugins/callouts.js";
import { createHorizontalRulePlugin } from "./plugins/horizontal-rule.js";
import { createLinkDecoratorPlugin } from "./plugins/link-decorator.js";
import { createTabMarkerPlugin } from "./plugins/tab-marker.js";
import { createCheckboxListPlugin } from "./plugins/checkbox-list.js";
import { createTableRendererPlugin } from "./plugins/table-renderer.js";
import { createImageDecoratorPlugin } from "./plugins/image-decorator.js";
import { createStickyHeadersPlugin } from "./plugins/sticky-headers.js";
import { getEncourageDecorations } from "./plugins/encourage-typing.js";

/** On a change the app made: a load, a merge, another device's edit. Kept
 *  out of undo, and not taken for typing. */
export const programmaticChange = Annotation.define();
export const programmaticAnnotations = () => [programmaticChange.of(true), Transaction.addToHistory.of(false)];
export const isProgrammaticUpdate = (update) =>
  update.transactions.length > 0 && update.transactions.every((tr) => tr.annotation(programmaticChange));

/** Ennous asks whether a Doc lives in a synced folder of the user's. */
export const defaultLocalSyncContext = () => null;

/** The shortcuts as they are set now, ahead of CodeMirror's own. */
export function buildShortcutExtension(state) {
  return Prec.highest(keymap.of([...buildCodeMirrorKeymap(state, buildEditorCommands()), ...buildFixedKeymap(state)]));
}

/** Strikethrough sits on a punctuation key, and some layouts don't say
 *  which one was pressed in the way a keymap asks. */
function strikethroughFallback(state) {
  return EditorView.domEventHandlers({
    keydown(e, view) {
      const binding = parseShortcut(state.settings.shortcutStrikethrough);
      const char = binding?.key === "Dead" ? "`" : binding?.key;
      if (!binding || !PUNCTUATION_KEYS.has(char) || !isPhysicalKey(e, char) || !modifiersMatch(e, binding)) return false;
      toggleStrikethrough(view);
      e.preventDefault();
      return true;
    },
  });
}

const layout = EditorView.theme({
  "&": { height: "100%" },
  ".cm-scroller": { fontFamily: "var(--font-family)", fontSize: "var(--font-size)", lineHeight: "var(--line-height)" },
  ".cm-content": { caretColor: "var(--cursor)", fontFamily: "var(--font-family)", padding: "0" },
  ".cm-cursor": { borderLeftColor: "var(--cursor)", borderLeftWidth: "2px" },
  ".cm-gutters": { display: "none" },
});

/** Headings as the style (or the settings) draw them. */
export function headingHighlight(state) {
  const s = state.settings;
  const style = s.activeStyleId ? s.styles.find((x) => x.id === s.activeStyleId) : null;
  const plainColor = style?.suppressHeaderColor ?? s.normalizeHeaderColor;
  return syntaxHighlighting(getMarkdownHighlight(
    style?.suppressHeaderSize ?? s.normalizeHeaders,
    plainColor ? undefined : (resolveHeaderColorOverride(state, style) || getActiveTheme(s)?.headingColor),
    headingSizeOf(style, s),
    { underline: style?.underlineHeaders ?? s.underlineHeaders ?? false },
  ));
}

const encourage = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = getEncourageDecorations(view); }
  update(update) { this.decorations = getEncourageDecorations(update.view); }
}, { decorations: (v) => v.decorations });

/**
 * @param {object} state
 * @param {(update) => void} [onChange]  Someone typed.
 * @param {{ main?: boolean, extra?: import("@codemirror/state").Extension[] }} [options]
 */
export function createBaseExtensions(state, onChange, { main = false, extra = [] } = {}) {
  const themeComp = new Compartment();
  const highlightComp = new Compartment();
  const shortcutComp = new Compartment();
  const editableComp = new Compartment();
  const extensions = [
    layout,
    themeComp.of(getActiveTheme(state.settings)?.extension || []),
    highlightComp.of(headingHighlight(state)),
    markdown({ extensions: [Strikethrough, Table, CommentExtension, HighlightExtension, CardFenceExtension] }),
    history(),
    drawSelection(),
    caretRestPlugin,
    multiCursorExtension(),
    wrapOnSelection,
    formatCloseOnSpace,
    EditorView.updateListener.of((u) => { if (u.docChanged && !isProgrammaticUpdate(u)) onChange?.(u); }),
    strikethroughFallback(state),
    createPlainCopy(),
    createRatchetExtensions(state, { enforceSelection: main }),
    shortcutComp.of(buildShortcutExtension(state)),
    createPrivacyExtensions(state),
    createFocusModePlugin(state),
    createCampfirePlugin(),
    createCalloutPlugin(),
    createHorizontalRulePlugin(),
    createFootnotePlugin(state),
    createFlagHighlightPlugin(state),
    createLineIndicatorPlugin(state),
    createLinkDecoratorPlugin(state),
    createTabMarkerPlugin(),
    createCheckboxListPlugin(),
    createTableRendererPlugin(),
    createImageDecoratorPlugin(state, defaultLocalSyncContext),
    // Ahead of the rich-text paste, which would take an image's markup.
    Prec.high(createImagePasteExtension(state)),
    createGoogleDocsPasteExtension(),
    caretFollowPlugin,
    headingIndentPlugin,
    findHighlightField,
    instanceHighlightField,
    createStickyHeadersPlugin(state),
    createMultiLineCommentPlugin(),
    createCommentAfterPlugin(),
    buildFoldingExtension(),
    createFoldArrowPlugin(),
    encourage,
    extra,
    keymap.of([...ennousDefaultKeymap, ...historyKeymap]),
    placeholder("Start writing…"),
    EditorView.lineWrapping,
    phoneTextInputAttributes(),
    systemTextChecks(),
    editableComp.of([]),
  ];
  return { extensions, themeComp, highlightComp, shortcutComp, editableComp };
}

export const readOnly = [EditorState.readOnly.of(true), EditorView.editable.of(false)];
