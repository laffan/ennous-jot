/**
 * A line at the foot of the window that says what happened, with a way
 * back when there is one. Named as in Ennous, whose modules call it.
 */
let live = null;
let timer = null;

/**
 * @param {string} message
 * @param {"info" | "error" | "break"} [kind]
 * @param {{ action?: string, onAction?: () => void }} [options]
 */
export function showImportToast(message, kind = "info", { action, onAction } = {}) {
  clearTimeout(timer);
  live?.remove();
  const el = document.createElement("div");
  el.className = `jot-toast ui ui-float${kind === "error" ? " is-error" : ""}`;
  el.setAttribute("role", "status");
  el.append(Object.assign(document.createElement("span"), { textContent: message }));
  const close = () => {
    clearTimeout(timer);
    el.classList.add("is-leaving");
    setTimeout(() => el.remove(), 200);
    if (live === el) live = null;
  };
  if (action) {
    const btn = Object.assign(document.createElement("button"), { type: "button", textContent: action });
    btn.addEventListener("click", () => { close(); onAction?.(); });
    el.append(btn);
  }
  document.body.appendChild(el);
  live = el;
  timer = setTimeout(close, kind === "error" ? 5000 : action ? 4500 : 2200);
  return el;
}
