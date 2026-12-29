/**
 * Where a search's words are in a text: the same answer for the line in
 * the list, the open Doc and a notebook, so all of them light the same.
 */
import { escapeRegExp, escHtml, findMatchesIn, lineAndSnippet } from "../sidebar/find-panel-search.js";
import { plain } from "./titles.js";

const MOST = 2000;

/** `[{ from, to }]`: what was typed, as it was typed, or where it isn't
 *  there in one piece, each of its words. */
export function matchesIn(text, query) {
  const phrase = query.trim();
  const whole = findMatchesIn(text, phrase, {});
  if (whole.length) return whole.slice(0, MOST);
  const words = [...new Set(phrase.split(/\s+/).filter(Boolean))];
  if (words.length < 2) return [];
  // The longer first, or "in" would take the start of "inbox".
  const any = words.sort((a, b) => b.length - a.length).map(escapeRegExp).join("|");
  return findMatchesIn(text, any, { useRegex: true }).slice(0, MOST);
}

/** `text` as HTML with the matches marked. */
export function marked(text, query) {
  let at = 0;
  let html = "";
  for (const { from, to } of query ? matchesIn(text, query) : []) {
    html += `${escHtml(text.slice(at, from))}<mark>${escHtml(text.slice(from, to))}</mark>`;
    at = to;
  }
  return html + escHtml(text.slice(at));
}

/** The part of a line round its first match, marked; "" without one. */
export function snippet(line, query) {
  const [first] = matchesIn(line, query);
  if (!first) return "";
  const s = lineAndSnippet(line, first.from, first.to);
  return marked(s.leading + s.prefix + s.matchText + s.suffix + s.trailing, query);
}

/** The line a search is about, as `line_with` in core/src/titles.rs has it.
 *  For the library in a browser. */
export function lineAbout({ kind, content }, words) {
  let lines = [];
  if (kind === "doc") lines = content.split("\n").map(plain).filter(Boolean).slice(1);
  else try { lines = JSON.parse(content).shapes.flatMap((s) => (s.text || "").split("\n")).map(plain); } catch { /* no words */ }
  const score = (line) => {
    const low = line.toLowerCase();
    return low.includes(words.join(" ")) ? words.length + 1 : words.filter((w) => low.includes(w)).length;
  };
  return lines.reduce((best, line) => (score(line) > score(best) ? line : best), "");
}
