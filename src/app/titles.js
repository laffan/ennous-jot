/**
 * A Doc's title and the line under it, as src-tauri/core/src/titles.rs
 * reads them. The list needs them while you type, before anything is saved.
 */
export function plain(line) {
  let s = line.trim();
  for (;;) {
    const before = s;
    s = s.replace(/^(?:- \[[ xX]\] |[-*+>] |#{1,6} )\s*/, "").trimStart();
    if (s === before) break;
  }
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt) => alt.trim() || "Image")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|~~|==|`|\*/g, "")
    .trim();
}

function clip(s, max) {
  const chars = [...s];
  if (chars.length <= max) return s;
  let cut = chars.slice(0, max).join("");
  const space = cut.lastIndexOf(" ");
  if (space > max / 2) cut = cut.slice(0, space);
  return `${cut.trimEnd()}…`;
}

export function docTitle(text) {
  let body = text;
  if (text.startsWith("---\n")) {
    const end = text.indexOf("\n---", 4);
    if (end > 0) body = text.slice(end + 4);
  }
  const lines = body.slice(0, 4000).split("\n").map(plain).filter((l) => /[\p{L}\p{N}]/u.test(l));
  return { title: clip(lines[0] || "", 80), excerpt: clip(lines.slice(1).join(" ").slice(0, 400), 160) };
}

/** "Now", "14:32", "Tue", "3 Mar", "3 Mar 2024", as the system writes them. */
export function shortTime(ms, now = Date.now()) {
  const d = new Date(ms);
  const today = new Date(now);
  const days = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate())
    - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  if (now - ms < 60000) return "Now";
  if (days <= 0) return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (days < 7) return d.toLocaleDateString([], { weekday: "short" });
  const year = d.getFullYear() === today.getFullYear() ? undefined : "numeric";
  return d.toLocaleDateString([], { day: "numeric", month: "short", year });
}

/** What a notebook is called until someone calls it something. */
export function notebookName(now = new Date()) {
  return now.toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).replace(/:/g, ".");
}
