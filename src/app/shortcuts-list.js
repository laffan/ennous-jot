/** The shortcuts that can be changed, as Settings groups them. */
export const SHORTCUTS = [
  ["Jot", [
    ["shortcutOpenEditor", "Show or hide Jot, from any app"],
    ["shortcutNewFile", "New doc"], ["shortcutNewNotebook", "New notebook"], ["shortcutSendToEnnous", "Send to Ennous"],
    ["shortcutPin", "Pin or unpin"], ["shortcutArchive", "Archive, or move to the Inbox"], ["shortcutTrash", "Move to the Trash"],
    ["shortcutToggleSidebar", "Show or hide the list"], ["shortcutFind", "Search everything"], ["shortcutOpenFullscreen", "Full screen"],
  ]],
  ["Writing", [
    ["shortcutToggleFocus", "Focus mode"], ["shortcutZenFocus", "Zen Focus"], ["shortcutTypewriter", "Typewriter scrolling"],
    ["shortcutTogglePrivate", "Private mode"], ["shortcutToggleWordCount", "Word count"],
    ["shortcutQuickFind", "Find in this doc"], ["shortcutFindNext", "Find next"], ["shortcutFindPrev", "Find previous"],
  ]],
  ["Editing", [
    ["shortcutSelectSentence", "Select sentence"], ["shortcutSelectParagraph", "Select paragraph"],
    ["shortcutSelectParagraphUp", "Select to paragraph above"], ["shortcutSelectParagraphDown", "Select to paragraph below"],
    ["shortcutReduceSentence", "Reduce sentence selection"], ["shortcutSelectNext", "Select next instance"], ["shortcutSelectPrevious", "Select previous instance"],
    ["shortcutJumpNextSentence", "Jump to next sentence"], ["shortcutJumpPrevSentence", "Jump to previous sentence"],
    ["shortcutJumpNextParagraph", "Jump to next paragraph"], ["shortcutJumpPrevParagraph", "Jump to previous paragraph"],
    ["shortcutNextSentence", "Shift selection to next sentence"], ["shortcutPrevSentence", "Shift selection to previous sentence"],
    ["shortcutMoveSentenceForward", "Move sentence forward"], ["shortcutMoveSentenceBack", "Move sentence back"],
    ["shortcutDeleteSentence", "Delete sentence"], ["shortcutDeleteToSentenceStart", "Delete to sentence start"], ["shortcutDeleteToSentenceEnd", "Delete to sentence end"],
    ["shortcutJoinLines", "Join with the line below"], ["shortcutJoinLinesUp", "Join with the line above"],
    ["shortcutInsertBreakAfter", "New line below"], ["shortcutInsertBreakBefore", "New line above"],
  ]],
  ["Formatting", [
    ["shortcutBold", "Bold"], ["shortcutItalic", "Italic"], ["shortcutHighlight", "Highlight"], ["shortcutComment", "Comment"],
    ["shortcutStrikethrough", "Strikethrough"], ["shortcutBlockquote", "Blockquote"], ["shortcutInsertFootnote", "Insert footnote"],
    ["shortcutTextSizeUp", "Larger text"], ["shortcutTextSizeDown", "Smaller text"],
  ]],
  ["Notebooks", [
    ["shortcutNbSelect", "Select tool"], ["shortcutNbText", "Text tool"], ["shortcutNbDragArea", "Drag Area tool"], ["shortcutNbBrainstorm", "Brainstorm"],
    ["shortcutNbDelete", "Delete selected"], ["shortcutNbUndo", "Undo"], ["shortcutNbRedo", "Redo"],
    ["shortcutNbGroup", "Group"], ["shortcutNbUngroup", "Ungroup"], ["shortcutNbResetZoom", "Zoom to 100%"],
  ]],
];

const plain = (s) => (s || "").replace(/CmdOrCtrl|Mod/g, "Cmd").toLowerCase();

/** What else is on this key, by name. A notebook's bare keys and a Doc's
 *  never meet. */
export function conflictWith(settings, key) {
  const mine = plain(settings[key]);
  if (!mine) return null;
  const inNotebook = (k) => k.startsWith("shortcutNb");
  for (const [, list] of SHORTCUTS) {
    for (const [other, label] of list) {
      if (other !== key && inNotebook(other) === inNotebook(key) && plain(settings[other]) === mine) return label;
    }
  }
  return null;
}
