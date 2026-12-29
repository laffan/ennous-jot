/**
 * The library, wherever it is: Rust and iCloud in the app, localStorage in
 * a plain browser (`npm run dev`, the tests). Both answer the same calls.
 */
export const IN_APP = typeof window !== "undefined" && !!window.__TAURI_INTERNALS__;

async function invoke(command, args) {
  const core = await import("@tauri-apps/api/core");
  return core.invoke(command, args);
}

const native = {
  open: () => invoke("library_open"),
  list: () => invoke("library_list"),
  search: (query) => invoke("library_search", { query }),
  read: (id) => invoke("item_read", { id }),
  create: (kind, place, title, content) => invoke("item_create", { kind, place, title, content }),
  write: (id, content, base) => invoke("item_write", { id, content, base }),
  place: (id, place) => invoke("item_place", { id, place }),
  rename: (id, title = null) => invoke("item_rename", { id, title }),
  duplicate: (id) => invoke("item_duplicate", { id }),
  remove: (id) => invoke("item_delete", { id }),
  emptyTrash: () => invoke("trash_empty"),
  saveImage: (name, dataUrl) => invoke("image_save", { name, dataUrl }),
  loadImage: (name) => invoke("image_load", { name }),
  loadStore: (name) => invoke("store_load", { name }),
  updateStore: (name, patch) => invoke("store_update", { name, patch }),
  desks: () => invoke("desks_list"),
  send: (id, desk) => invoke("item_send", { id, desk }),
  // iCloud, and a library on this device alone (src-tauri/src/session.rs).
  useCloud: (on) => invoke("cloud_use", { on }),
  cloudStanding: () => invoke("cloud_standing"),
  cloudPreview: () => invoke("cloud_preview"),
  cloudRefresh: () => invoke("cloud_refresh"),
  async onChange(fn) {
    const { listen } = await import("@tauri-apps/api/event");
    await listen("library-changed", fn);
    // On iOS iCloud's news comes through the plugin.
    const { addPluginListener } = await import("@tauri-apps/api/core");
    await addPluginListener("jot", "library-changed", fn).catch(() => {});
  },
};

let client = null;
export async function getLibrary() {
  client ??= IN_APP ? native : (await import("./library-browser.js")).createBrowserLibrary();
  return client;
}
