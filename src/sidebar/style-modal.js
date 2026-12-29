/**
 * A style's text, headings and caret: Ennous's style editor
 * (its sidebar/style-modal.js) less the colours, the background and the
 * effects. The form and its sections are the same ones.
 */
import { migrateStyle } from "./styles-panel-shared.js";
import { bindCursorSection, renderCursorSection } from "./style-modal-cursor.js";
import { bindLineIndicatorRows, renderLineIndicatorRows } from "./style-modal-line-indicator.js";
import { field, menuField, onSlider, onSwitch, sliderField, switchField } from "./style-form.js";
import { fontFallback } from "./style-modal-preview.js";
import { openMenu } from "../ui/menu.js";
import { HEADING_SIZE_MAX, HEADING_SIZE_MIN, legacyHeaderScale, resolveHeadingSize } from "../editor/markdown-highlight.js";

const BUILT_IN = ["Source Sans Pro", "Source Serif Pro", "Libre Franklin", "Libre Baskerville", "Karla", "Lora", "EB Garamond", "Inter", "Fira Code", "iA Writer Duo", "iA Writer Mono", "iA Writer Quattro"];
const SYSTEM = ["Avenir Next", "Baskerville", "Courier New", "Futura", "Georgia", "Gill Sans", "Helvetica Neue", "Menlo", "Optima", "Palatino", "SF Mono", "SF Pro", "Times New Roman"];

/** What the Default style keeps, and the setting it is kept in. */
const DEFAULT_FIELDS = {
  fontFamily: "fontFamily", fontSize: "fontSize", lineHeight: "lineHeight", lightColors: "defaultLightColors", darkColors: "defaultDarkColors",
  suppressHeaderSize: "normalizeHeaders", suppressHeaderColor: "normalizeHeaderColor", underlineHeaders: "underlineHeaders",
  headerScale: "headerScale", headingSize: "headingSize", blockCursor: "blockCursor", cursorMode: "cursorMode", cursorGlow: "cursorGlow",
  cursorGlowLight: "cursorGlowLight", cursorGlowDark: "cursorGlowDark", cursorGlowIntensity: "cursorGlowIntensity", cursorBlink: "cursorBlink",
  cursorIdleAnimation: "cursorIdleAnimation", lineIndicator: "lineIndicator", lineIndicatorUnderlineThickness: "lineIndicatorUnderlineThickness",
  lineIndicatorHighlightThickness: "lineIndicatorHighlightThickness", lineIndicatorFullWidth: "lineIndicatorFullWidth",
};
const copy = (v) => JSON.parse(JSON.stringify(v));

/** `style` to work on; null is the Default, which lives in the settings. */
export function draftOf(state, style) {
  if (style) return copy(migrateStyle(style));
  const s = state.settings;
  const draft = { id: "__default__", name: "Default", lightThemeId: s.lightTheme, darkThemeId: s.darkTheme, backgroundLayers: s.backgroundLayers, postLayers: s.postLayers };
  for (const [key, setting] of Object.entries(DEFAULT_FIELDS)) draft[key] = s[setting] ?? null;
  return copy(migrateStyle({ ...draft, lightColors: draft.lightColors || {}, darkColors: draft.darkColors || {} }));
}

export function mountStyleForm(root, state, draft, onSaved) {
  const isDefault = draft.id === "__default__";
  let timer = null;
  let dropped = false;

  function commit() {
    clearTimeout(timer);
    timer = null;
    if (dropped) return;
    if (isDefault) {
      void state.updateSettings(Object.fromEntries(Object.entries(DEFAULT_FIELDS).map(([key, setting]) => [setting, draft[key] ?? state.settings[setting] ?? null])));
    } else {
      const { _migrated, ...style } = draft;
      void state.updateSettings({ styles: state.settings.styles.map((s) => (s.id === draft.id ? style : s)) });
    }
    state.emit("style-changed");
    onSaved?.();
  }
  const save = () => { clearTimeout(timer); timer = setTimeout(commit, 80); };

  const usual = state.settings.fontFamily;
  const px = (v) => `${v}px`;
  const lines = (v) => v.toFixed(2);
  const times = (v) => `${v.toFixed(2)}×`;

  function render() {
    const font = draft.fontFamily;
    const lineHeight = +(draft.lineHeight || state.settings.lineHeight);
    const size = draft.fontSize || state.settings.fontSize;
    const heading = resolveHeadingSize(draft) ?? 1;
    root.innerHTML = `
      <section class="style-section"><h3 class="ui-label">Text</h3>
        ${field("Font", menuField("style-font", font || `Default (${usual})`, { style: `font-family: ${fontFallback(font || usual)}` }), { id: "style-font" })}
        ${sliderField("style-font-size", "Size", { min: 12, max: 36, step: 1, value: size, text: px(size) })}
        ${sliderField("style-line-height", "Line height", { min: 1, max: 2.5, step: 0.05, value: lineHeight, text: lines(lineHeight) })}
        ${renderLineIndicatorRows(draft)}
      </section>
      <section class="style-section"><h3 class="ui-label">Headings</h3>
        ${switchField("style-heading-color", "Use the heading colour", !draft.suppressHeaderColor)}
        ${switchField("style-underline-headers", "Underline", draft.underlineHeaders)}
        ${switchField("style-heading-sizes", "Larger by level", !draft.suppressHeaderSize)}
        ${draft.suppressHeaderSize ? "" : sliderField("style-header-scale", "Scale", { min: HEADING_SIZE_MIN, max: HEADING_SIZE_MAX, step: 0.05, value: heading, text: times(heading) })}
      </section>
      ${renderCursorSection(draft, state.settings)}`;

    const fontButton = root.querySelector("#style-font");
    fontButton.addEventListener("click", () => openMenu(fontButton,
      [...(isDefault ? [] : [["", usual]]), ...BUILT_IN.map((f) => [f, f, "Built in"]), ...SYSTEM.map((f) => [f, f, "System"])].map(([value, face, group]) => ({
        value, group, label: value || `Default (${face})`, style: `font-family: ${fontFallback(face)}`, current: (draft.fontFamily || "") === value,
        onPick: () => { draft.fontFamily = value || null; render(); save(); },
      })), { align: "start", label: "Font" }));
    onSlider(root, "#style-font-size", px, (v) => { draft.fontSize = v; save(); });
    onSlider(root, "#style-line-height", lines, (v) => { draft.lineHeight = v; save(); });
    onSwitch(root, "#style-heading-color", (on) => { draft.suppressHeaderColor = !on; save(); });
    onSwitch(root, "#style-underline-headers", (on) => { draft.underlineHeaders = on; save(); });
    onSwitch(root, "#style-heading-sizes", (on) => { draft.suppressHeaderSize = !on; render(); save(); });
    onSlider(root, "#style-header-scale", times, (v) => { draft.headingSize = v; draft.headerScale = legacyHeaderScale(v); save(); });
    const shared = { draft, render, scheduleSave: save, showAppearance() {}, updatePreview() {}, onLive: save };
    bindLineIndicatorRows(root, draft, shared);
    bindCursorSection(root, draft, shared);
  }
  render();

  const flush = () => { if (timer) commit(); };
  return { flush, close: flush, drop() { dropped = true; clearTimeout(timer); timer = null; } };
}
