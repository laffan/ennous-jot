import assert from "node:assert/strict";
import { test } from "node:test";
import { docTitle, shortTime } from "../../src/app/titles.js";
import { conflictWith, SHORTCUTS } from "../../src/app/shortcuts-list.js";
import { createDefaults } from "../../src/app/settings-defaults.js";
import { toggleBullets, toggleCheckbox } from "../../src/app/line-format.js";
import { EditorState } from "@codemirror/state";

test("a doc is called by its first line, without its marks", () => {
  assert.equal(docTitle("\n\n# On **margins**\n\nText").title, "On margins");
  assert.equal(docTitle("- [ ] milk\n- eggs").title, "milk");
  assert.equal(docTitle("").title, "");
  assert.match(docTitle("One\n\nTwo *three*").excerpt, /^Two three/);
});

test("times get shorter as they get older", () => {
  const now = Date.now();
  assert.equal(shortTime(now - 5000, now), "Now");
  assert.match(shortTime(now - 400 * 86400000, now), /\d{4}|\d\/\d/);
});

test("every shortcut in Settings has a default, and none meets another", () => {
  const settings = createDefaults();
  for (const [, list] of SHORTCUTS) {
    for (const [key, label] of list) {
      assert.equal(typeof settings[key], "string", key);
      assert.equal(conflictWith(settings, key), null, `${label} (${settings[key]})`);
    }
  }
});

const view = (doc, anchor, head = anchor) => {
  const v = { state: EditorState.create({ doc, selection: { anchor, head } }), focus() {} };
  v.dispatch = (...specs) => { v.state = v.state.update(...specs).state; };
  return v;
};
test("the keyboard bar's checkbox and list", () => {
  const v = view("milk\neggs", 0, 9);
  toggleCheckbox(v);
  assert.equal(v.state.doc.toString(), "- [ ] milk\n- [ ] eggs");
  const w = view("milk", 2);
  toggleBullets(w);
  assert.equal(w.state.doc.toString(), "- milk");
  toggleBullets(w);
  assert.equal(w.state.doc.toString(), "milk");
});
