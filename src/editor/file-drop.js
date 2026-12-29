/** Images into a Doc: pasted, dropped, or picked. */
import { buildImageMarkdown, saveImageFile } from "../state/state-images.js";
import { showImportToast } from "./import-toast.js";

export async function insertImagesAtPos(_state, view, files, pos) {
  const refs = [];
  for (const file of files) {
    try {
      refs.push(buildImageMarkdown("", await saveImageFile(file)));
    } catch (e) {
      showImportToast(`Couldn't add the image. ${e?.message || e}`, "error");
    }
  }
  if (!refs.length) return;
  const at = Math.min(pos, view.state.doc.length);
  const line = view.state.doc.lineAt(at);
  const insert = `${at === line.from ? "" : "\n"}${refs.join("\n\n")}\n`;
  view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, scrollIntoView: true, userEvent: "input.paste" });
  view.focus();
}

/** Drop image files on the page to put them in the open Doc. */
export function installFileDrop(state) {
  const images = (e) => [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith("image/"));
  document.addEventListener("dragover", (e) => {
    if ([...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault();
  });
  document.addEventListener("drop", (e) => {
    if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
    e.preventDefault();
    const files = images(e);
    if (state.surface !== "doc" || !files.length) return;
    const view = state.editor.view;
    void insertImagesAtPos(state, view, files, view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.doc.length);
  }, true);
}
