/**
 * The one list: what is in the Inbox, with the pinned above it, or the
 * Archive, or the Trash, and a field that looks through all of them.
 */
import { escAttr, segmented, syncSegmented } from "../ui/controls.js";
import { ICON_CLOSE, iconButton } from "../ui/icons.js";
import { openMenu } from "../ui/menu.js";
import { rectAnchor } from "../ui/popover.js";
import * as icons from "./icons.js";
import { installRowSwipe } from "./row-swipe.js";
import { marked, snippet } from "./search-match.js";
import { docTitle, shortTime } from "./titles.js";
import { haptic } from "./native.js";

const PLACES = [["inbox", "Inbox"], ["archive", "Archive"], ["trash", "Trash"]];
const NAMES = { inbox: "Inbox", pinned: "Pinned", archive: "Archive", trash: "Trash" };
const EMPTY = {
  inbox: "Nothing here. What you write shows up in the Inbox.",
  archive: "Things you are done with, but want to keep, go here.",
  trash: "The Trash is empty.",
};

export function createSidebar(state, session, actions, shell) {
  const el = document.getElementById("sidebar");
  let place = "inbox";
  let query = "";
  let found = null; // id → the line that matches, once the library has looked
  let lit = false; // whether the open item shows what matched
  let typed = null; // the open Doc's title as it is being written
  let later = null; // a drawing of the list that waits for a swiped row

  el.innerHTML = `
    <header class="jot-side-head" data-tauri-drag-region>
      <div class="jot-search">
        <input type="search" class="ui-field" placeholder="Search" aria-label="Search" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="search" />
        ${iconButton(ICON_CLOSE, "Clear", { className: "jot-search-clear" })}
      </div>
      ${segmented({ options: PLACES, value: place, label: "Show" })}
    </header>
    <div class="jot-list" role="list" tabindex="-1"></div>
    <footer class="jot-side-foot">
      ${iconButton(icons.SETTINGS, "Settings", { attrs: "data-do=\"open-settings\"" })}
      <span class="jot-side-note ui-help"></span>
      ${iconButton(icons.NEW_NOTEBOOK, "New notebook", { attrs: "data-do=\"new-notebook\"" })}
      ${iconButton(icons.NEW_DOC, "New doc", { attrs: "data-do=\"new-doc\"" })}
    </footer>`;
  const list = el.querySelector(".jot-list");
  const field = el.querySelector("input");
  const places = el.querySelector(".ui-segmented");
  const note = el.querySelector(".jot-side-note");

  function rowHtml(item, { showPlace = false } = {}) {
    const isOpen = item.id === session.openId;
    const { title, excerpt } = isOpen && typed ? typed : item;
    const mark = item.kind === "notebook" ? icons.NEW_NOTEBOOK : "";
    const where = showPlace && item.place !== "inbox" ? `${NAMES[item.place]} · ` : "";
    // While searching, the line is the one the words are in.
    const line = !item.here ? "In iCloud" : query ? snippet(found?.get(item.id) || "", query) || snippet(excerpt, query) || escAttr(excerpt) : escAttr(excerpt);
    return `<div class="jot-row" role="listitem" tabindex="0" data-id="${escAttr(item.id)}"${isOpen ? ' aria-current="true"' : ""}>
      <span class="jot-row-title">${mark}<b>${marked(title || "Untitled", query)}</b></span>
      <time>${shortTime(item.modified)}</time>
      <span class="jot-row-line">${where}${line}</span>
    </div>`;
  }

  function shown() {
    if (query) {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      return state.items.filter((i) => i.place !== "trash" && (found?.has(i.id) || words.every((w) => `${i.title} ${i.excerpt}`.toLowerCase().includes(w))));
    }
    return state.items.filter((i) => i.place === place || (place === "inbox" && i.place === "pinned"));
  }

  function render() {
    clearTimeout(later);
    if (swipe?.busy) { later = setTimeout(render, 250); return; }
    const items = shown();
    const top = list.scrollTop;
    const pinned = query ? [] : items.filter((i) => i.place === "pinned");
    const rest = query ? items : items.filter((i) => i.place !== "pinned");
    const label = (text) => `<p class="ui-help jot-list-label">${text}</p>`;
    list.innerHTML = (pinned.length ? label("Pinned") + pinned.map((i) => rowHtml(i)).join("") + (rest.length ? label("Inbox") : "") : "")
      + rest.map((i) => rowHtml(i, { showPlace: !!query })).join("")
      + (items.length ? "" : `<p class="ui-help jot-list-empty">${query ? "Nothing found." : state.runtime.ready ? EMPTY[place] : ""}</p>`)
      + (place === "trash" && !query && items.length ? `<button type="button" class="ui-button quiet jot-empty-trash">Empty the Trash</button>` : "");
    list.scrollTop = top;
    el.querySelector(".jot-search").classList.toggle("has-text", !!query);
    el.classList.toggle("is-searching", !!query);
  }

  const itemOf = (target) => session.itemOf(target?.closest?.(".jot-row")?.dataset.id);

  function openRow(row) {
    const item = itemOf(row);
    if (!item || row.dataset.swiped) return;
    // The one that is open already goes on to its next match.
    const go = item.id === session.openId ? "next" : "first";
    const looked = query;
    void session.openItem(item.id, { focus: !shell.isPhone && !shell.isTouch }).then(() => {
      if (looked && session.openId === item.id) light(looked, go);
    });
    shell.closeDrawer();
  }

  /** What matched, in the item that is open, until it is written in or the
   *  search is over. */
  function light(words, go = "") {
    if (!words && !lit) return;
    lit = !!words;
    session.light(words, go);
  }

  function menuOf(item) {
    const go = (label, to) => ({ label, onPick: () => actions.move(item, to) });
    const out = [];
    if (item.place === "trash") {
      out.push(go("Put back in the Inbox", "inbox"), { label: "Delete for good", danger: true, onPick: () => actions.remove(item) });
      return out;
    }
    out.push({ label: "Send to Ennous…", onPick: () => state.emit("send-to-ennous", item) });
    if (item.place === "archive") out.push(go("Move to the Inbox", "inbox"));
    else out.push({ label: item.place === "pinned" ? "Unpin" : "Pin", onPick: () => actions.togglePin(item) }, go("Archive", "archive"));
    if (item.kind === "notebook") out.push({ label: "Rename…", onPick: () => actions.rename(item) });
    out.push({ label: "Duplicate", onPick: () => actions.duplicate(item) }, { ...go("Move to the Trash", "trash"), danger: true });
    return out;
  }

  const swipe = installRowSwipe(list, (row) => {
    const item = itemOf(row);
    const to = (label, icon, where, danger = false) => ({ label, icon, danger, run: () => actions.move(item, where) });
    if (item.place === "trash") return { left: [{ label: "Delete", icon: icons.TRASH, danger: true, run: () => { render(); actions.remove(item); } }], right: to("Inbox", icons.INBOX, "inbox") };
    if (item.place === "archive") return { left: [to("Trash", icons.TRASH, "trash", true)], right: to("Inbox", icons.INBOX, "inbox") };
    return {
      left: [to("Archive", icons.ARCHIVE, "archive"), to("Trash", icons.TRASH, "trash", true)],
      right: { label: item.place === "pinned" ? "Unpin" : "Pin", icon: icons.PIN, run: () => actions.togglePin(item) },
    };
  });

  // Press and hold for the menu; a mouse has its other button.
  let hold = null;
  let held = false;
  list.addEventListener("pointerdown", (e) => {
    held = false;
    const row = e.target.closest(".jot-row");
    if (e.pointerType === "mouse" || !row) return;
    const { clientX: x, clientY: y } = e;
    hold = { x, y, timer: setTimeout(() => {
      hold = null;
      if (swipe.busy) return;
      held = true;
      haptic("light");
      openMenu(rectAnchor(new DOMRect(x, y, 0, 0)), menuOf(itemOf(row)), { label: "Item", align: "start" });
    }, 450) };
  });
  const letGo = () => { clearTimeout(hold?.timer); hold = null; };
  list.addEventListener("pointermove", (e) => { if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 8) letGo(); });
  for (const type of ["pointerup", "pointercancel", "scroll"]) list.addEventListener(type, letGo, { passive: true });
  list.addEventListener("contextmenu", (e) => {
    const item = itemOf(e.target);
    if (!item) return;
    e.preventDefault();
    if (held) return;
    openMenu(rectAnchor(new DOMRect(e.clientX, e.clientY, 0, 0)), menuOf(item), { label: "Item", align: "start" });
  });

  list.addEventListener("click", (e) => {
    if (held) { held = false; return; }
    if (e.target.closest(".jot-empty-trash")) { actions.emptyTrash(); return; }
    const row = e.target.closest(".jot-row");
    if (row) openRow(row);
  });
  list.addEventListener("keydown", (e) => {
    const row = e.target.closest(".jot-row");
    if (!row) return;
    const rows = [...list.querySelectorAll(".jot-row")];
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step) rows[rows.indexOf(row) + step]?.focus();
    else if (e.key === "Enter") openRow(row);
    else if (e.key === "Backspace" || e.key === "Delete") void actions.move(itemOf(row), "trash");
    else return;
    e.preventDefault();
    e.stopPropagation();
  });

  let looking = 0;
  field.addEventListener("input", () => {
    query = field.value.trim();
    found = null;
    render();
    list.scrollTop = 0;
    const mine = ++looking;
    if (query.length < 2) { light(""); return; }
    setTimeout(async () => {
      if (mine !== looking) return;
      const all = await session.search(query).catch(() => []);
      if (mine !== looking) return;
      found = new Map(all.map((f) => [f.id, f.line]));
      render();
      light(shown().some((i) => i.id === session.openId) ? query : "");
    }, 160);
  });
  field.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { clear(); state.editor.focus(); }
    else if (e.key === "ArrowDown" || e.key === "Enter") {
      const first = list.querySelector(".jot-row");
      if (e.key === "Enter" && first) { field.blur(); openRow(first); } else first?.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  function clear() { field.value = ""; field.dispatchEvent(new Event("input")); }
  el.querySelector(".jot-search-clear").addEventListener("click", () => { clear(); field.focus(); });

  places.addEventListener("click", (e) => {
    const b = e.target.closest("[data-value]");
    if (b) show(b.dataset.value);
  });
  function show(next) {
    place = next;
    syncSegmented(places, place);
    list.scrollTop = 0;
    render();
  }

  el.querySelector("footer").addEventListener("click", (e) => {
    const b = e.target.closest("[data-do]");
    if (b) { shell.closeDrawer(); state.emit(b.dataset.do); }
  });

  state.on("items-changed", render);
  state.on("item-opened", () => { typed = null; render(); });
  state.on("doc-typed", (text) => {
    light("");
    typed = docTitle(text);
    const row = list.querySelector('.jot-row[aria-current="true"]');
    if (!row) return;
    row.querySelector("b").textContent = typed.title || "Untitled";
    row.querySelector(".jot-row-line").textContent = typed.excerpt;
  });
  // "Now" becomes a time of day by itself.
  setInterval(() => { if (shell.sidebarShown()) render(); }, 60000);
  render();

  return {
    render,
    show,
    /** A new search, unless it is this one that is being written. */
    find() {
      shell.openSidebar();
      if (document.activeElement !== field) clear();
      field.focus();
      field.select();
    },
    /** The line in the foot: only for when sync isn't working. */
    note(text) { note.textContent = text; },
  };
}
