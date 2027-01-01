/**
 * The command palette: everything Jot does, and every item, in one field.
 * A question that follows from a command (which desk, which style, how
 * long) is asked in the same place, one step in. On a phone it is a sheet
 * from the foot of the page, and the keyboard waits until it is asked for.
 */
import { shortcutText } from "../ui/shortcut-text.js";
import { ICON_CHEVRON_LEFT, iconButton } from "../ui/icons.js";
import { showImportToast as toast } from "../editor/import-toast.js";
import { readStyleFile, withImported } from "./styles.js";
import { toggleCampfire } from "../campfire/campfire.js";
import { isCampfireOn } from "../campfire/campfire-store.js";
import { tapFor, tapKeys } from "./taps.js";

export function createPalette(state, session, actions, shell) {
  let up = null;

  /** The field is emptied and let go of before it is taken away. WebKit
   *  says nothing when a field with the caret in it leaves the page, and an
   *  iPad's keyboard went on with the old words in the next one. */
  function letGo(back) {
    const field = back.querySelector("input");
    if (!field) return;
    field.value = "";
    field.blur();
  }
  function close() {
    if (!up) return;
    const { back, before, finger } = up;
    up = null;
    state.previewStyle();
    letGo(back);
    back.remove();
    if (before?.isConnected && !finger) before.focus({ preventScroll: true });
  }

  /**
   * @param {{ placeholder: string, rows: Row[] | Promise<Row[]>, find?: (query: string) => Row[], from?: () => void, light?: boolean }} step
   *   `light` dims the page less, where the page is what to look at.
   *   A row is `{ label, group, key, hint, current, more, style, run }`;
   *   `more` keeps the palette open, for a row that asks something else, and
   *   the page is drawn in `style` while the row is lit.
   */
  function show(step) {
    if (!up) {
      const back = document.createElement("div");
      back.className = "jot-palette-back";
      back.innerHTML = `<div class="jot-palette ui ui-float" role="dialog" aria-label="Commands" tabindex="-1">
        <div class="jot-palette-head"></div><div class="ui-list jot-palette-list" role="listbox"></div></div>`;
      document.body.append(back);
      up = { back, before: document.activeElement, finger: shell.byFinger };
      // Both ends of the press, so the tap that opened it doesn't close it.
      let pressed = false;
      back.addEventListener("pointerdown", (e) => { pressed = e.target === back; });
      back.addEventListener("click", (e) => { if (pressed && e.target === back) close(); });
      if (up.finger) document.activeElement?.blur?.();
    } else letGo(up.back);
    up.back.classList.toggle("is-light", !!step.light);
    let { finger } = up;
    const head = up.back.querySelector(".jot-palette-head");
    const list = up.back.querySelector(".jot-palette-list");
    head.innerHTML = `${step.from ? iconButton(ICON_CHEVRON_LEFT, "Back") : ""}<input class="ui-field" type="search" placeholder="${step.placeholder}" aria-label="${step.placeholder}" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="go" />`;
    const field = head.querySelector("input");
    head.querySelector("button")?.addEventListener("click", () => step.from());
    let rows = [];
    let all = [];
    let at = 0;

    const words = (s) => s.toLowerCase().split(/[\s,.…]+/).filter(Boolean);
    function matches(row, query) {
      const text = `${row.label} ${row.also || ""}`.toLowerCase();
      return words(query).every((w) => text.includes(w));
    }
    /** By the name: one that begins with what was typed, one with a word
     *  that does, one that has it; and then what only the hidden words match. */
    function rank(row, query) {
      const label = row.label.toLowerCase();
      if (label.startsWith(query)) return 0;
      if (words(label).some((w) => w.startsWith(words(query)[0]))) return 1;
      return words(query).every((w) => label.includes(w)) ? 2 : 3;
    }

    function draw() {
      const query = field.value.trim().toLowerCase();
      rows = query
        ? [...all.filter((r) => matches(r, query)), ...(step.find?.(query) || [])].sort((a, b) => rank(a, query) - rank(b, query))
        : all;
      at = Math.max(0, query ? 0 : rows.findIndex((r) => r.current));
      list.innerHTML = rows.map((r, i) => `${!query && r.group && r.group !== rows[i - 1]?.group ? `<p class="ui-help">${r.group}</p>` : ""}
        <button type="button" role="option" data-i="${i}"${r.disabled ? " disabled" : ""}><span class="ui-list-name"></span>${r.current ? '<span class="ui-help">In use</span>' : ""}${r.hint ? '<span class="ui-help jot-row-hint"></span>' : ""}${r.key && !shell.isPhone ? `<kbd>${shortcutText(r.key)}</kbd>` : ""}</button>`).join("")
        || `<p class="ui-help">${query ? "Nothing found." : "…"}</p>`;
      list.querySelectorAll("button").forEach((b, i) => {
        b.querySelector(".ui-list-name").textContent = rows[i].label;
        const hint = b.querySelector(".jot-row-hint");
        if (hint) hint.textContent = rows[i].hint;
      });
      light(false);
    }
    function light(scroll = true) {
      list.querySelectorAll("button").forEach((b, i) => {
        // Nothing is lit for a finger: there is no key to press for it.
        b.setAttribute("aria-current", String(i === at && !finger));
        if (i === at && scroll) b.scrollIntoView({ block: "nearest" });
      });
      state.previewStyle(finger ? undefined : rows[at]?.style);
    }
    function run(i) {
      const row = rows[i];
      if (!row || row.disabled) return;
      if (!row.more) close();
      row.run();
    }

    field.addEventListener("input", draw);
    list.onclick = (e) => { const b = e.target.closest("button"); if (b) run(+b.dataset.i); };
    list.onpointermove = (e) => {
      const b = e.pointerType === "mouse" && e.target.closest("button");
      // A trackpad on an iPad, which opened this with what passes for a finger.
      if (b && (finger || +b.dataset.i !== at)) { finger = false; at = +b.dataset.i; light(false); }
    };
    up.back.onkeydown = (e) => {
      const step1 = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (step1) { at = Math.max(0, Math.min(rows.length - 1, at + step1)); light(); }
      else if (e.key === "Enter") run(at);
      else if (e.key === "Escape" || (e.key.toLowerCase() === "p" && (e.metaKey || e.ctrlKey))) { if (step.from && e.key === "Escape") step.from(); else close(); }
      else if (e.key === "Backspace" && !field.value && step.from) step.from();
      else {
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) field.focus();
        e.stopPropagation();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    const fill = (got) => { if (up && field.isConnected) { all = got; draw(); } };
    if (typeof step.rows?.then === "function") { draw(); step.rows.then(fill, (e) => { close(); toast(String(e?.message || e), "error"); }); }
    else fill(step.rows);
    // Opened with a finger, the palette itself has the keys, and the field
    // only once there is something to type: it would raise the keyboard.
    (finger ? up.back.firstElementChild : field).focus();
  }

  // ---- What there is to do ----
  function commands() {
    const s = state.settings;
    const doc = state.surface === "doc";
    const item = session.openId ? session.itemOf(session.openId) : null;
    const some = !session.isBlank;
    const say = (event) => () => state.emit(event);
    const mode = (label, on, run, key, also) => ({ label: on ? `Turn off ${label}` : label, group: "Writing", run, key, also });
    return [
      some && { label: "Send to Ennous…", group: "This item", more: true, key: s.shortcutSendToEnnous, also: "desk move export", run: () => void sendFrom(commandsStep) },
      some && { label: item?.place === "pinned" ? "Unpin" : "Pin", group: "This item", key: s.shortcutPin, run: say("pin") },
      some && { label: item?.place === "archive" ? "Move to the Inbox" : "Archive", group: "This item", key: s.shortcutArchive, also: "done file away", run: say("archive") },
      some && item?.place !== "trash" && { label: "Move to the Trash", group: "This item", key: s.shortcutTrash, also: "delete remove", run: say("trash") },
      item?.place === "trash" && { label: "Put back in the Inbox", group: "This item", also: "restore", run: () => actions.move(item, "inbox") },
      some && { label: "Duplicate", group: "This item", also: "copy", run: async () => { const it = await actions.current(); if (it) await actions.duplicate(it); } },
      item?.kind === "notebook" && { label: "Rename…", group: "This item", run: () => actions.rename(item) },
      some && doc && { label: "Copy text", group: "This item", also: "clipboard markdown", run: actions.copy },
      some && (doc ? !!navigator.share : true) && { label: doc || shell.isTouch ? "Share…" : "Export…", group: "This item", also: "share export picture image png jpg pdf notebook save selection", run: actions.share },

      { label: "New doc", group: "New", key: s.shortcutNewFile, run: say("new-doc") },
      { label: "New doc from clipboard", group: "New", also: "paste", run: say("new-from-clipboard") },
      { label: "New notebook", group: "New", key: s.shortcutNewNotebook, also: "draw sketch canvas", run: say("new-notebook") },

      doc && mode("Focus mode", state.focusMode, () => state.toggleFocus(), s.shortcutToggleFocus, "sentence dim"),
      doc && mode("Zen Focus", state.zenFocus, () => state.toggleZenFocus(), s.shortcutZenFocus, "fullscreen"),
      doc && mode("Typewriter scrolling", state.typewriterMode, () => state.toggleTypewriter(), s.shortcutTypewriter),
      doc && (state.ratchetMode
        ? { label: "End Ratchet", group: "Writing", run: () => state.stopRatchet() }
        : { label: "Ratchet…", group: "Writing", more: true, also: "forward only no delete timer", run: () => show(ratchetStep()) }),
      doc && mode("Private mode", state.privateMode, () => state.togglePrivate(), s.shortcutTogglePrivate, "hide blackout"),
      mode("Campfire Cursor", isCampfireOn(state), () => toggleCampfire(state), tapKeys(tapFor(s, "campfire")), "light glow dark triple tap"),
      doc && { label: s.wordCountVisible ? "Hide the word count" : "Show the word count", group: "Writing", key: s.shortcutToggleWordCount, run: () => state.updateSettings({ wordCountVisible: !s.wordCountVisible }) },
      !shell.isTouch && { label: state.isFullscreen ? "Leave full screen" : "Full screen", group: "Writing", key: s.shortcutOpenFullscreen, run: () => state.toggleFullscreen() },

      doc && { label: "Find in this doc", group: "Find", key: s.shortcutQuickFind, run: say("find-here") },
      { label: "Search everything", group: "Find", key: s.shortcutFind, run: say("find-everywhere") },

      { label: "Style…", group: "Look", more: true, also: "theme font appearance", run: () => show(stylesStep()) },
      { label: "Settings…", group: "Look", key: "Mod+,", also: "preferences shortcuts", run: say("open-settings") },
    ].filter(Boolean);
  }

  /** The items that match, after the commands that do. */
  const findItems = (query) => {
    const want = query.split(/\s+/);
    return state.items
      .filter((i) => i.place !== "trash" && want.every((w) => `${i.title} ${i.excerpt}`.toLowerCase().includes(w)))
      .slice(0, 12)
      .map((i) => ({ label: i.title, hint: [i.kind === "notebook" && "Notebook", { pinned: "Pinned", archive: "Archive" }[i.place]].filter(Boolean).join(", "), run: () => session.openItem(i.id, { focus: !shell.byFinger }) }));
  };
  const commandsStep = () => show({ placeholder: "Commands and items", rows: commands(), find: findItems });

  const ratchetStep = () => ({
    placeholder: "Ratchet for how long?",
    from: commandsStep,
    rows: [["Until I end it", null], ["5 minutes", 5], ["10 minutes", 10], ["15 minutes", 15], ["20 minutes", 20], ["30 minutes", 30], ["45 minutes", 45], ["60 minutes", 60]]
      .map(([label, minutes]) => ({ label, run: () => state.startRatchet(minutes) })),
  });

  function useStyle(id) {
    void state.updateSettings({ globalStyleId: id, activeStyleId: id });
    state.emit("style-changed");
  }
  const stylesStep = () => ({
    placeholder: "Style",
    from: commandsStep,
    light: true,
    rows: [
      ...[{ id: null, name: "Default" }, ...state.settings.styles]
        .map((s) => ({ label: s.name, style: s.id, current: s.id === state.chosenStyleId(), run: () => useStyle(s.id) })),
      { label: "Edit this style…", group: "Styles", run: () => state.emit("open-settings", "styles") },
      { label: "Import a style…", group: "Styles", run: () => void importStyle() },
    ],
  });

  async function importStyle() {
    try {
      const { pickStyleFile } = await import("../sidebar/style-transfer.js");
      const text = await pickStyleFile();
      if (text == null) return;
      const { styles, added } = withImported(state.settings.styles, readStyleFile(text));
      await state.updateSettings({ styles });
      useStyle(added[0].id);
      toast(added.length === 1 ? `Added “${added[0].name}”` : `Added ${added.length} styles`);
    } catch (e) { toast(String(e?.message || e), "error"); }
  }

  // ---- Send to Ennous ----
  /** Which desk? `item` is a row of the list, or null for the open one. */
  async function sendFrom(from = null, given = null) {
    const item = given || await actions.current();
    if (!item) { close(); toast("There is nothing to send yet."); return; }
    show({ placeholder: "Send to which desk?", from, rows: session.desks().then((desks) => deskRows(item, desks)) });
  }

  function deskRows(item, desks) {
    if (!desks.length) {
      return [
        { label: "No desks found", disabled: true },
        { label: "Open Ennous on this device, then try again", disabled: true },
      ];
    }
    const { lastDesk } = state.settings;
    const isLast = (d) => lastDesk && d.id === lastDesk.id && d.deviceId === lastDesk.deviceId;
    const group = (d) => (d.deviceId ? (d.thisDevice ? "On this device" : `On ${d.deviceName}`) : "In iCloud");
    const row = (d, extra) => ({ label: d.name, group: group(d), run: () => void actions.send(item, d), ...extra });
    const last = desks.find(isLast);
    return [...(last ? [row(last, { group: "Last used", hint: group(last) })] : []), ...desks.filter((d) => d !== last).map((d) => row(d))];
  }

  state.on("toggle-palette", () => (up ? close() : commandsStep()));
  state.on("send-to-ennous", (item) => void sendFrom(null, item || null));
  return { close, useStyle, importStyle, get isUp() { return !!up; } };
}
