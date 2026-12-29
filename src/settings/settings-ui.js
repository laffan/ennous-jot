/** What Ennous's modules ask its settings window for. */

/** iPadOS says it is a Mac; a Mac has no touch screen. */
export function isIOS() {
  if (/iPad|iPhone|iPod/.test(navigator.userAgent || "")) return true;
  return /Mac/i.test(navigator.platform || "") && navigator.maxTouchPoints > 0;
}

/** The device, not the window: a narrow iPad window is still an iPad's. */
export function isPhone() {
  return /iPhone|iPod/.test(navigator.userAgent || "");
}

export function applyAppearance(appearance) {
  const dark = appearance === "dark"
    || (appearance === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
}
