/**
 * The app in a browser, over the library in localStorage: what writing,
 * filing, sending and syncing do to what is kept. `npm test` runs it, and
 * `node tests/app.mjs "part of a name"` one of them.
 */
/* global localStorage, __jot */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { command, commandP, newest, open, PHONE, row, runAll, SEED, swipe, trackpad } from "./harness.mjs";

/** What is on the clipboard, for this page alone: the browser has one for
 *  every page. Null is one it may not see. */
const clipboard = (page, text) => page.evaluate((t) => {
  navigator.clipboard.readText = async () => {
    if (t === null) throw new DOMException("No.", "NotAllowedError");
    return t;
  };
}, text);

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

  async "search shows what it found, in the list and in the item"() {
    const long = `# Rivers\n\n${"Something else.\n\n".repeat(60)}The brown cow, the margin.\n\n${"More.\n\n".repeat(60)}A cow, brown.`;
    const text = (id, words, y) => ({ id, type: "text", text: words, position: { x: 1800, y }, fontSize: 16, color: "#000000", maxWidth: 160, layerId: "l1" });
    const canvas = JSON.stringify({ format: "ennousnote", version: 1, camera: { x: 0, y: 0, zoom: 1 }, layers: [{ id: "l1", name: "One", hidden: false, locked: false }], shapes: [text("a", "a brown cow", 100), text("b", "else", 1500), text("c", "Brown cow", 2400)] });
    const page = await open({}, { items: { ...SEED, ...Object.fromEntries([row("bbbbbbb1", "doc", "archive", long), row("bbbbbbb2", "notebook", "inbox", canvas, "Farm")]) } });
    const before = await page.db();
    const line = (id) => page.item(id).locator(".jot-row-line");
    const lit = () => page.locator(".cm-content .cm-find-match").allTextContents();
    const search = async (words) => {
      await page.keyboard.press("Control+Shift+F");
      await page.locator("#sidebar input").fill(words);
      await page.waitForTimeout(400);
    };
    await search("last line");
    assert.deepEqual(await page.locator(".jot-row").evaluateAll((rows) => rows.map((r) => r.dataset.id)), ["aaaaaaa2"]);
    assert.equal(await line("aaaaaaa2").innerHTML(), "<mark>Last line</mark>.");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
    assert.deepEqual(await lit(), ["Last line"]);

    // The phrase, when it is there in one piece; and into view.
    await search("brown cow");
    assert.deepEqual(await lit(), [], "this one has none of it");
    assert.equal(await line("bbbbbbb1").innerHTML(), "Archive · The <mark>brown cow</mark>, the margin.");
    await page.item("bbbbbbb1").click();
    await page.waitForFunction(() => __jot.session.openId === "bbbbbbb1");
    await page.waitForTimeout(100);
    assert.deepEqual(await lit(), ["brown cow"]);
    assert.ok(await page.locator(".cm-find-match").first().evaluate((el) => { const { top } = el.getBoundingClientRect(); return top > 150 && top < 550; }));
    // Its words, when it isn't; and pressed again, the next.
    await search("margin brown");
    assert.equal(await line("bbbbbbb1").innerHTML(), "Archive · The <mark>brown</mark> cow, the <mark>margin</mark>.");
    const caret = () => page.evaluate(() => { const { doc, selection: { main: { head } } } = __jot.editor.view.state; return doc.sliceString(head, head + 8); });
    await page.item("bbbbbbb1").click(); await page.waitForTimeout(50);
    assert.equal(await caret(), "margin.\n");
    await page.item("bbbbbbb1").click(); await page.waitForTimeout(50);
    assert.equal(await caret(), "brown.");
    // Writing puts it out, and so does the end of the search.
    await page.keyboard.type("x");
    assert.deepEqual(await lit(), []);
    await page.keyboard.press("Backspace");
    await search("brown");
    assert.notDeepEqual(await lit(), []);
    await page.locator("#sidebar .jot-search-clear").click();
    assert.deepEqual(await lit(), []);
    assert.equal(await page.locator(".jot-row mark").count(), 0);

    // On a canvas: a box over the words, gone when the page moves.
    await search("brown cow");
    assert.equal(await line("bbbbbbb2").innerHTML(), "a <mark>brown cow</mark>");
    await page.item("bbbbbbb2").click();
    await page.waitForFunction(() => __jot.session.openId === "bbbbbbb2");
    await page.waitForTimeout(300);
    const box = page.locator(".jot-nb-match.is-here");
    const seen = await box.boundingBox();
    assert.ok(seen && seen.x > 300 && seen.x < 900 && seen.y > 100 && seen.y < 600, JSON.stringify(seen));
    const camera = () => page.evaluate(() => __jot.session.canvas.state.camera.y);
    const first = await camera();
    await page.item("bbbbbbb2").click(); await page.waitForTimeout(200);
    assert.ok(await camera() < first - 1000, "on to the next");
    await page.mouse.move(600, 500);
    await page.mouse.wheel(0, 200); await page.waitForTimeout(200);
    assert.equal(await page.locator(".jot-nb-match").count(), 0);
    assert.deepEqual((await page.kept()).items, before.items, "looking changes nothing");
    return page;
  },

  async "iCloud off, a refresh that asks, and on again"() {
    const page = await open();
    await page.evaluate(() => {
      const db = JSON.parse(localStorage.getItem("jot.library"));
      localStorage.setItem("jot.cloud", JSON.stringify(db));
      localStorage.setItem("jot.library", JSON.stringify({ items: {}, images: {}, stores: { settings: {}, styles: {} }, sent: [] }));
    });
    await page.reload();
    await page.waitForFunction(() => window.__jot?.state.runtime.ready);
    const cloud = () => page.evaluate(() => JSON.parse(localStorage.getItem("jot.cloud")).items);
    const says = page.locator("#cloud-says");
    const wait = (words) => page.waitForFunction((w) => document.querySelector("#cloud-says")?.textContent.includes(w), words);
    await page.item("aaaaaaa2").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
    await page.keyboard.press("Control+,");
    await wait("All 5 items are in iCloud");
    // Off: a copy to go on with, and nothing taken from iCloud.
    const before = await cloud();
    await page.locator("#cloud-on").click();
    await wait("Off.");
    assert.deepEqual([(await page.db()).items, await cloud()], [before, before]);
    await page.keyboard.press("Escape");
    await page.evaluate(() => {
      const { view } = __jot.editor;
      view.dispatch({ changes: { from: view.state.doc.length, insert: "\n\nHere." }, userEvent: "input" });
    });
    await page.kept();
    assert.deepEqual(await cloud(), before, "written on this device alone");

    // Meanwhile, elsewhere.
    await page.evaluate(() => {
      const db = JSON.parse(localStorage.getItem("jot.cloud"));
      db.items.aaaaaaa2.content += "\n\nThere.";
      db.items.aaaaaaa3.place = "archive";
      db.items.ccccccc1 = { id: "ccccccc1", kind: "doc", place: "inbox", title: "", content: "From the phone", modified: Date.now() };
      localStorage.setItem("jot.cloud", JSON.stringify(db));
      const own = JSON.parse(localStorage.getItem("jot.library"));
      own.items.ccccccc2 = { id: "ccccccc2", kind: "doc", place: "inbox", title: "", content: "Only here", modified: Date.now() - 1000 };
      localStorage.setItem("jot.library", JSON.stringify(own));
    });
    await page.keyboard.press("Control+,");
    const refresh = page.locator("[data-cloud-refresh]");
    const offer = page.getByRole("dialog", { name: "Refresh from iCloud" });
    const rows = () => offer.locator("li").evaluateAll((all) => all.map((li) => [li.firstChild.textContent, li.lastChild.textContent.split(" · ")[0]]));
    const mine = await page.db();
    await refresh.click();
    await offer.waitFor();
    assert.deepEqual((await rows()).sort(), [["A heading", "Replaces yours"], ["From the phone", "New here"], ["Only here", "Doc"], ["Shopping", "Moves to the Archive"]]);
    await offer.getByRole("button", { name: "Cancel" }).click();
    assert.deepEqual(await page.db(), mine, "nothing until it is said");
    await refresh.click();
    await offer.getByRole("button", { name: "Refresh", exact: true }).click();
    await offer.waitFor({ state: "detached" });
    const { items } = await page.db();
    for (const [id, item] of Object.entries(await cloud())) assert.deepEqual(items[id], item);
    const trashed = Object.values(items).filter((i) => i.place === "trash").map((i) => i.content).sort();
    assert.deepEqual(trashed, ["# A heading\n\nFirst line.\n\nLast line.\n\nHere.", "Only here", "Thrown away"]);
    assert.ok((await page.text()).endsWith("There."), "the open one as well");
    await refresh.click();
    await offer.getByText("the same as here").waitFor();
    assert.equal(await offer.getByRole("button", { name: "Refresh", exact: true }).count(), 0);
    await offer.getByRole("button", { name: "Close" }).click();

    // It stays off until it is turned on.
    await page.reload();
    await page.waitForFunction(() => window.__jot?.state.runtime.ready);
    await page.keyboard.press("Control+,");
    assert.match(await says.textContent(), /^Off\./);
    await page.locator("#cloud-on").click();
    await wait("in iCloud.");
    assert.equal((await cloud()).ccccccc2.content, "Only here");
    assert.deepEqual((await page.db()).items, {});
    return page;
  },

  async "swiping a row on a phone"() {
    const page = await open(PHONE);
    await page.tap('#bar [data-do="toggle-sidebar"]');
    await page.waitForTimeout(350);
    const place = async (id) => { await page.waitForTimeout(350); return (await page.db()).items[id].place; };
    const options = page.locator(".jot-row-under > button");
    await swipe(page, "aaaaaaa3", -40);
    assert.equal(await place("aaaaaaa3"), "inbox");
    assert.equal(await options.count(), 0);
    // Further, and what there is to do stays; all the way, and it is done.
    await swipe(page, "aaaaaaa3", -110);
    assert.deepEqual(await options.allInnerTexts(), ["Archive", "Trash"]);
    // By the edge is the one a long swipe does.
    const [archive, trash] = await Promise.all([0, 1].map((i) => options.nth(i).boundingBox()));
    assert.ok(archive.x > trash.x);
    // A press elsewhere shuts it, and opens nothing: on another row, or on its own.
    for (const at of ["aaaaaaa2", "aaaaaaa3"]) {
      const { x, y } = await page.item(at).boundingBox();
      await page.touchscreen.tap(Math.max(x, 0) + 30, y + 20);
      await page.waitForTimeout(300);
      assert.equal(await options.count(), 0);
      assert.ok(await page.evaluate(() => __jot.shell.sidebarShown() && !__jot.session.openId));
      await swipe(page, "aaaaaaa3", -110);
      assert.equal(await options.count(), 2);
    }
    // The list is drawn again behind it only once it is shut.
    await page.evaluate(() => __jot.state.emit("items-changed"));
    assert.equal(await options.count(), 2);
    // Pulled back, it shuts.
    await swipe(page, "aaaaaaa3", 100);
    assert.equal(await options.count(), 0);
    assert.equal(await place("aaaaaaa3"), "inbox");
    await swipe(page, "aaaaaaa3", -110);
    await options.getByText("Trash").tap();
    assert.equal(await place("aaaaaaa3"), "trash");
    await swipe(page, "aaaaaaa1", -110);
    await options.getByText("Archive").tap();
    assert.equal(await place("aaaaaaa1"), "archive");
    await swipe(page, "aaaaaaa2", -240);
    assert.equal(await place("aaaaaaa2"), "archive");
    await page.evaluate(() => __jot.session.place("aaaaaaa2", "inbox"));
    await page.waitForTimeout(300);
    await swipe(page, "aaaaaaa2", 240);
    assert.equal((await page.db()).items.aaaaaaa2.place, "pinned");
    await page.item("aaaaaaa2").tap();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2" && !__jot.shell.sidebarShown());
    return page;
  },

  async "swiping a row on a trackpad"() {
    const page = await open();
    const place = async (id) => { await page.waitForTimeout(450); return (await page.db()).items[id].place; };
    // Short: shown while it lasts, and nothing comes of it.
    await trackpad(page, "aaaaaaa3", -40);
    assert.match(await page.locator(".jot-row-under").innerText(), /Archive/);
    assert.equal(await place("aaaaaaa3"), "inbox");
    assert.equal(await page.locator(".jot-row-under").count(), 0);
    // Out past the mark and back again.
    await trackpad(page, "aaaaaaa3", -240);
    await trackpad(page, "aaaaaaa3", 220);
    assert.equal(await place("aaaaaaa3"), "inbox");
    // Further, and it stays open; the coasting takes it no further.
    await trackpad(page, "aaaaaaa3", -100, { glide: Array.from({ length: 40 }, (_, i) => 9 * 0.95 ** i) });
    assert.equal(await place("aaaaaaa3"), "inbox");
    assert.equal(await page.locator(".jot-row-under > button").count(), 2);
    // A click on its row shuts it, and doesn't open the item.
    const shut = await page.item("aaaaaaa3").boundingBox();
    await page.mouse.click(shut.x + shut.width - 20, shut.y + 20);
    await page.waitForTimeout(300);
    assert.equal(await page.locator(".jot-row-under").count(), 0);
    assert.ok(await page.evaluate(() => !__jot.session.openId));
    // Down the list, however it wavers.
    await trackpad(page, "aaaaaaa3", -90, { down: 200 });
    assert.equal(await place("aaaaaaa3"), "inbox");
    await trackpad(page, "aaaaaaa3", -220);
    assert.equal(await place("aaaaaaa3"), "archive");
    // Done while it is still coasting, and the coasting takes no other row.
    await trackpad(page, "aaaaaaa2", 150, { glide: Array.from({ length: 40 }, (_, i) => -14 * 0.9 ** i) });
    assert.equal((await page.db()).items.aaaaaaa2.place, "pinned");
    assert.equal(await place("aaaaaaa1"), "pinned");
    assert.equal(await page.locator(".jot-row-under").count(), 0);
    // A click after one still opens the row.
    await page.item("aaaaaaa2").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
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
    assert.ok(!labels.some((l) => /split|grab|bookmark|layer/i.test(l)), labels.join());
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

  async "a layer that was hidden or locked in Ennous can be reached"() {
    const shape = (id, layerId) => ({ id, type: "text", text: id, position: { x: 100, y: 100 }, fontSize: 16, color: "#000000", maxWidth: 160, layerId });
    const content = JSON.stringify({ format: "ennousnote", version: 1, layers: [{ id: "l1", name: "One", hidden: true, locked: false }, { id: "l2", name: "Two", hidden: false, locked: true }], shapes: [shape("a", "l1"), shape("b", "l2")] });
    const page = await open({}, { items: { ...SEED, ...Object.fromEntries([row("bbbbbbb1", "notebook", "inbox", content, "Layers")]) } });
    await page.item("bbbbbbb1").click();
    await page.waitForFunction(() => __jot.session.canvas);
    assert.deepEqual(await page.evaluate(() => __jot.session.canvas.state.layers.map((l) => [l.id, l.hidden, l.locked])), [["l1", false, false], ["l2", false, false]]);
    assert.equal(JSON.parse((await page.kept()).items.bbbbbbb1.content).shapes.length, 2);
    return page;
  },

  async "a notebook is shared, the selection first"() {
    const text = (id, x) => ({ id, type: "text", text: id, position: { x, y: 300 }, fontSize: 16, color: "#000000", maxWidth: 160, layerId: "l1" });
    const content = JSON.stringify({ format: "ennousnote", version: 1, camera: { x: 0, y: 0, zoom: 1 }, layers: [{ id: "l1", name: "One", hidden: false, locked: false }], shapes: [text("left", 100), text("right", 400)] });
    const page = await open({}, { items: { ...SEED, ...Object.fromEntries([row("bbbbbbb1", "notebook", "inbox", content, "Two words")]) } });
    await page.item("bbbbbbb1").click();
    await page.waitForFunction(() => __jot.session.canvas);
    const areas = () => page.locator('[data-group="scope"] button:visible').evaluateAll((all) => all.map((b) => (b.getAttribute("aria-pressed") === "true" ? `[${b.textContent}]` : b.textContent)));
    await command(page, "export");
    await page.locator(".notebook-export").waitFor();
    assert.deepEqual(await areas(), ["[What's on screen]", "Everything"]);
    await page.keyboard.press("Escape");
    // With the page's own select tool, and through the palette.
    await page.keyboard.press("1");
    const box = await page.locator("#notebook-container").boundingBox();
    await page.mouse.click(box.x + 115, box.y + 310);
    assert.deepEqual(await page.evaluate(() => [...__jot.session.canvas.state.selectedIds]), ["left"]);
    await command(page, "export");
    await page.locator(".notebook-export").waitFor();
    assert.deepEqual(await areas(), ["[Selection]", "What's on screen", "Everything"]);
    await page.getByRole("button", { name: "Notebook", exact: true }).click();
    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export", exact: true }).click()]);
    assert.equal(file.suggestedFilename(), "Two words.ennousnote");
    const zip = await JSZip.loadAsync(readFileSync(await file.path()));
    assert.deepEqual(JSON.parse(await zip.file("data.json").async("string")).shapes.map((s) => s.id), ["left"]);
    // A picture, and a PDF.
    for (const [format, start] of [["PNG", "\x89PNG"], ["PDF", "%PDF"]]) {
      await command(page, "export");
      await page.getByRole("button", { name: format, exact: true }).click();
      const [got] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export", exact: true }).click()]);
      assert.equal(readFileSync(await got.path()).subarray(0, 4).toString("latin1"), start);
      await page.locator(".notebook-export").waitFor({ state: "detached" });
    }
    assert.deepEqual(JSON.parse((await page.kept()).items.bbbbbbb1.content).shapes, JSON.parse(content).shapes);
    return page;
  },

  async "Campfire Cursor, and its options in Settings"() {
    const page = await open();
    const fire = () => page.evaluate(() => ({ on: document.body.classList.contains("campfire-on"), at: document.querySelector("#editor-container .cm-content").style.getPropertyValue("--cf-vis"), reach: document.documentElement.style.getPropertyValue("--cf-range") }));
    await page.item("aaaaaaa2").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
    await command(page, "campfire");
    await page.waitForTimeout(400);
    assert.deepEqual(await fire(), { on: true, at: "1", reach: "4" });
    // It goes on burning in the next doc.
    await page.item("aaaaaaa3").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa3");
    await page.waitForTimeout(100);
    assert.equal((await fire()).at, "1");
    await page.keyboard.press("Control+,");
    await page.locator('[data-tabs] [data-value="editor"]').click();
    assert.ok(await page.locator("#fire-on").isChecked());
    await page.locator("#fire-range").fill("8");
    assert.equal((await fire()).reach, "8");
    await page.locator("#fire-on").click();
    await page.waitForTimeout(500);
    assert.ok(!(await fire()).on);
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".jot-settings").count(), 0);
    await page.waitForTimeout(700);
    assert.equal((await page.db()).stores.settings.campfire.range, 8);
    // The system's caret gives no light, and Settings says so.
    const phone = await open(PHONE);
    await phone.evaluate(() => __jot.state.emit("open-settings", "editor"));
    assert.ok(await phone.locator("#fire-on").isDisabled());
    page.errors.push(...phone.errors);
    await phone.context().close();
    return page;
  },

  async "three taps of a key, and whose they are"() {
    const page = await open();
    const lit = () => page.evaluate(() => !!__jot.state.runtime.campfire);
    const tap = async (key, times = 3) => { for (let i = 0; i < times; i++) await page.keyboard.press(key); await page.waitForTimeout(60); };
    await tap("Meta", 2);
    await page.keyboard.type("a");
    await tap("Meta", 1);
    assert.equal(await lit(), false, "a letter between them starts the count again");
    await page.waitForTimeout(500);
    await tap("Meta");
    assert.equal(await lit(), true);
    assert.equal(await page.text(), "a");
    await tap("Meta");
    assert.equal(await lit(), false);
    // The palette says so, and Settings can give it to another key.
    await commandP(page);
    await page.keyboard.type("campfire");
    assert.match(await page.locator('.jot-palette-list button').first().innerText(), /Campfire Cursor\s+(⌘|Win\+){3}/);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+,");
    await page.locator('[data-tabs] [data-value="shortcuts"]').click();
    await page.locator("#tap-campfire").selectOption("Shift*5");
    await page.keyboard.press("Escape");
    await tap("Meta");
    await tap("Shift");
    assert.equal(await lit(), false);
    await page.waitForTimeout(500);
    await tap("Shift", 5);
    assert.equal(await lit(), true);
    await page.waitForTimeout(700);
    assert.equal((await page.db()).stores.settings.tripleTaps.campfire, "Shift*5");
    await page.keyboard.press("Control+,");
    await page.locator('[data-tabs] [data-value="shortcuts"]').click();
    await page.getByRole("button", { name: "Put all shortcuts back" }).click();
    assert.equal(await page.locator("#tap-campfire").inputValue(), "Meta");
    return page;
  },

  async "each search starts empty, and lets go of the keyboard after"() {
    for (const how of [{}, PHONE]) {
      const page = await open(how);
      // What WebKit needs: the field is empty, and told so, before it goes.
      await page.evaluate(() => {
        window.__left = [];
        document.addEventListener("blur", (e) => { if (e.target.matches?.(".jot-palette input")) window.__left.push([e.target.value, e.target.isConnected]); }, true);
      });
      const field = page.locator(".jot-palette input");
      for (const end of ["Escape", "Control+p", "Enter"]) {
        await page.keyboard.press("Control+p");
        assert.equal(await field.inputValue(), "");
        assert.ok(await field.evaluate((f) => f === document.activeElement), "asked for with a key, it is ready for more");
        await page.keyboard.type("typewriter");
        await page.keyboard.press(end);
        assert.equal(await field.count(), 0);
      }
      assert.deepEqual(await page.evaluate(() => window.__left), [["", true], ["", true], ["", true]]);
      assert.ok(await page.evaluate(() => !!document.activeElement.closest("#editor-container")), "and the caret is back in the doc");
      // One step in.
      await page.keyboard.press("Control+p");
      await page.keyboard.type("style");
      await page.keyboard.press("Enter");
      assert.equal(await field.inputValue(), "");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      // And the list's.
      for (let i = 0; i < 2; i++) {
        await page.keyboard.press("Control+Shift+F");
        assert.equal(await page.locator("#sidebar input").inputValue(), "");
        await page.keyboard.type("milk");
        await page.waitForTimeout(300);
        await page.keyboard.press("Enter");
        await page.waitForFunction(() => __jot.session.openId === "aaaaaaa3");
      }
      if (how === PHONE) {
        // With a finger, no field has the caret, and nothing raises a keyboard.
        await page.tap('#bar [data-do="toggle-palette"]');
        assert.ok(await page.evaluate(() => document.activeElement.classList.contains("jot-palette")));
      }
      assert.deepEqual(page.errors, []);
      if (how === PHONE) return page;
      await page.context().close();
    }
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

  async "a style is previewed while it is pointed at, and only then"() {
    const page = await open({ colorScheme: "light" });
    await page.item("aaaaaaa2").click();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");
    const look = async () => {
      await page.waitForTimeout(250);
      return page.evaluate(() => ({ bg: getComputedStyle(document.documentElement).getPropertyValue("--bg"), font: getComputedStyle(document.querySelector("#editor-container .cm-content")).fontFamily }));
    };
    const chosen = () => page.evaluate(() => JSON.parse(localStorage.getItem("jot.settings") || "{}").globalStyleId ?? null);
    // With the campfire lit, which a style with the system's caret can't have.
    await page.evaluate(() => { __jot.state.settings.styles.forEach((s) => { s.cursorMode = "system"; s.blockCursor = false; }); });
    await command(page, "campfire");
    const plain = await look();
    const paper = page.locator(".jot-palette-list button", { hasText: "Typewriter Paper" });
    const toStyles = () => command(page, "style");
    await toStyles();
    await paper.hover();
    const papery = await look();
    assert.notEqual(papery.bg, plain.bg);
    assert.notEqual(papery.font, plain.font);
    assert.match(await page.locator(".jot-palette-list button", { hasText: "In use" }).innerText(), /^Default/);
    // On to a row that is no style, back a step, and away.
    await page.locator(".jot-palette-list button", { hasText: "Edit this style" }).hover();
    assert.deepEqual(await look(), plain);
    await page.keyboard.press("ArrowUp");
    assert.deepEqual(await look(), papery);
    await page.keyboard.press("Escape");
    assert.deepEqual(await look(), plain);
    await page.keyboard.press("Escape");
    await toStyles();
    await paper.hover();
    await look();
    await page.mouse.click(5, 690);
    assert.deepEqual(await look(), plain);
    assert.equal(await chosen(), null);
    assert.ok(await page.evaluate(() => __jot.state.runtime.campfire), "looking at a style puts no campfire out");
    // Settings: the same, and the form stays the chosen one's.
    await page.keyboard.press("Control+,");
    await page.locator('[data-tabs] [data-value="styles"]').click();
    const card = page.locator(".jot-style-cards .style-card", { hasText: "Typewriter Paper" });
    await card.hover();
    assert.deepEqual(await look(), papery);
    assert.equal(await page.locator(".jot-style-tools .ui-label").innerText(), "Default");
    await page.locator(".jot-style-tools .ui-label").hover();
    assert.deepEqual(await look(), plain);
    await card.hover();
    await look();
    await page.keyboard.press("Escape");
    assert.deepEqual(await look(), plain);
    assert.equal(await chosen(), null);
    // And chosen, it stays.
    await toStyles();
    await paper.click();
    assert.deepEqual(await look(), papery);
    assert.equal(await chosen(), "preset_typewriter-paper");
    return page;
  },

  async "settings: nothing is under the scrollbar"() {
    for (const how of [{}, PHONE]) {
      const page = await open(how);
      await page.evaluate(() => __jot.state.emit("open-settings"));
      for (const tab of ["general", "editor", "styles", "shortcuts"]) {
        await page.locator(`[data-tabs] [data-value="${tab}"]`).click();
        const rooms = await page.evaluate(() => [...document.querySelectorAll(".jot-settings .ui-row-control")].map((control) => {
          let scroller = control.parentElement;
          while (!/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
          return scroller.getBoundingClientRect().right - control.getBoundingClientRect().right;
        }));
        assert.ok(rooms.length && Math.min(...rooms) >= 16, `${tab}: ${Math.min(...rooms)}`);
      }
      if (how === PHONE) return page;
      await page.context().close();
    }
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

  async "links from Shortcuts, Control Center and other apps"() {
    const page = await open({}, { settings: { onOpen: "last", lastItemId: "aaaaaaa2" } });
    const come = (link) => page.evaluate((l) => __jot.come(l), link);
    const docs = async () => newest(await page.kept()).map((i) => i.content).sort();
    await page.waitForFunction(() => __jot.session.openId === "aaaaaaa2");

    // Text, whatever its line endings are.
    await come(`ennousjot://new?text=${encodeURIComponent("Call the plumber\r\nabout the sink")}`);
    await page.keyboard.type("!");
    assert.deepEqual(await docs(), ["Call the plumber\nabout the sink!"]);

    // The clipboard, over a dialog that was left open; and an empty one.
    await clipboard(page, "From the clipboard");
    await page.keyboard.press("Control+,");
    await page.locator(".ui-modal").waitFor();
    await come("ennousjot://clipboard");
    assert.equal(await page.locator(".ui-modal").count(), 0);
    assert.equal(await page.text(), "From the clipboard");
    await clipboard(page, " ");
    await come("ennousjot://clipboard");
    await page.getByText("There is no text on the clipboard.").waitFor();
    assert.equal(await page.text(), "From the clipboard");
    await clipboard(page, null);
    await come("ennousjot://clipboard");
    await page.getByText("Jot wasn’t allowed to read the clipboard.").waitFor();
    assert.equal((await docs()).length, 2);
    await clipboard(page, "And again");
    await command(page, "from clipboard");
    await page.waitForFunction(() => __jot.editor.getContent() === "And again");

    // A doc made by an action while no one was looking, opened by its link.
    await page.evaluate(() => {
      const db = JSON.parse(localStorage.getItem("jot.library"));
      db.items.bbbbbbb9 = { ...db.items.aaaaaaa2, id: "bbbbbbb9", content: "Made by a shortcut", modified: Date.now() };
      localStorage.setItem("jot.library", JSON.stringify(db));
    });
    await come("ennousjot://open?id=bbbbbbb9");
    assert.equal(await page.text(), "Made by a shortcut");
    await come("ennousjot://open?id=nothere1");
    await page.getByText("That item isn’t here any more.").waitFor();
    await come("https://example.com/new?text=no");
    assert.equal(await page.text(), "Made by a shortcut");
    return page;
  },

  async "coming back by a link isn't also starting something"() {
    const page = await open(PHONE, { settings: { newAfterMinutes: 0 } });
    const hide = (hidden) => page.evaluate((h) => {
      Object.defineProperty(document, "hidden", { configurable: true, value: h });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
    await clipboard(page, "Copied elsewhere");
    for (const order of ["link first", "page first"]) {
      await hide(true);
      if (order === "page first") await hide(false);
      await page.evaluate(() => __jot.come("ennousjot://clipboard"));
      if (order === "link first") await hide(false);
      await page.waitForTimeout(300);
      assert.equal(await page.text(), "Copied elsewhere", order);
    }
    assert.equal(newest(await page.kept()).length, 2);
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

await runAll(tests);
