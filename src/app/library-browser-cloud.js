/**
 * A pretend iCloud for the browser: a second library in localStorage, there
 * when `jot.cloud` is. It does to that one and `jot.library` what
 * core/src/mirror.rs does to two folders, for the tests and for looking at.
 */
const CLOUD = "jot.cloud";
const HERE = "jot.library";
const OFF = "jot.cloudOff";
const COPIED = "jot.copied";

export function createBrowserCloud(storage, { load, save, describe }) {
  const has = () => storage.getItem(CLOUD) != null;
  const isOn = () => storage.getItem(OFF) == null;
  const copied = () => JSON.parse(storage.getItem(COPIED) || "{}");
  const own = (row) => copied()[row.id] !== row.content;
  const ready = () => { if (!has()) throw new Error("iCloud can't be reached."); };

  function changes() {
    const [cloud, here] = [load(CLOUD), load(HERE)];
    const out = [];
    for (const row of Object.values(cloud.items)) {
      const mine = here.items[row.id];
      const what = !mine ? "new" : mine.content !== row.content ? (own(mine) ? "replaces" : "newer") : mine.place !== row.place ? "moves" : null;
      if (what) out.push({ what, item: describe(row) });
    }
    for (const row of Object.values(here.items)) {
      if (!cloud.items[row.id] && row.place !== "trash") out.push({ what: "here", item: describe(row) });
    }
    return out.sort((a, b) => b.item.modified - a.item.modified);
  }

  function overwrite() {
    const [cloud, here] = [load(CLOUD), load(HERE)];
    const kept = {};
    for (const row of Object.values(here.items)) {
      const there = cloud.items[row.id];
      if (!there) kept[row.id] = { ...row, place: "trash" };
      else if (there.content !== row.content && own(row)) kept[`${row.id}x`] = { ...row, id: `${row.id}x`, place: "trash" };
    }
    const items = changes().filter((c) => c.what !== "here").length;
    save({ ...here, ...cloud, items: { ...cloud.items, ...kept } }, HERE);
    storage.setItem(COPIED, JSON.stringify(Object.fromEntries(Object.values(cloud.items).map((r) => [r.id, r.content]))));
    return { items, waiting: 0 };
  }

  function giveBack() {
    const [cloud, here] = [load(CLOUD), load(HERE)];
    let items = 0;
    for (const row of Object.values(here.items)) {
      const there = cloud.items[row.id];
      if (there && (!own(row) || there.content === row.content)) continue;
      const id = there && there.content !== copied()[row.id] ? `${row.id}y` : row.id;
      cloud.items[id] = { ...row, id };
      items++;
    }
    save(cloud, CLOUD);
    save({ items: {}, images: {}, stores: { settings: {}, styles: {} }, sent: [] }, HERE);
    return { items, waiting: 0 };
  }

  return {
    key: () => (has() && isOn() ? CLOUD : HERE),
    status: () => ({ icloud: has() ? "ready" : "unsupported", on: isOn() }),
    async useCloud(on) {
      if (on === isOn()) return { items: 0, waiting: 0 };
      if (on) storage.removeItem(OFF); else storage.setItem(OFF, "");
      return on ? giveBack() : overwrite();
    },
    async cloudStanding() { ready(); const n = Object.keys(load(CLOUD).items).length; return { items: n, sent: n, unsent: 0, trouble: null }; },
    async cloudPreview() {
      ready();
      const [cloud, here] = [load(CLOUD), load(HERE)];
      return { total: Object.keys(cloud.items).length, changes: isOn() ? [] : changes(), settings: !isOn() && JSON.stringify(cloud.stores) !== JSON.stringify(here.stores) };
    },
    async cloudRefresh() { ready(); return isOn() ? { items: 0, waiting: 0 } : overwrite(); },
  };
}
