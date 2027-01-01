/**
 * Styles, in Settings: pick one, bring one in from Ennous, and change its
 * text, headings and caret. The page behind is the preview, of a style a
 * mouse is over as well. Colours, backgrounds and effects are Ennous's to
 * edit; a style that has them is drawn with them here.
 */
import { button, installSliderFill } from "../ui/controls.js";
import { ICON_MORE, iconButton } from "../ui/icons.js";
import { openMenu } from "../ui/menu.js";
import { showConfirmModal, showPromptModal } from "../ui/dialog.js";
import { installColorPickers } from "../ui/color-picker.js";
import { escHtml } from "../sidebar/styles-panel-shared.js";
import { paintStyleCards, styleCardHtml } from "../sidebar/style-rail-cards.js";
import { exportStyle } from "../sidebar/style-transfer.js";
import { draftOf, mountStyleForm } from "../sidebar/style-modal.js";

const DEFAULT = "__default__";

export function mountStyles(page, state, palette) {
  const activeId = () => state.chosenStyleId() || DEFAULT;
  let form = null;
  page.innerHTML = `<div class="jot-style-cards"></div>
    <div class="jot-style-tools"><h3 class="ui-label"></h3>${button("Import…", { kind: "quiet", attrs: { "data-import": true } })}${iconButton(ICON_MORE, "Style actions", { attrs: "data-actions" })}</div>
    <div class="style-form jot-style-form"></div>`;
  const cards = page.querySelector(".jot-style-cards");
  const styleOf = (id) => draftOf(state, id === DEFAULT ? null : state.settings.styles.find((s) => s.id === id));

  function drawCards() {
    const at = cards.scrollLeft;
    cards.innerHTML = [{ id: DEFAULT, name: "Default" }, ...state.settings.styles]
      .map((s) => styleCardHtml(state, s.id, s.name, s.id === activeId(), styleOf(s.id))).join("");
    paintStyleCards(cards, state, styleOf);
    cards.scrollLeft = at;
    page.querySelector(".jot-style-tools .ui-label").innerHTML = escHtml(styleOf(activeId()).name);
  }
  function drawForm() {
    form?.close();
    form = mountStyleForm(page.querySelector(".jot-style-form"), state, styleOf(activeId()), drawCards);
  }
  function draw() { drawCards(); drawForm(); }

  const choose = (id) => { form?.close(); form = null; palette.useStyle(id === DEFAULT ? null : id); draw(); };
  cards.addEventListener("click", (e) => { const id = e.target.closest(".style-card")?.dataset.id; if (id && id !== activeId()) choose(id); });
  cards.addEventListener("pointerover", (e) => {
    const id = e.pointerType === "mouse" && e.target.closest(".style-card")?.dataset.id;
    if (id) state.previewStyle(id === DEFAULT ? null : id);
  });
  cards.addEventListener("pointerleave", () => state.previewStyle());
  cards.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.target.click(); } });
  page.querySelector("[data-import]").addEventListener("click", async () => { form?.flush(); await palette.importStyle(); if (page.isConnected) draw(); });

  const actions = page.querySelector("[data-actions]");
  actions.addEventListener("click", () => {
    form?.flush();
    const id = activeId();
    const style = styleOf(id);
    const { styles } = state.settings;
    const isPreset = id.startsWith("preset_");
    openMenu(actions, [
      { label: "Duplicate", onPick: async () => {
        const { _migrated, order, ...rest } = style;
        const copy = { ...rest, id: `style_${Date.now()}`, name: `${style.name} copy` };
        await state.updateSettings({ styles: [...styles, copy] });
        choose(copy.id);
      } },
      { label: "Export…", onPick: () => void exportStyle(style) },
      ...(id === DEFAULT ? [] : [
        { label: "Rename…", onPick: () => showPromptModal({ title: "Rename style", initialValue: style.name, confirmLabel: "Rename", over: true, onConfirm: async (name) => {
          await state.updateSettings({ styles: styles.map((s) => (s.id === id ? { ...s, name } : s)) });
          draw();
        } }) },
        { label: isPreset ? "Remove" : "Delete", danger: true, onPick: () => showConfirmModal({
          title: "Delete style", message: `“${style.name}” will be gone from all your devices.`, confirmLabel: "Delete", over: true,
          onConfirm: async () => { form?.drop(); form = null; await state.updateSettings({ styles: styles.filter((s) => s.id !== id) }); choose(DEFAULT); },
        }) },
      ]),
    ], { label: "Style actions" });
  });

  const stopPickers = installColorPickers(page);
  installSliderFill(page);
  draw();
  cards.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "center" });
  return () => { state.previewStyle(); form?.close(); stopPickers?.(); };
}
