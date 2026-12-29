#!/usr/bin/env node
/**
 * Jot is made of Ennous's own files wherever it can be: the same editor
 * plugins, canvas engine, themes and controls, at the same paths under
 * src/, unedited. This keeps them that way.
 *
 *   npm run carry          copy them again from ../ennous (ENNOUS_DIR)
 *   npm run carry:check    is anything here edited, or behind Ennous?
 *
 * carry.json names what is wanted. Everything those files import comes
 * too, except where Jot has a file of its own at that path: it is Jot's
 * if it isn't in carry.lock.json, and the walk stops there. So an import
 * of something Jot leaves out (panes, desks, Zotero) lands in a small file
 * that says so, and the importing file needn't change.
 */
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ennous = resolve(process.env.ENNOUS_DIR || join(root, "../ennous"));
const lockPath = join(root, "carry.lock.json");
const manifest = JSON.parse(readFileSync(join(root, "carry.json"), "utf8"));
const lock = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, "utf8")) : { files: {} };

const isFile = (p) => existsSync(p) && statSync(p).isFile();
const hash = (p) => createHash("sha256").update(readFileSync(p)).digest("hex").slice(0, 16);

const IMPORTS = [
  /^\s*(?:import|export)\s[^;"']*?from\s+["'](\.[^"']+)["']/gm,
  /^\s*import\s+["'](\.[^"']+)["']/gm,
  /import\(\s*(?:\/\*.*?\*\/\s*)?["'](\.[^"']+)["']\s*\)/g,
  /new URL\(\s*["'](\.[^"']+)["']/g,
  /url\(\s*["']?(\.[^"')]+)["']?\s*\)/g,
  /^\s*@import\s+(?:url\()?["'](\.[^"']+)["']/gm,
];

/** The file an import names, as Ennous or Jot has it. */
function find(base, from, spec) {
  const path = normalize(join(dirname(from), spec.replace(/\?.*$/, "")));
  for (const tail of ["", ".ts", ".js", "/index.ts", "/index.js"]) {
    if (isFile(join(base, path + tail))) return path + tail;
  }
  return null;
}

function expand(want) {
  if (!want.endsWith("/*")) return [want];
  const dir = want.slice(0, -2);
  return readdirSync(join(ennous, dir)).map((f) => `${dir}/${f}`).filter((f) => isFile(join(ennous, f)));
}

function pull() {
  if (!existsSync(join(ennous, "src/main.js"))) {
    console.error(`No Ennous checkout at ${ennous}. Set ENNOUS_DIR.`);
    process.exit(1);
  }
  const mine = (path) => isFile(join(root, path)) && !(path in lock.files);
  const next = {};
  const missing = [];
  const queue = manifest.want.flatMap(expand);
  while (queue.length) {
    const path = queue.shift();
    if (path in next || mine(path)) continue;
    if (!isFile(join(ennous, path))) { missing.push(path); continue; }
    next[path] = hash(join(ennous, path));
    if (!/\.(js|ts|css)$/.test(path)) continue;
    const text = readFileSync(join(ennous, path), "utf8");
    for (const re of IMPORTS) {
      for (const [, spec] of text.matchAll(re)) {
        const own = find(root, path, spec);
        const found = own && mine(own) ? own : find(ennous, path, spec);
        if (found) queue.push(found);
        else missing.push(`${spec} (from ${path})`);
      }
    }
  }
  for (const [from, to] of Object.entries(manifest.as)) next[`${from} -> ${to}`] = hash(join(ennous, from));
  for (const path of Object.keys(lock.files)) {
    if (!(path in next) && !path.includes(" -> ")) rmSync(join(root, path), { force: true });
  }
  let bytes = 0;
  for (const key of Object.keys(next)) {
    const [from, to = from] = key.split(" -> ");
    mkdirSync(dirname(join(root, to)), { recursive: true });
    copyFileSync(join(ennous, from), join(root, to));
    bytes += statSync(join(ennous, from)).size;
  }
  const files = Object.fromEntries(Object.entries(next).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(lockPath, JSON.stringify({ files }, null, 1) + "\n");
  console.log(`${Object.keys(files).length} files (${Math.round(bytes / 1024)} KB) carried from ${ennous}`);
  if (missing.length) console.log(`Not found:\n  ${[...new Set(missing)].join("\n  ")}`);
}

function check() {
  const edited = [];
  const behind = [];
  const upstream = existsSync(join(ennous, "src/main.js"));
  for (const [key, was] of Object.entries(lock.files)) {
    const [from, to = from] = key.split(" -> ");
    if (!isFile(join(root, to)) || hash(join(root, to)) !== was) edited.push(to);
    if (upstream && (!isFile(join(ennous, from)) || hash(join(ennous, from)) !== was)) behind.push(from);
  }
  if (edited.length) {
    console.error(`Edited here, and the next \`npm run carry\` would undo it. Change it in Ennous, or take the\nfile out of carry.lock.json to make it Jot's own:\n  ${edited.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`${Object.keys(lock.files).length} carried files, none edited here.`);
  if (behind.length) console.log(`Changed in Ennous since (\`npm run carry\`):\n  ${behind.join("\n  ")}`);
}

(process.argv[2] === "check" ? check : pull)();
