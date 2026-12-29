/** The few things only the app around the page can do. Quiet in a browser. */
import { IN_APP } from "./library.js";
import { isIOS } from "../settings/settings-ui.js";

const call = async (command, args) => {
  if (!IN_APP) return undefined;
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke(command, args).catch((e) => { console.warn(`[${command}]`, e); });
};

/** A tap you can feel. "light" as something passes a mark, "done" as it
 *  is let go there. */
export const haptic = (kind = "light") => { if (isIOS()) void call("plugin:jot|haptic", { kind }); };

/** iOS shows the keyboard only for a tap; this is the app asking for it. */
export const raiseKeyboard = () => (isIOS() ? call("plugin:jot|raise_keyboard") : undefined);

/** Light or dark from the system, or chosen: what the clock and the
 *  keyboard go by. */
export const setNativeAppearance = (appearance) => { if (isIOS()) void call("plugin:jot|appearance", { kind: appearance === "auto" ? "auto" : "fixed" }); };

export const setSummonShortcut = (shortcut) => (isIOS() ? undefined : call("set_summon_shortcut", { shortcut: shortcut || "" }));

export async function onNative(event, fn) {
  if (!IN_APP) return;
  const { listen } = await import("@tauri-apps/api/event");
  await listen(event, (e) => fn(e.payload));
}

/** The Pencil's double-tap. */
export async function onPencilTap(fn) {
  if (!IN_APP || !isIOS()) return;
  const { addPluginListener } = await import("@tauri-apps/api/core");
  await addPluginListener("jot", "double-tap", fn).catch(() => {});
}

/** One of Jot's links (links.js), opened by another app, or asked for by an
 *  action or a control on iOS (src-tauri/src/shortcuts.rs). */
export async function onLink(fn) {
  if (!IN_APP) return;
  if (isIOS()) {
    const take = async () => { for (const link of await call("asked") || []) fn(link); };
    await onNative("asked", take);
    await take();
  }
  const { getCurrent, onOpenUrl } = await import("@tauri-apps/plugin-deep-link");
  const first = await getCurrent().catch(() => null);
  if (first) first.forEach(fn);
  await onOpenUrl((urls) => urls.forEach(fn));
}

/** The text on the clipboard: `{ has, text }`. When there is some that Jot
 *  may not see, `text` is null. */
export async function readClipboard() {
  if (IN_APP && isIOS()) return await call("plugin:jot|clipboard") || { has: false, text: null };
  try {
    const text = IN_APP
      ? await (await import("@tauri-apps/plugin-clipboard-manager")).readText()
      : await navigator.clipboard.readText();
    return { has: !!text, text };
  } catch (e) {
    // The browser says when it was refused; the plugin only that there is no text.
    return { has: e?.name === "NotAllowedError", text: null };
  }
}

export async function copyText(text) {
  if (IN_APP) {
    const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
    return writeText(text);
  }
  return navigator.clipboard.writeText(text);
}
