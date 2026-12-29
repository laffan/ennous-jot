/** Ennous keeps a log to read on an iPad. Here it goes to the console. */
/* global console */
export function logActivity(source, level, message, detail) {
  if (level !== "warn" && level !== "error") return;
  console[level](`[${source}] ${message}`, detail ?? "");
}
