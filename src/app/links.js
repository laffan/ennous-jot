/**
 * Jot's own links, from Shortcuts, Control Center or another app:
 *
 *   ennousjot://new?text=…   a doc with the text, or a blank one
 *   ennousjot://clipboard    a doc of what is on the clipboard
 *   ennousjot://open?id=…    an item
 *   ennousjot://notebook     a notebook
 */
import { showImportToast as toast } from "../editor/import-toast.js";
import { raiseKeyboard, readClipboard } from "./native.js";

/** `library` settles once there is one, and `refresh` looks at it again. */
export function createLinks(session, shell, palette, { library, refresh }) {
  /** Put away what is over the page, as a press beside it would. */
  function clear() {
    palette.close();
    for (const back of [...document.querySelectorAll(".ui-modal")].reverse()) {
      back.dispatchEvent(new PointerEvent("pointerdown"));
      back.click();
    }
    shell.closeDrawer();
  }

  function newDoc(text) {
    session.newDoc({ text });
    void raiseKeyboard();
  }

  async function fromClipboard() {
    const { has, text } = await readClipboard();
    if (text?.trim()) newDoc(text);
    else if (has && text == null) toast("Jot wasn’t allowed to read the clipboard.", "error");
    else toast("There is no text on the clipboard.");
  }

  /** A doc a shortcut made is on the disk before it is in the list. */
  async function show(id) {
    await library();
    if (!session.itemOf(id)) await refresh();
    if (session.itemOf(id)) await session.openItem(id, { focus: true });
    else toast("That item isn’t here any more.");
  }

  async function follow(link) {
    const url = new URL(link);
    if (url.protocol !== "ennousjot:") return;
    clear();
    const what = url.hostname || url.pathname.replace(/^\/+/, "");
    if (what === "new") newDoc(url.searchParams.get("text") || "");
    else if (what === "clipboard") await fromClipboard();
    else if (what === "open") await show(url.searchParams.get("id"));
    else if (what === "notebook") await session.newNotebook();
  }

  return { follow, fromClipboard };
}
