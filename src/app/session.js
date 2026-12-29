/**
 * What is open, and keeping it. A Doc is on screen before the library is,
 * and is written to it once it has a word in it: an empty one is never
 * kept. Writes go one after another, each saying what it was based on, so
 * an edit from another device is merged and never written over.
 */
/* global localStorage */
import { merge3 } from "../sync/merge3.js";
import { showImportToast as toast } from "../editor/import-toast.js";
import { zenText } from "../editor/zen-focus.js";
import { docTitle, notebookName } from "./titles.js";

const SAVE_AFTER = 400;
const RESCUE = "jot.rescue";
let keys = 0;

export function createSession(state, editor, library) {
  const freshDoc = () => ({ kind: "doc", key: `doc${++keys}`, id: null, saved: "", hash: null, locked: false });
  const keyOf = new Map(); // an item's undo history, while the app is open
  let open = freshDoc();
  let notebook = null; // the notebook half, once one has been opened
  let timer = null;
  let ticket = 0;
  let lib = null;
  let ready;
  const opened = new Promise((done) => { ready = done; });

  // One thing at a time, in the order asked.
  let last = Promise.resolve();
  const queue = (job) => {
    const run = last.then(() => opened).then(job);
    last = run.catch(() => {});
    return run;
  };

  // ---- The list ----
  const sort = () => state.items.sort((a, b) => b.modified - a.modified);
  function upsert(item) {
    const at = state.items.findIndex((i) => i.id === item.id);
    if (at < 0) state.items.push(item); else state.items[at] = item;
    sort();
    if (open.id === item.id) state.item = item;
    state.emit("items-changed");
  }
  function drop(id) {
    state.items = state.items.filter((i) => i.id !== id);
    state.emit("items-changed");
  }
  const itemOf = (id) => state.items.find((i) => i.id === id) || null;

  // ---- Keeping ----
  const bodyNow = () => (open.kind === "notebook" ? notebook.content() : zenText() ?? editor.getContent());
  const isEmpty = (d, body) => (d.kind === "notebook" ? notebook.isEmpty(body) : !body.trim());

  /** Write `d`. `body` null reads what is on screen when its turn comes. */
  async function write(d, body = null) {
    const text = body ?? bodyNow();
    if (d.locked || text === d.saved || isEmpty(d, text)) return;
    if (!d.id) {
      const title = d.kind === "notebook" ? d.title || notebookName() : docTitle(text).title;
      const made = await lib.create(d.kind, "inbox", title, text);
      Object.assign(d, { id: made.item.id, saved: text, hash: made.hash });
      keyOf.set(d.id, d.key);
      upsert(made.item);
      if (open === d) announce(made.item);
      return;
    }
    const answer = await lib.write(d.id, text, d.hash);
    if (answer.state === "saved") {
      Object.assign(d, { saved: text, hash: answer.hash });
      upsert(answer.item);
    } else if (answer.state === "gone") {
      // Deleted on another device while it was being written here.
      d.id = null;
      await write(d, text);
    } else {
      await reconcile(d, text, answer);
    }
  }

  /** It changed elsewhere since it was read. Two sets of edits to a Doc
   *  are merged where they don't touch; otherwise both versions are kept,
   *  this one where it is and the other beside it. */
  async function reconcile(d, text, theirs) {
    const mine = open === d ? bodyNow() : text;
    const merged = d.kind === "doc" ? merge3(d.saved, mine, theirs.content) : { clean: false };
    Object.assign(d, { hash: theirs.hash, saved: theirs.content });
    if (merged.clean) {
      if (open === d) editor.receive(merged.text);
      await write(d, merged.text);
      return;
    }
    const kept = await lib.create(d.kind, theirs.item.place, theirs.item.title, theirs.content);
    upsert(kept.item);
    toast("Also changed on another device. Both versions are kept.");
    await write(d, mine);
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => void save(), SAVE_AFTER);
  }

  /** Keep the open item now. */
  function save() {
    clearTimeout(timer);
    timer = null;
    const d = open;
    return queue(() => (open === d ? write(d) : undefined)).catch((e) => rescue(e));
  }

  /** The disk said no. The words wait in the web view's own storage, and
   *  go into the library the next time it opens. */
  function rescue(e) {
    console.error("[save]", e);
    if (open.kind === "doc") localStorage.setItem(RESCUE, editor.getContent());
    toast(`Couldn't save. ${e?.message || e}`, "error");
  }

  /** Put the open item down: its last words kept, its file named after
   *  its title, and nothing left of one that was emptied. */
  function leave() {
    if (state.zenFocus) state.toggleZenFocus();
    clearTimeout(timer);
    timer = null;
    const d = open;
    const body = bodyNow();
    if (d.kind === "doc") editor.stash(d.key);
    else notebook.unmount(d.id);
    void queue(async () => {
      if (d.locked) return;
      if (!isEmpty(d, body)) {
        await write(d, body);
        if (d.kind === "doc" && d.id) upsert(await lib.rename(d.id));
      } else if (d.id && itemOf(d.id)?.place !== "trash") {
        upsert(await lib.place(d.id, "trash"));
      }
    }).catch((e) => console.error("[leave]", e));
  }

  function announce(item) {
    state.item = item;
    if (item) void state.updateSettings({ lastItemId: item.id });
    state.emit("item-opened", item);
  }

  function showDoc(next, text) {
    open = next;
    state.surface = "doc";
    document.body.classList.remove("notebook-mode");
    editor.load(next.key, text, { locked: next.locked });
  }

  const session = {
    /** The library is open: what was typed before it was can be kept. */
    connect(client) {
      lib = client;
      ready();
      const kept = localStorage.getItem(RESCUE);
      if (kept) {
        localStorage.removeItem(RESCUE);
        void queue(async () => upsert((await lib.create("doc", "inbox", docTitle(kept).title, kept)).item));
      }
    },
    edited() {
      schedule();
      state.emit("doc-typed", editor.getContent());
    },
    save,
    get openId() { return open.id; },
    get kind() { return open.kind; },
    get isBlank() { return !open.id && open.kind === "doc" && !bodyNow().trim(); },
    itemOf,
    body: bodyNow,
    /** The open notebook's canvas. */
    get canvas() { return open.kind === "notebook" ? notebook?.canvas : null; },

    /** An empty Doc, or one with `text` in it. */
    newDoc({ text = "", focus = true } = {}) {
      ticket++;
      if (!session.isBlank) {
        leave();
        showDoc(freshDoc(), "");
      }
      if (text) {
        const view = editor.view;
        const insert = view.state.toText(text); // counts any line ending as one
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert }, selection: { anchor: insert.length }, scrollIntoView: true, userEvent: "input" });
        schedule();
      }
      announce(null);
      if (focus) editor.focus();
    },

    async newNotebook({ title = "" } = {}) {
      const mine = ++ticket;
      notebook ??= await (await import("./notebook-session.js")).createNotebookHalf(state, schedule);
      if (mine !== ticket) return;
      leave();
      open = { kind: "notebook", key: "", id: null, saved: "", hash: null, locked: false, title };
      state.surface = "notebook";
      document.body.classList.add("notebook-mode");
      await notebook.mount("", { locked: false });
      announce(null);
    },

    async openItem(id, { focus = false } = {}) {
      if (id === open.id) {
        if (focus && open.kind === "doc" && !open.locked) editor.focus();
        state.emit("item-opened", state.item);
        return;
      }
      const mine = ++ticket;
      const slow = setTimeout(() => toast("Getting it from iCloud…"), 600);
      try {
        const got = await queue(() => lib.read(id));
        if (got.item.kind === "notebook") {
          notebook ??= await (await import("./notebook-session.js")).createNotebookHalf(state, schedule);
        }
        if (mine !== ticket) return;
        leave();
        const locked = got.item.place === "trash";
        if (!keyOf.has(id)) keyOf.set(id, `doc${++keys}`);
        const next = { kind: got.item.kind, key: keyOf.get(id), id, saved: got.content, hash: got.hash, locked };
        if (got.item.kind === "notebook") {
          open = next;
          state.surface = "notebook";
          document.body.classList.add("notebook-mode");
          await notebook.mount(got.content, { locked, id });
        } else {
          showDoc(next, got.content);
          if (focus && !locked) editor.focus();
        }
        announce(got.item);
      } catch (e) {
        toast(String(e?.message || e), "error");
      } finally {
        clearTimeout(slow);
      }
    },

    /** Something changed on disk: another device, or Finder. */
    async refresh() {
      const [items, settings, styles] = await queue(() => Promise.all([lib.list(), lib.loadStore("settings"), lib.loadStore("styles")]));
      state.items = items;
      state.receiveSettings(settings, styles);
      const d = open;
      const item = d.id && itemOf(d.id);
      state.emit("items-changed");
      if (!d.id) return;
      if (!item) {
        if (bodyNow() === d.saved) { d.locked = true; session.newDoc({ focus: false }); } else { d.id = null; schedule(); }
        return;
      }
      state.item = item;
      if (d.locked !== (item.place === "trash")) await session.reopen();
      if (bodyNow() !== d.saved) { void save(); return; }
      const got = await queue(() => lib.read(d.id)).catch(() => null);
      if (!got || open !== d || got.content === d.saved) return;
      if (bodyNow() !== d.saved) { void save(); return; }
      Object.assign(d, { saved: got.content, hash: got.hash });
      if (d.kind === "doc") editor.receive(got.content);
      else await notebook.receive(got.content);
    },

    /** Show the open item again, after its place changed. */
    async reopen() {
      const { id } = open;
      if (!id) return;
      await save();
      open.locked = true; // nothing more to keep from this showing of it
      open.id = null;
      await session.openItem(id);
    },

    async place(id, place) {
      if (id === open.id) await save();
      upsert(await queue(() => lib.place(id, place)));
    },
    async rename(id, title) {
      upsert(await queue(() => lib.rename(id, title)));
    },
    async duplicate(id) {
      if (id === open.id) await save();
      const item = await queue(() => lib.duplicate(id));
      upsert(item);
      return item;
    },
    async remove(id) {
      await queue(() => lib.remove(id));
      if (id === open.id) { open.locked = true; session.newDoc({ focus: false }); }
      drop(id);
    },
    async emptyTrash() {
      const n = await queue(() => lib.emptyTrash());
      const mine = open.id && itemOf(open.id)?.place === "trash";
      if (mine) { open.locked = true; session.newDoc({ focus: false }); }
      state.items = state.items.filter((i) => i.place !== "trash");
      state.emit("items-changed");
      return n;
    },
    desks: () => queue(() => lib.desks()),
    async send(id, desk) {
      if (id === open.id) await save();
      await queue(() => lib.send(id, desk));
    },
    search: (query) => queue(() => lib.search(query)),
    /** Light what a search found in the open item, and `go` to one of them
     *  ("first" or "next"). */
    light(query, go = "") {
      if (open.kind === "notebook") notebook.light(query, go);
      else editor.light(query, go);
    },
    /** Do something to the library as a whole, with everything written
     *  first, and look at it again after. */
    async overhaul(job) {
      await save();
      try { return await queue(() => job(lib)); }
      finally { await session.refresh(); }
    },
    /** Every write asked for so far has been made. */
    settled: () => last,
  };
  return session;
}
