/**
 * What a phone's keyboard lacks, on a strip above it: marks that take
 * three taps to reach, and the way to put the keyboard away.
 */
import { indentLess, indentMore, redo, undo } from "@codemirror/commands";
import { toggleBlockquote, toggleBold, toggleHighlight, toggleItalic } from "../editor/formatting.js";
import { insertImagesAtPos } from "../editor/file-drop.js";
import { iconButton } from "../ui/icons.js";
import { cycleHeading, toggleBullets, toggleCheckbox } from "./line-format.js";
import * as icons from "./icons.js";

export function createKeyboardBar(state) {
  const el = document.getElementById("keyboard-bar");
  const view = () => state.runtime.zenView || state.editor.view;
  const keys = [
    [icons.CHECKBOX, "Checkbox", toggleCheckbox], [icons.BULLETS, "List", toggleBullets], [icons.HEADING, "Heading", cycleHeading],
    [icons.BOLD, "Bold", toggleBold], [icons.ITALIC, "Italic", toggleItalic], [icons.HIGHLIGHT, "Highlight", toggleHighlight],
    [icons.QUOTE, "Quote", toggleBlockquote], [icons.OUTDENT, "Outdent", indentLess], [icons.INDENT, "Indent", indentMore],
    [icons.IMAGE, "Add an image", pickImage], [icons.UNDO, "Undo", undo], [icons.REDO, "Redo", redo],
  ];
  el.innerHTML = `<div class="jot-keys">${keys.map(([svg, label], i) => iconButton(svg, label, { attrs: `data-key="${i}"` })).join("")}</div>
    ${iconButton(icons.HIDE_KEYBOARD, "Hide the keyboard", { className: "jot-keys-hide" })}`;

  function pickImage() {
    const input = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", multiple: true, hidden: true });
    document.body.append(input);
    input.addEventListener("change", () => {
      const v = view();
      void insertImagesAtPos(state, v, [...input.files], v.state.selection.main.head);
      input.remove();
    });
    input.click();
    return true;
  }

  // The press mustn't take the caret out of the text, or the keyboard goes.
  for (const type of ["pointerdown", "mousedown"]) el.addEventListener(type, (e) => e.preventDefault());
  el.addEventListener("click", (e) => {
    if (e.target.closest(".jot-keys-hide")) { document.activeElement?.blur(); return; }
    const key = e.target.closest("[data-key]");
    if (!key) return;
    keys[key.dataset.key][2](view());
    view().focus();
  });
}
