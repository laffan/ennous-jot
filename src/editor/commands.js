/**
 * What each shortcut does. The keys of this map are the names of the
 * settings that hold the shortcuts, Ennous's names, and its order decides
 * which of two on one key wins.
 */
import { EditorSelection } from "@codemirror/state";
import {
  deleteToSentenceEnd, insertBreakAfter, insertBreakBefore, jumpToNextParagraph, jumpToNextSentence, jumpToPrevParagraph,
  jumpToPrevSentence, moveSentenceBack, moveSentenceForward, reduceSentenceSelection, selectParagraph,
  selectToParagraphAbove, selectToParagraphBelow, shiftSelectionToNextSentence, shiftSelectionToPreviousSentence,
} from "./sentence-navigator.js";
import { joinLines, joinLinesUp } from "./join-lines.js";
import { deleteSentence, deleteToSentenceStart } from "./sentence-delete.js";
import { selectSentenceOrSpan } from "./sentence-parenthetical.js";
import { toggleBlockquote, toggleBold, toggleComment, toggleHighlight, toggleItalic, toggleStrikethrough } from "./formatting.js";
import { insertFootnote } from "./plugins/footnotes.js";
import { changeTextSize } from "./text-size.js";
import { toggleWordCount } from "./plugins/word-count.js";
import { openQuickFind, quickFindGoNext, quickFindGoPrev } from "./quick-find.js";
import { findAllOccurrences, setInstanceHighlightsEffect } from "./select-instance-highlight.js";

/** The word under the caret, and then the next place it stands. `dir` is
 *  1 for the next, -1 for the one before. */
function selectInstance(view, dir) {
  const { doc, selection } = view.state;
  const sel = selection.main;
  if (sel.empty) {
    if (dir < 0) return false;
    const word = view.state.wordAt(sel.head);
    if (word) {
      view.dispatch({
        selection: EditorSelection.single(word.from, word.to),
        effects: setInstanceHighlightsEffect.of(findAllOccurrences(doc.toString(), view.state.sliceDoc(word.from, word.to))),
      });
    }
    return true;
  }
  const text = doc.toString();
  const what = view.state.sliceDoc(sel.from, sel.to);
  let at = dir > 0 ? text.indexOf(what, sel.to) : text.lastIndexOf(what, sel.from - 1);
  if (at < 0 || (dir < 0 && sel.from === 0)) at = dir > 0 ? text.indexOf(what) : text.lastIndexOf(what);
  if (at !== sel.from) {
    view.dispatch({
      selection: EditorSelection.single(at, at + what.length),
      effects: [
        setInstanceHighlightsEffect.of(findAllOccurrences(text, what)),
      ],
      scrollIntoView: true,
    });
  }
  return true;
}

const onView = (fn) => (_state, view) => (view ? fn(view) : false);
const say = (event) => (state) => { state.emit(event); return true; };

export function buildEditorCommands() {
  return {
    shortcutQuickFind: onView((view) => { openQuickFind(view); return true; }),
    shortcutFind: say("find-everywhere"),
    shortcutFindNext: () => quickFindGoNext(),
    shortcutFindPrev: () => quickFindGoPrev(),

    shortcutNewFile: say("new-doc"),
    shortcutNewNotebook: say("new-notebook"),
    shortcutToggleSidebar: say("toggle-sidebar"),
    shortcutSendToEnnous: say("send-to-ennous"),
    shortcutPin: say("pin"),
    shortcutArchive: say("archive"),
    shortcutTrash: say("trash"),
    shortcutOpenFullscreen: (state) => { state.toggleFullscreen(); return true; },

    shortcutTogglePrivate: (state) => { state.togglePrivate(); return true; },
    shortcutTypewriter: (state) => { state.toggleTypewriter(); return true; },
    shortcutToggleFocus: (state) => { state.toggleFocus(); return true; },
    shortcutZenFocus: (state) => { state.toggleZenFocus(); return true; },
    shortcutToggleWordCount: (state) => toggleWordCount(state),

    shortcutSelectSentence: onView(selectSentenceOrSpan),
    shortcutSelectParagraph: onView(selectParagraph),
    shortcutSelectParagraphUp: onView(selectToParagraphAbove),
    shortcutSelectParagraphDown: onView(selectToParagraphBelow),
    shortcutReduceSentence: onView(reduceSentenceSelection),
    shortcutSelectNext: onView((view) => selectInstance(view, 1)),
    shortcutSelectPrevious: onView((view) => selectInstance(view, -1)),
    shortcutJumpNextSentence: onView(jumpToNextSentence),
    shortcutJumpPrevSentence: onView(jumpToPrevSentence),
    shortcutJumpNextParagraph: onView(jumpToNextParagraph),
    shortcutJumpPrevParagraph: onView(jumpToPrevParagraph),
    shortcutNextSentence: onView(shiftSelectionToNextSentence),
    shortcutPrevSentence: onView(shiftSelectionToPreviousSentence),
    shortcutMoveSentenceForward: onView(moveSentenceForward),
    shortcutMoveSentenceBack: onView(moveSentenceBack),
    shortcutDeleteToSentenceEnd: onView(deleteToSentenceEnd),
    shortcutDeleteToSentenceStart: onView(deleteToSentenceStart),
    shortcutDeleteSentence: onView(deleteSentence),
    shortcutJoinLines: onView(joinLines),
    shortcutJoinLinesUp: onView(joinLinesUp),
    // Only where someone is typing: ⌘Enter means something in a dialog too.
    shortcutInsertBreakAfter: onView((view) => view.hasFocus && insertBreakAfter(view)),
    shortcutInsertBreakBefore: onView((view) => view.hasFocus && insertBreakBefore(view)),

    shortcutBold: onView(toggleBold),
    shortcutItalic: onView(toggleItalic),
    shortcutHighlight: onView(toggleHighlight),
    shortcutComment: onView(toggleComment),
    shortcutStrikethrough: onView(toggleStrikethrough),
    shortcutBlockquote: onView(toggleBlockquote),
    shortcutInsertFootnote: onView(insertFootnote),
    shortcutTextSizeUp: (state) => changeTextSize(state, 1),
    shortcutTextSizeDown: (state) => changeTextSize(state, -1),
  };
}

/** The two that can't be changed, as in Ennous. */
export function buildFixedKeymap(state) {
  return [
    { key: "Mod-,", run: () => { state.emit("open-settings"); return true; } },
    { key: "Mod-p", run: () => { state.emit("toggle-palette"); return true; } },
  ];
}
