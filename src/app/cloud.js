/**
 * iCloud, or this device alone: what Settings says about it, the switch
 * between the two, and a refresh that shows what it would bring and asks.
 * The work is in src-tauri/src/session.rs and core/src/mirror.rs.
 */
import { showImportToast as toast } from "../editor/import-toast.js";
import { button, escAttr, row, switchBox } from "../ui/controls.js";
import { errorText, openDialog } from "../ui/dialog.js";
import { getLibrary } from "./library.js";
import { shortTime } from "./titles.js";

const things = (n) => (n === 1 ? "1 item" : `${n} items`);
const PLACES = { inbox: "the Inbox", pinned: "Pinned", archive: "the Archive", trash: "the Trash" };
/** What a refresh does to an item, in a few words. */
const DOES = {
  new: () => "New here",
  newer: () => "Newer",
  replaces: () => "Replaces yours",
  moves: (item) => `Moves to ${PLACES[item.place]}`,
  waiting: () => "Still on its way",
};

/**
 * @param {{ before: () => Promise<void>, note: (text: string) => void }} with_
 *   `before` writes what is waiting to be written; `note` is the line in
 *   the list's foot.
 */
export function createCloud(state, session, { before, note }) {
  const isOn = () => state.runtime.cloudOn !== false;
  const isReady = () => state.runtime.cloud === "ready";

  function rows() {
    const { cloud = "unsupported" } = state.runtime;
    if (cloud === "unsupported") return `<p class="ui-help">Not available in this build. What is here stays on this device.</p>`;
    const help = !isOn() ? `Off. What is here stays on this device.${isReady() ? " Turning it on adds it to what is in iCloud." : ""}`
      : isReady() ? "On."
        : "Waiting. Sign in to iCloud, and turn on iCloud Drive for Jot, to have what is here on all your devices. Until then it is kept on this one, and moves over when you do.";
    return row({ label: "Keep items in iCloud", for: "cloud-on", help: `<span id="cloud-says">${help}</span>`, control: switchBox("cloud-on", isOn()) })
      + (isReady() ? row({
        label: "Refresh from iCloud",
        help: isOn() ? "Fetches what is missing here, or older than what iCloud has." : "Replaces what is on this device with what is in iCloud. You see what changes first.",
        control: button("Refresh…", { attrs: { "data-cloud-refresh": true } }),
      }) : "");
  }

  /** "On" says only that the system gave us the folder. Whether what is in
   *  it has reached iCloud is asked of each file. */
  async function ask(page) {
    if (!isOn() || !isReady()) return;
    const { items, sent, unsent, trouble } = await (await getLibrary()).cloudStanding();
    const says = page.isConnected && page.querySelector("#cloud-says");
    if (!says || !isOn()) return;
    says.textContent = `On. ${
      unsent ? `${unsent} of ${things(items)} ${unsent === 1 ? "hasn't" : "haven't"} reached iCloud yet.${trouble ? ` iCloud says: “${trouble}”` : ""}`
        : sent < items ? "This build can't tell whether what is here has reached iCloud."
          : items ? `${items === 1 ? "The 1 item here is" : `All ${items} items are`} in iCloud.` : ""}`;
    if (unsent) setTimeout(() => void ask(page).catch(() => {}), 3000);
  }

  function mount(page) {
    const holder = page.querySelector("[data-cloud]");
    const draw = () => {
      holder.innerHTML = rows();
      ask(page).catch((e) => console.warn("[icloud]", e));
    };
    holder.addEventListener("change", (e) => { if (e.target.id === "cloud-on") void use(e.target.checked, holder).finally(draw); });
    holder.addEventListener("click", (e) => { const b = e.target.closest("[data-cloud-refresh]"); if (b) void look(b); });
    draw();
  }

  async function use(on, holder) {
    for (const el of holder.querySelectorAll("input, button")) el.disabled = true;
    holder.querySelector("#cloud-says").textContent = !isReady() ? "" : on ? "Bringing what is here to iCloud…" : "Copying what is in iCloud to this device…";
    try {
      await before();
      const { items, waiting } = await session.overhaul((lib) => lib.useCloud(on));
      state.runtime.cloudOn = on;
      say();
      // Signed out, the line under the switch says what is needed.
      if (on && !isReady()) return;
      if (on) toast(items ? `${things(items)} went to iCloud` : "iCloud is on");
      else toast(waiting ? `${things(items)} copied to this device. ${waiting} ${waiting === 1 ? "is" : "are"} still in iCloud.` : items ? `${things(items)} copied to this device` : "iCloud is off for this device");
    } catch (e) { toast(errorText(e), "error"); }
  }

  /** Find out what a refresh would bring, and show it. */
  async function look(b) {
    b.disabled = true;
    b.textContent = "Looking…";
    try {
      await before();
      await session.save();
      const found = await (await getLibrary()).cloudPreview();
      if (b.isConnected) offer(found);
    } catch (e) { toast(errorText(e), "error"); }
    b.disabled = false;
    b.textContent = "Refresh…";
  }

  function offer({ total, changes, settings }) {
    const on = isOn();
    const theirs = changes.filter((c) => c.what !== "here");
    const mine = changes.filter((c) => c.what === "here");
    const idle = !total || !(theirs.length || settings || (mine.length && !on));
    const text = (words) => `<p class="ui-dialog-text">${words}</p>`;
    const line = (name, tag) => `<li><b>${escAttr(name)}</b><span class="ui-help">${tag}</span></li>`;
    const list = (of, tag) => of.map(({ item, what }) => line(item.title, `${tag?.(item) ?? DOES[what](item)} · ${shortTime(item.modified)}`)).join("");
    const body = [];
    if (!total) body.push(text("There is nothing in iCloud."));
    else if (idle) body.push(text(`iCloud has ${things(total)}, the same as here.`));
    else if (theirs.length || settings) {
      body.push(text(`iCloud has ${things(total)}. This will be retrieved:`));
      body.push(`<ul class="jot-cloud-list">${list(theirs)}${settings ? line("Settings and styles", "Replaces yours") : ""}</ul>`);
      if (theirs.some((c) => c.what === "replaces")) body.push(text("Your version of what is replaced goes to the Trash."));
    } else body.push(text(`iCloud has ${things(total)}. All of them are here as they are there.`));
    if (mine.length && (on || !idle)) {
      body.push(text(on ? "These haven't reached iCloud yet, and stay as they are:" : "These are only on this device, and go to the Trash:"));
      body.push(`<ul class="jot-cloud-list">${list(mine, (item) => (item.kind === "notebook" ? "Notebook" : "Doc"))}</ul>`);
    }
    openDialog({
      title: "Refresh from iCloud", over: true, width: 440, body: body.join(""), cancelLabel: idle ? "Close" : "Cancel",
      buttons: idle ? [] : [{
        id: "ok", label: "Refresh", kind: "primary",
        run: async (busy) => {
          busy("Refreshing…");
          const { waiting } = await session.overhaul((lib) => lib.cloudRefresh());
          toast(waiting ? `${things(waiting)} ${waiting === 1 ? "is" : "are"} still on the way from iCloud` : "The same as iCloud now");
        },
      }],
    });
  }

  /** In the list's foot, only when iCloud is wanted and isn't there. */
  function say() { note(state.runtime.cloud === "off" && isOn() ? "iCloud is off" : ""); }

  return { html: () => `<div data-cloud></div>`, mount, say };
}
