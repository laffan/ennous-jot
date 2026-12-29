/* global localStorage */
/** The library in localStorage, for a browser. Same answers as Rust's. */
import { createBrowserCloud } from "./library-browser-cloud.js";
import { lineAbout } from "./search-match.js";
import { docTitle } from "./titles.js";

export function createBrowserLibrary(storage = localStorage) {
  const blank = () => ({ items: {}, images: {}, stores: { settings: {}, styles: {} }, sent: [] });
  const load = (key = cloud.key()) => { try { return { ...blank(), ...JSON.parse(storage.getItem(key) || "{}") }; } catch { return blank(); } };
  const save = (db, key = cloud.key()) => storage.setItem(key, JSON.stringify(db));
  const cloud = createBrowserCloud(storage, { load, save, describe });
  const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return `${h}-${s.length}`; };
  const listeners = new Set();

  function describe(row) {
    if (row.kind === "doc") {
      const { title, excerpt } = docTitle(row.content);
      return { id: row.id, kind: row.kind, place: row.place, title: title || "Untitled", excerpt, modified: row.modified, here: true };
    }
    let excerpt = "";
    try {
      const shapes = JSON.parse(row.content).shapes || [];
      excerpt = shapes.filter((s) => s.text).map((s) => docTitle(s.text).title).filter(Boolean).join(" · ").slice(0, 160);
    } catch { /* no words */ }
    return { id: row.id, kind: row.kind, place: row.place, title: row.title, excerpt, modified: row.modified, here: true };
  }
  const row = (db, id) => {
    if (!db.items[id]) throw new Error("That item isn't here any more.");
    return db.items[id];
  };
  const edit = (id, fn) => { const db = load(); const r = row(db, id); fn(r, db); save(db); return describe(r); };
  const list = () => Object.values(load().items).map(describe).sort((a, b) => b.modified - a.modified);

  const lib = {
    async open() {
      const db = load();
      return { ...cloud.status(), root: "this browser", items: list(), ...db.stores };
    },
    list: async () => list(),
    async search(query) {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      return Object.values(load().items).filter((r) => words.every((w) => `${r.title} ${r.content}`.toLowerCase().includes(w)))
        .map((r) => ({ id: r.id, line: lineAbout(r, words) }));
    },
    async read(id) { const r = row(load(), id); return { item: describe(r), content: r.content, hash: hash(r.content) }; },
    async create(kind, place, title, content) {
      const db = load();
      const id = Math.random().toString(36).slice(2, 10).padEnd(8, "a");
      db.items[id] = { id, kind, place, title, content, modified: Date.now() };
      save(db);
      return lib.read(id);
    },
    async write(id, content, base) {
      const db = load();
      const r = db.items[id];
      if (!r) return { state: "gone" };
      if (r.content !== content) {
        if (hash(r.content) !== base) return { state: "changed", item: describe(r), content: r.content, hash: hash(r.content) };
        r.content = content;
        r.modified = Date.now();
        save(db);
      }
      return { state: "saved", item: describe(r), hash: hash(content) };
    },
    place: async (id, place) => edit(id, (r) => { r.place = place; }),
    rename: async (id, title = null) => edit(id, (r) => { if (title && r.kind === "notebook") r.title = title; }),
    async duplicate(id) {
      const { item, content } = await lib.read(id);
      return (await lib.create(item.kind, "inbox", item.kind === "notebook" ? `${item.title} copy` : "", content)).item;
    },
    async remove(id) { const db = load(); delete db.items[id]; save(db); },
    async emptyTrash() {
      const db = load();
      const gone = Object.values(db.items).filter((r) => r.place === "trash");
      for (const r of gone) delete db.items[r.id];
      save(db);
      return gone.length;
    },
    async saveImage(name, dataUrl) {
      const db = load();
      const [stem, ext] = [name.replace(/\.[^.]*$/, ""), name.split(".").pop()];
      const file = `${stem.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-") || "image"}-${hash(dataUrl).slice(0, 6)}.${ext}`;
      db.images[file] = dataUrl;
      save(db);
      return file;
    },
    async loadImage(name) { const url = load().images[name]; if (!url) throw new Error("No such image."); return url; },
    loadStore: async (name) => load().stores[name],
    async updateStore(name, patch) {
      const db = load();
      for (const [k, v] of Object.entries(patch)) { if (v === null) delete db.stores[name][k]; else db.stores[name][k] = v; }
      save(db);
      return db.stores[name];
    },
    async desks() {
      const d = (id, name, deviceId = "", deviceName = "", thisDevice = false) => ({ id, name, deviceId, deviceName, thisDevice });
      return [d("Writing", "Writing"), d("Garden", "Garden"), d("d1", "Notes to self", "ipad", "iPad", true), d("d2", "Drafts", "mac", "MacBook Air")];
    },
    async send(id, desk) { const db = load(); db.sent.push({ id, desk, content: row(db, id).content }); save(db); },
    useCloud: cloud.useCloud,
    cloudStanding: cloud.cloudStanding,
    cloudPreview: cloud.cloudPreview,
    cloudRefresh: cloud.cloudRefresh,
    async onChange(fn) { listeners.add(fn); window.addEventListener("storage", (e) => { if (e.key === cloud.key()) fn(); }); },
    /** For the tests: something happened on another device. */
    elsewhere(fn) { const db = load(); fn(db); save(db); for (const l of listeners) l(); },
  };
  return lib;
}
