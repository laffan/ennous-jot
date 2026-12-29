/**
 * Images in Docs, written as Ennous writes them: `![alt | caption](cow.png)`,
 * a file of that name in the library's `Images` folder.
 */
import { getLibrary } from "../app/library.js";

export const IMAGE_MD_RE = /!\[([^\]]*)\]\(\s*(?:"([^"]+)"|([^()\s"]+))(?:\s+"[^"]*")?\s*\)/g;
export const urlFromMatch = (match) => match[2] ?? match[3];
export const filenameFromUrl = (url) => (url ? url.replace(/^images\//, "").trim() : null);

export function parseAltAndCaption(raw) {
  const [alt, ...rest] = (raw || "").split("|");
  return { alt: alt.trim(), caption: rest.join("|").trim() || null };
}

export function buildImageMarkdown(alt, filename) {
  const url = /[\s()]/.test(filename) ? `"${filename}"` : filename;
  return `![${(alt || "").replace(/[[\]]/g, "")}](${url})`;
}

/** A bare file name that could be an image: whether it is one shows when
 *  it is asked for. */
export function isLocalImageRef(_state, url) {
  if (!url || /^[a-z][a-z0-9+.-]*:/i.test(url) || url.includes("..") || /^\/|\\/.test(url)) return false;
  return /^(images\/)?[^/]+\.(png|jpe?g|gif|webp|svg|heic|avif|bmp)$/i.test(url);
}

const loaded = new Map();
export const peekImageDataUrl = (filename) => loaded.get(filename) || null;

export async function getImageDataUrl(filename) {
  if (!filename) return null;
  if (loaded.has(filename)) return loaded.get(filename);
  try {
    const url = await (await getLibrary()).loadImage(filename);
    loaded.set(filename, url);
    return url;
  } catch { return null; }
}

/** The longest side an image is kept at: a phone's photograph is four
 *  times this, and every device would download all of it. */
const MAX_SIDE = 2400;

async function shrink(file) {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = MAX_SIDE / Math.max(bitmap.width, bitmap.height);
    if (scale >= 1 && !/hei[cf]/.test(file.type)) return file;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * Math.min(1, scale));
    canvas.height = Math.round(bitmap.height * Math.min(1, scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const type = file.type === "image/png" ? "image/png" : "image/jpeg";
    const blob = await new Promise((done) => { canvas.toBlob(done, type, 0.86); });
    return blob ? new File([blob], file.name.replace(/\.[^.]+$/, type === "image/png" ? ".png" : ".jpg"), { type }) : file;
  } catch { return file; }
}

/** Keep an image file; the name to refer to it by. */
export async function saveImageFile(original) {
  const file = await shrink(original);
  const dataUrl = await new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(file);
  });
  const name = await (await getLibrary()).saveImage(file.name || "image.png", dataUrl);
  loaded.set(name, dataUrl);
  return name;
}
