/** What can be done with an item, from its row, the palette or a key. */
import { showImportToast as toast } from "../editor/import-toast.js";
import { showConfirmModal, showPromptModal } from "../ui/dialog.js";
import { copyText, haptic } from "./native.js";

const DONE = { inbox: "Moved to the Inbox", archive: "Archived", trash: "Moved to the Trash" };

export function createActions(state, session) {
  const failed = (e) => toast(String(e?.message || e), "error");

  const gone = () => (state.runtime.cloud === "ready" && state.runtime.cloudOn !== false ? "will be gone from all your devices" : "will be gone");

  /** The open item, kept: null for a Doc with nothing in it. */
  async function current() {
    await session.save();
    return session.openId ? session.itemOf(session.openId) : null;
  }

  async function move(item, place, { say = true } = {}) {
    if (!item || item.place === place) return;
    const from = item.place;
    const wasOpen = session.openId === item.id;
    // Off the page first, so the next Doc is there at once.
    if (wasOpen && (place === "archive" || place === "trash")) session.newDoc({ focus: false });
    await session.place(item.id, place);
    if (wasOpen && from === "trash") await session.reopen();
    if (!say) return;
    if (place === "pinned") { haptic("light"); return; }
    toast(from === "pinned" && place === "inbox" ? "Unpinned" : DONE[place], "info", {
      action: "Undo",
      onAction: async () => {
        await session.place(item.id, from);
        if (wasOpen) await session.openItem(item.id);
      },
    });
  }

  const actions = {
    current,
    move: (item, place, options) => move(item, place, options).catch(failed),
    togglePin: (item) => move(item, item.place === "pinned" ? "inbox" : "pinned").catch(failed),
    async duplicate(item) {
      try { await session.openItem((await session.duplicate(item.id)).id); } catch (e) { failed(e); }
    },
    rename(item) {
      showPromptModal({
        title: "Rename notebook", label: "Name", initialValue: item.title, confirmLabel: "Rename",
        onConfirm: (name) => session.rename(item.id, name).catch(failed),
      });
    },
    remove(item) {
      showConfirmModal({
        title: "Delete for good", message: `“${item.title}” ${gone()}.`, confirmLabel: "Delete",
        onConfirm: () => session.remove(item.id).catch(failed),
      });
    },
    emptyTrash() {
      const n = state.items.filter((i) => i.place === "trash").length;
      if (!n) return;
      showConfirmModal({
        title: "Empty the Trash", message: `${n === 1 ? "One item" : `${n} items`} ${gone()}.`, confirmLabel: "Empty",
        onConfirm: () => session.emptyTrash().catch(failed),
      });
    },
    async copy() {
      if (session.kind !== "doc") return;
      try { await copyText(session.body()); toast("Copied"); } catch (e) { failed(e); }
    },
    /** A Doc's text goes as it is. A notebook asks what as, and how much
     *  of it: what is selected, when something is. */
    async share() {
      const { canvas } = session;
      if (!canvas) {
        await navigator.share({ text: session.body() }).catch((e) => { if (e?.name !== "AbortError") failed(e); });
        return;
      }
      try {
        const { openNotebookExportModal } = await import("../sidebar/notebook-export-modal.js");
        await openNotebookExportModal({ canvas, name: state.item?.title || "Notebook" });
      } catch (e) { failed(e); }
    },
    /** Send a copy to a desk, then do what the settings say with it. */
    async send(item, desk) {
      try {
        await session.send(item.id, desk);
        haptic("done");
        void state.updateSettings({ lastDesk: { id: desk.id, deviceId: desk.deviceId } });
        const { afterSend } = state.settings;
        const place = item.place === "trash" || item.place === afterSend ? "keep" : afterSend;
        const later = desk.deviceId ? `It arrives when Ennous is next open on ${desk.thisDevice ? "this device" : desk.deviceName}.` : "";
        if (place !== "keep") {
          const wasOpen = session.openId === item.id;
          await move(item, place, { say: false });
          toast(`Sent to ${desk.name}. ${later || (place === "trash" ? "Moved to the Trash." : "Archived.")}`, "info", {
            action: "Put back",
            onAction: async () => { await session.place(item.id, item.place); if (wasOpen) await session.openItem(item.id); },
          });
        } else {
          toast(`Sent to ${desk.name}. ${later}`);
        }
      } catch (e) { failed(e); }
    },
  };

  const onOpen = (fn) => async () => { const item = await current(); if (item) await fn(item); };
  state.on("pin", onOpen(actions.togglePin));
  state.on("archive", onOpen((item) => actions.move(item, item.place === "archive" ? "inbox" : "archive")));
  state.on("trash", onOpen((item) => actions.move(item, "trash")));
  return actions;
}
