/**
 * What the app tests stand on: a dev server, a browser, a page with things
 * in its library, and a few hands. It needs Playwright with a Chromium (`npm i --no-save playwright && npx
 * playwright install chromium`, or JOT_PLAYWRIGHT_MODULE).
 */
/* global localStorage, __jot */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "vite";

const { chromium, devices } = createRequire(import.meta.url)(process.env.JOT_PLAYWRIGHT_MODULE || "playwright");
const only = process.argv[2];
const server = await createServer({ server: { port: 5199, strictPort: false }, logLevel: "error" });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch();

export const PHONE = { ...devices["iPhone 15 Pro"] };
delete PHONE.defaultBrowserType;

export const row = (id, kind, place, content, title = "") => [id, { id, kind, place, title, content, modified: Date.now() - 3600000 - Number(id.at(-1)) * 60000 }];
export const SEED = Object.fromEntries([
  row("aaaaaaa1", "doc", "pinned", "Pinned one\n\nWords"),
  row("aaaaaaa2", "doc", "inbox", "# A heading\n\nFirst line.\n\nLast line."),
  row("aaaaaaa3", "doc", "inbox", "Shopping\n\n- milk"),
  row("aaaaaaa4", "doc", "archive", "Old thing"),
  row("aaaaaaa5", "doc", "trash", "Thrown away"),
]);

export async function open(options = {}, { settings = {}, items = SEED } = {}) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 700 }, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.stack));
  page.on("console", (m) => { if (m.type() === "error") page.errors.push(m.text()); });
  await page.addInitScript(([seed, kept]) => {
    if (localStorage.getItem("jot.library")) return;
    localStorage.setItem("jot.library", JSON.stringify({ items: seed, images: {}, stores: { settings: kept, styles: {} }, sent: [] }));
  }, [items, Object.fromEntries(Object.entries(settings).map(([k, value]) => [k, value]))]);
  await page.goto(base);
  await page.waitForFunction(() => window.__jot?.state.runtime.ready);
  page.db = () => page.evaluate(() => JSON.parse(localStorage.getItem("jot.library")));
  page.kept = async () => {
    await page.evaluate(async () => { await __jot.session.save(); await __jot.session.settled(); });
    return page.db();
  };
  /** Another device wrote to the library. */
  page.elsewhere = (change) => page.evaluate(async (source) => {
    const { getLibrary } = await import("/src/app/library.js");
    (await getLibrary()).elsewhere(new Function("db", source));
    await new Promise((r) => { setTimeout(r, 400); });
    await __jot.session.settled();
  }, change);
  page.text = () => page.evaluate(() => __jot.editor.getContent());
  page.item = (id) => page.locator(`.jot-row[data-id="${id}"]`);
  return page;
}
export const newest = (db) => Object.values(db.items).filter((i) => !SEED[i.id]);
export const commandP = (page) => page.keyboard.press("Control+p");
export async function command(page, words) {
  await commandP(page);
  await page.keyboard.type(words);
  await page.keyboard.press("Enter");
}
export async function swipe(page, id, by) {
  const box = await page.item(id).boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const y = box.y + box.height / 2;
  const from = by < 0 ? box.x + box.width - 20 : box.x + 40;
  const send = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x == null ? [] : [{ x, y }] });
  await send("touchStart", from);
  for (let i = 1; i <= 8; i++) await send("touchMove", from + (by * i) / 8);
  await send("touchEnd");
  await page.waitForTimeout(500);
}

/** Two fingers on a trackpad: `by` in steps, and then the glide. */
export async function trackpad(page, id, by, { down = 0, glide = [] } = {}) {
  const box = await page.item(id).boundingBox();
  // From inside the page: over the wire, a busy machine leaves gaps between
  // them that say the fingers have left.
  await page.evaluate(async ({ x, y, steps }) => {
    for (const [deltaX, deltaY] of steps) {
      document.elementFromPoint(x, y).dispatchEvent(new WheelEvent("wheel", { deltaX, deltaY, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      await new Promise((r) => { setTimeout(r, 14); });
    }
  }, { x: Math.max(20, box.x + box.width / 2), y: box.y + box.height / 2, steps: [...Array.from({ length: 10 }, () => [-by / 10, down / 10]), ...glide.map((g) => [g, 0])] });
}

/** Run them, a few at a time: each has a page of its own. */
export async function runAll(tests) {
  let failed = 0;
  const chosen = Object.entries(tests).filter(([name]) => !only || name.includes(only));
  async function run([name, test]) {
    try {
      const page = await test();
      assert.deepEqual(page.errors, []);
      await page.context().close();
      console.log(`  ok  ${name}`);
    } catch (e) {
      failed++;
      console.log(`FAIL  ${name}\n${e.stack.split("\n").slice(0, 14).join("\n")}\n`);
    }
  }
  const queue = [...chosen];
  await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await run(queue.shift()); }));
  await browser.close();
  await server.close();
  console.log(failed ? `${failed} of ${chosen.length} failed` : `${chosen.length} passed`);
  process.exit(failed ? 1 : 0);
}
