/**
 * The app in a browser, over the library in localStorage: what writing,
 * filing, sending and syncing do to what is kept. `npm test` runs it.
 * It needs Playwright with a Chromium (`npm i --no-save playwright && npx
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

const PHONE = { ...devices["iPhone 15 Pro"] };
delete PHONE.defaultBrowserType;

const row = (id, kind, place, content, title = "") => [id, { id, kind, place, title, content, modified: Date.now() - 3600000 - Number(id.at(-1)) * 60000 }];
const SEED = Object.fromEntries([
  row("aaaaaaa1", "doc", "pinned", "Pinned one\n\nWords"),
  row("aaaaaaa2", "doc", "inbox", "# A heading\n\nFirst line.\n\nLast line."),
  row("aaaaaaa3", "doc", "inbox", "Shopping\n\n- milk"),
  row("aaaaaaa4", "doc", "archive", "Old thing"),
  row("aaaaaaa5", "doc", "trash", "Thrown away"),
]);

async function open(options = {}, { settings = {}, items = SEED } = {}) {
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
const newest = (db) => Object.values(db.items).filter((i) => !SEED[i.id]);
const commandP = (page) => page.keyboard.press("Control+p");
async function command(page, words) {
  await commandP(page);
  await page.keyboard.type(words);
  await page.keyboard.press("Enter");
}
async function swipe(page, id, by) {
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

const tests = {
  async "typing at once makes a doc, and an empty one is never kept"() {
    const page = await open();
    assert.equal(newest(await page.kept()).length, 0);
    await page.keyboard.type("An idea");
    let [made] = newest(await page.kept());
    assert.equal(made.content, "An idea");
    assert.equal(made.place, "inbox");
    await page.keyboard.press("Control+Alt+n");
    await page.evaluate(() => __jot.state.emit("new-doc"));
    await page.keyboard.type("Another");
    assert.equal(newest(await page.kept()).length, 2);
    // Emptied and left: in the Trash, with the words it had.
    await page.keyboard.press("Control+a");
    await page.keyboard.press("Backspace");
    await page.item("aaaaaaa3").click();
    const db = await page.kept();
    made = newest(db).find((i) => i.content === "Another");
    assert.equal(made.place, "trash");
    return page;
  },

  async "the last words are kept when another item is opened at once"() {
    const page = await open();
    await page.item("aaaaaaa3").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa3");
    await page.keyboard.press("Control+End");
    await page.keyboard.type("!");
    await page.item("aaaaaaa2").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
    const db = await page.kept();
    assert.equal(db.items.aaaaaaa3.content, "Shopping\n\n- milk!");
    assert.equal(db.items.aaaaaaa2.content, SEED.aaaaaaa2.content);
    // Undo belongs to each doc.
    await page.keyboard.press("Control+z");
    assert.equal(await page.text(), SEED.aaaaaaa2.content);
    return page;
  },

  async "opening and leaving changes nothing"() {
    const page = await open();
    for (const id of ["aaaaaaa1", "aaaaaaa2", "aaaaaaa3"]) {
      await page.item(id).click();
      await page.waitForFunction((open) => __jot.session.openId === open, id);
    }
    const db = await page.kept();
    for (const [id, was] of Object.entries(SEED)) assert.equal(db.items[id].modified, was.modified, id);
    return page;
  },

  async "an edit from another device is merged, or kept beside this one"() {
    const page = await open();
    await page.item("aaaaaaa2").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
    await page.elsewhere(`db.items.aaaaaaa2.content = "# A heading\\n\\nFirst line, longer.\\n\\nLast line."`);
    assert.match(await page.text(), /First line, longer/);
    // Two edits that don't touch.
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" Mine.");
    await page.elsewhere(`db.items.aaaaaaa2.content = "# A new heading\\n\\nFirst line, longer.\\n\\nLast line."`);
    let db = await page.kept();
    assert.equal(db.items.aaaaaaa2.content, "# A new heading\n\nFirst line, longer.\n\nLast line. Mine.");
    assert.equal(await page.text(), db.items.aaaaaaa2.content);
    // Two that do.
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" Again.");
    await page.elsewhere(`db.items.aaaaaaa2.content = "# A new heading\\n\\nFirst line, longer.\\n\\nLast line. Theirs."`);
    db = await page.kept();
    assert.match(db.items.aaaaaaa2.content, /Mine\. Again\.$/);
    assert.equal(newest(db).length, 1);
    assert.match(newest(db)[0].content, /Theirs\.$/);
    return page;
  },

  async "deleted on another device while it is open"() {
    const page = await open();
    await page.item("aaaaaaa3").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa3");
    await page.elsewhere("delete db.items.aaaaaaa3");
    assert.equal(await page.text(), "");
    await page.item("aaaaaaa2").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" Still writing.");
    await page.elsewhere("delete db.items.aaaaaaa2");
    const [made] = newest(await page.kept());
    assert.match(made.content, /Still writing\.$/);
    return page;
  },

  async "send to Ennous, and put back"() {
    const page = await open();
    await page.item("aaaaaaa2").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
    await commandP(page);
    await page.keyboard.type("send");
    await page.keyboard.press("Enter");
    await page.getByText("On MacBook Air").waitFor();
    await page.keyboard.type("gard");
    await page.keyboard.press("Enter");
    await page.getByText("Sent to").waitFor();
    let db = await page.kept();
    assert.equal(db.sent.length, 1);
    assert.equal(db.sent[0].desk.id, "Garden");
    assert.equal(db.sent[0].content, SEED.aaaaaaa2.content);
    assert.equal(db.items.aaaaaaa2.place, "archive");
    await page.getByRole("button", { name: "Put back" }).click();
    db = await page.kept();
    assert.equal(db.items.aaaaaaa2.place, "inbox");
    // The desk it went to is the first one asked about next time.
    await page.item("aaaaaaa3").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa3");
    await page.keyboard.press("Control+Shift+E");
    await page.getByText("Last used").waitFor();
    assert.match(await page.locator(".jot-palette-list button").first().innerText(), /Garden/);
    return page;
  },

  async "places: pin, archive, trash, and the trash is read-only"() {
    const page = await open();
    await page.item("aaaaaaa2").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
    await command(page, "pin");
    await page.getByText("Pinned", { exact: true }).first().waitFor();
    assert.equal((await page.kept()).items.aaaaaaa2.place, "pinned");
    await page.keyboard.press("Control+e");
    await page.waitForTimeout(200);
    assert.equal((await page.kept()).items.aaaaaaa2.place, "archive");
    await page.locator('#sidebar [data-value="trash"]').click();
    await page.item("aaaaaaa5").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa5");
    await page.locator(".cm-content").first().click();
    await page.keyboard.type("no");
    assert.equal(await page.text(), "Thrown away");
    await page.locator("#trash-note").getByRole("button").click();
    await page.waitForTimeout(300);
    assert.equal((await page.kept()).items.aaaaaaa5.place, "inbox");
    await page.locator(".cm-content").first().click();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" not");
    assert.equal((await page.kept()).items.aaaaaaa5.content, "Thrown away not");
    return page;
  },

  async "search finds what a row doesn't show"() {
    const page = await open();
    await page.keyboard.press("Control+Shift+F");
    await page.keyboard.type("last line");
    await page.waitForTimeout(400);
    assert.deepEqual(await page.locator(".jot-row").evaluateAll((rows) => rows.map((r) => r.dataset.id)), ["aaaaaaa2"]);
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
    return page;
  },

  async "swiping a row on a phone"() {
    const page = await open(PHONE);
    await page.tap('#bar [data-do="toggle-sidebar"]');
    await page.waitForTimeout(350);
    await swipe(page, "aaaaaaa3", -40);
    assert.equal((await page.db()).items.aaaaaaa3.place, "inbox");
    await swipe(page, "aaaaaaa3", -240);
    assert.equal((await page.db()).items.aaaaaaa3.place, "archive");
    await swipe(page, "aaaaaaa2", 240);
    assert.equal((await page.db()).items.aaaaaaa2.place, "pinned");
    await page.item("aaaaaaa2").tap();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2" && !__jot.shell.sidebarShown());
    return page;
  },

  async "press and hold on a phone"() {
    const page = await open(PHONE);
    await page.tap('#bar [data-do="toggle-sidebar"]');
    await page.waitForTimeout(350);
    const box = await page.item("aaaaaaa3").boundingBox();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 60, y: box.y + 20 }] });
    await page.waitForTimeout(700);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(100);
    await page.locator(".ui-menu, .ui-popover").getByText("Archive").tap();
    await page.waitForTimeout(300);
    assert.equal((await page.db()).items.aaaaaaa3.place, "archive");
    return page;
  },

  async "a notebook: drawn on, kept, read again, and in Ennous's format"() {
    const page = await open();
    await page.locator('#sidebar [data-do="new-notebook"]').click();
    await page.locator(".notebook-toolbar").waitFor();
    assert.equal(newest(await page.kept()).length, 0);
    const labels = await page.locator(".notebook-toolbar button").evaluateAll((all) => all.map((b) => b.getAttribute("aria-label")));
    assert.ok(!labels.some((l) => /split|grab|bookmark/i.test(l)), labels.join());
    assert.equal(labels.filter((l) => /brush|highlighter/i.test(l)).length, 2);
    await page.waitForTimeout(300);
    await page.mouse.move(450, 300);
    await page.mouse.down();
    await page.mouse.move(700, 420, { steps: 12 });
    await page.mouse.up();
    const [made] = newest(await page.kept());
    assert.equal(made.kind, "notebook");
    const body = JSON.parse(made.content);
    assert.equal(body.format, "ennousnote");
    assert.deepEqual(body.shapes.map((s) => s.type), ["draw"]);
    await page.item("aaaaaaa2").click();
    await page.waitForFunction(() => __jot.state.surface === "doc");
    await page.item(made.id).click();
    await page.waitForFunction(() => __jot.state.surface === "notebook");
    await page.waitForTimeout(500);
    await page.item("aaaaaaa2").click();
    await page.waitForFunction(() => __jot.state.surface === "doc");
    assert.equal((await page.kept()).items[made.id].modified, made.modified);
    return page;
  },

  async "writing modes"() {
    const page = await open();
    await page.item("aaaaaaa2").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
    await page.keyboard.press("Control+Shift+S");
    await page.locator(".zen-focus-overlay").waitFor();
    await page.keyboard.type("Zen. ");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !__jot.state.zenFocus);
    assert.match((await page.kept()).items.aaaaaaa2.content, /Zen\./);
    await command(page, "typewriter");
    assert.ok(await page.evaluate(() => __jot.state.typewriterMode));
    await command(page, "typewriter");
    await command(page, "ratchet");
    await page.keyboard.press("Enter");
    const before = await page.text();
    // The word in hand can be mended; what is behind it can't.
    for (let i = 0; i < 6; i++) await page.keyboard.press("Backspace");
    assert.equal(await page.text(), before);
    await command(page, "end ratchet");
    assert.ok(!(await page.evaluate(() => __jot.state.ratchetMode)));
    await command(page, "private");
    assert.ok(await page.evaluate(() => __jot.state.privateMode));
    return page;
  },

  async "settings: a style, a shortcut, and both on the next launch"() {
    const page = await open();
    await page.keyboard.press("Control+,");
    await page.locator('[data-tabs] [data-value="styles"]').click();
    await page.locator(".jot-style-cards .style-card").nth(1).click();
    const id = await page.evaluate(() => __jot.state.settings.activeStyleId);
    assert.ok(id);
    await page.locator("#style-font-size").evaluate((el) => { el.value = 27; el.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.waitForTimeout(200);
    await page.locator('[data-tabs] [data-value="shortcuts"]').click();
    await page.locator('[data-shortcut="shortcutPin"]').click();
    await page.keyboard.press("Control+Shift+K");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
    const db = await page.db();
    assert.equal(db.stores.styles[id].fontSize, 27);
    await page.reload();
    await page.waitForFunction(() => window.__jot?.state.runtime.ready);
    assert.equal(await page.evaluate(() => __jot.state.settings.activeStyleId), id);
    assert.equal(await page.evaluate((of) => __jot.state.settings.styles.find((s) => s.id === of).fontSize, id), 27);
    await page.item("aaaaaaa2").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
    await page.keyboard.press("Control+Shift+K");
    await page.waitForTimeout(200);
    assert.equal((await page.kept()).items.aaaaaaa2.place, "pinned");
    return page;
  },

  async "what it opens with"() {
    const last = await open({}, { settings: { onOpen: "last" } });
    await last.item("aaaaaaa2").click();
    await last.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
    await last.reload();
    await last.waitForFunction(() => window.__jot?.session.openId === "aaaaaaa2");
    const inbox = await open(PHONE, { settings: { onOpen: "inbox" } });
    assert.ok(await inbox.evaluate(() => __jot.shell.sidebarShown()));
    last.errors.push(...inbox.errors);
    await inbox.context().close();
    return last;
  },
};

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
// A few at a time: each has a page of its own.
const queue = [...chosen];
await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await run(queue.shift()); }));
await browser.close();
await server.close();
console.log(failed ? `${failed} of ${chosen.length} failed` : `${chosen.length} passed`);
process.exit(failed ? 1 : 0);
