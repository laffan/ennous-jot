/**
 * Every setting, under the name Ennous has for it: the modules Jot shares
 * with it read them by name, and a style or a shortcut means the same in
 * both. Jot's own settings are the few at the top.
 *
 * Settings sync, except the ones in DEVICE: a size that is right on a Mac
 * is wrong on a phone, and a mode belongs to where you are sitting.
 */
export const DEVICE = new Set([
  "fontSize", "columnWidth", "zenFocusFontSize", "zenColumnWidth", "sidebarOpen", "sidebarWidth",
  "typewriterMode", "wordCountVisible", "shortcutOpenEditor", "lastItemId", "notebookGridScale", "toolbarPosition",
]);

export function createDefaults({ phone = false } = {}) {
  return {
    // Jot's own
    onOpen: "new",               // "new" | "last" | "inbox"
    newAfterMinutes: 1,          // away this long before it applies again; -1 only at launch
    afterSend: "archive",        // "archive" | "trash" | "keep"
    lastDesk: null,              // the desk sent to last, first in the list
    sidebarOpen: !phone,
    sidebarWidth: 280,
    lastItemId: null,
    toolbarPosition: null,

    appearance: "auto",
    lightTheme: "smoothy",
    darkTheme: "dracula",
    fontSize: phone ? 18 : 20,
    lineHeight: 1.5,
    fontFamily: "iA Writer Quattro",
    normalizeHeaders: false,
    normalizeHeaderColor: false,
    underlineHeaders: false,
    headerScale: 1.0,
    headingSize: null,
    defaultLightColors: {},
    defaultDarkColors: {},
    stickyHeaders: false,

    blockCursor: !phone,
    cursorMode: null,
    cursorGlow: false,
    cursorGlowLight: null,
    cursorGlowDark: null,
    cursorGlowIntensity: null,
    cursorBlink: null,
    cursorIdleAnimation: null,
    campfire: null,              // campfire/campfire-store.js fills it in
    tripleTaps: null,            // ui/triple-tap-gestures.js does; ⌘ ×3 is the campfire
    lineIndicator: "none",
    lineIndicatorUnderlineThickness: null,
    lineIndicatorHighlightThickness: null,
    lineIndicatorFullWidth: null,

    typewriterMode: false,
    typewriterLineOpacity: 0.08,
    typewriterLineThickness: 2,
    typewriterLineStyle: "solid",
    commentOpacity: 0.5,
    focusModeOpacity: 0.5,
    columnWidth: 720,
    zenColumnWidth: null,
    zenFocusFontSize: phone ? 24 : 30,
    zenFocusWindow: 1,
    zenFocusBlur: 1,
    ratchetEncourageTyping: false,
    privacyMode: "blackout",
    dummyText: "",
    wordCountVisible: false,
    systemTextChecks: true,
    showTooltips: false,

    footnoteFontSize: 100,
    footnoteFontFamily: "sans-serif",
    footnoteUseColors: true,
    footnoteBothMargins: true,
    footnoteMarginSide: "closest",

    flagColors: { TODO: "#ffd700", MISSING: "#ff4444", COMMENT: "#888888", REWRITE: "#ff66aa", RESEARCH: "#66aaff" },
    customFlags: [{ name: "REWRITE", color: "#ff66aa" }, { name: "RESEARCH", color: "#66aaff" }],

    styles: [],
    activeStyleId: null,
    globalStyleId: null,
    postLayers: null,
    postProcessingEnabled: true,
    backgroundLayers: null,
    backgroundLayersEnabled: true,

    notebookAppearanceMode: "light",
    notebookThemeId: "default",
    notebookBackgroundPattern: "dot-grid",
    notebookGridSpacing: 25,
    notebookGridOpacity: 0.2,
    notebookFontFamily: "Inter",
    notebookFontSize: 16,
    notebookBrush: null,
    notebookHighlighter: null,

    // Works in every app, so on keys few of them use.
    shortcutOpenEditor: "Ctrl+Shift+J",
    shortcutNewFile: "Cmd+N",
    shortcutNewNotebook: "Ctrl+N",
    shortcutToggleSidebar: "CmdOrCtrl+\\",
    shortcutSendToEnnous: "Mod+Shift+E",
    shortcutPin: "",
    shortcutArchive: "Mod+E",
    shortcutTrash: "",
    shortcutOpenFullscreen: "CmdOrCtrl+Alt+F",

    shortcutToggleFocus: "Mod+S",
    shortcutZenFocus: "Mod+Shift+S",
    shortcutTypewriter: "Mod+Shift+T",
    shortcutTogglePrivate: "CmdOrCtrl+Shift+P",
    shortcutToggleWordCount: "Mod+Shift+W",
    shortcutQuickFind: "Mod+F",
    shortcutFind: "Mod+Shift+F",
    shortcutFindNext: "Mod+G",
    shortcutFindPrev: "Mod+Shift+G",

    shortcutSelectSentence: "Mod+L",
    shortcutReduceSentence: "Mod+Shift+L",
    shortcutSelectNext: "Mod+D",
    shortcutSelectPrevious: "Mod+Shift+D",
    shortcutJumpNextSentence: "Mod+ArrowRight",
    shortcutJumpPrevSentence: "Mod+ArrowLeft",
    shortcutNextSentence: "Mod+Shift+ArrowRight",
    shortcutPrevSentence: "Mod+Shift+ArrowLeft",
    shortcutMoveSentenceForward: "Alt+Mod+ArrowRight",
    shortcutMoveSentenceBack: "Alt+Mod+ArrowLeft",
    shortcutDeleteToSentenceEnd: "Alt+Shift+Backspace",
    shortcutDeleteToSentenceStart: "Mod+Shift+Backspace",
    shortcutDeleteSentence: "Mod+Backspace",
    shortcutSelectParagraph: "Alt+Shift+L",
    shortcutSelectParagraphUp: "Mod+Shift+ArrowUp",
    shortcutSelectParagraphDown: "Mod+Shift+ArrowDown",
    shortcutJumpNextParagraph: "Mod+ArrowDown",
    shortcutJumpPrevParagraph: "Mod+ArrowUp",
    shortcutJoinLines: "Mod+J",
    shortcutJoinLinesUp: "Mod+Shift+J",
    shortcutInsertBreakAfter: "Mod+Enter",
    shortcutInsertBreakBefore: "Mod+Shift+Enter",

    shortcutBold: "Mod+B",
    shortcutItalic: "Mod+I",
    shortcutHighlight: "Mod+=",
    shortcutComment: "Mod+/",
    shortcutStrikethrough: "Mod+-",
    shortcutBlockquote: "Mod+.",
    shortcutInsertFootnote: "Mod+Shift+M",
    shortcutTextSizeUp: "Mod+Shift+=",
    shortcutTextSizeDown: "Mod+Shift+-",

    shortcutNbSelect: "1",
    shortcutNbText: "T",
    shortcutNbDragArea: "A",
    shortcutNbBrainstorm: "B",
    shortcutNbDelete: "Backspace",
    shortcutNbUndo: "Mod+Z",
    shortcutNbRedo: "Mod+Shift+Z",
    shortcutNbGroup: "Mod+G",
    shortcutNbUngroup: "Mod+Shift+G",
    shortcutNbResetZoom: "Mod+0",
  };
}
