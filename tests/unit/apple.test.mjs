// The names two apps and four files have to agree on, and what
// `npm run ios:init` adds to the project Tauri generates.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { addEntitlements, addInfoProperties } from "../../scripts/ios-project.mjs";
import { addShortcuts } from "../../scripts/ios-shortcuts.mjs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const JOT = "iCloud.io.natelaffan.ennousjot", ENNOUS = "iCloud.io.natelaffan.ennouswriter";

test("the containers have one name each", () => {
  assert.equal(`iCloud.${JSON.parse(read("src-tauri/tauri.conf.json")).identifier}`, JOT);
  const rust = read("src-tauri/core/src/icloud.rs");
  assert.ok(rust.includes(`JOT: &str = "${JOT}"`) && rust.includes(`ENNOUS: &str = "${ENNOUS}"`));
  for (const name of [JOT, ENNOUS]) {
    assert.equal(read("src-tauri/icloud/Entitlements.plist").split(`<string>${name}</string>`).length - 1, 2);
    assert.ok(read("scripts/macos-build.sh").includes(name));
  }
  const info = read("src-tauri/icloud/Info.plist");
  assert.ok(info.includes(`<key>${JOT}</key>`) && !info.includes(ENNOUS));
});

test("Ennous has the same HANDOFF.md", { skip: !existsSync(new URL("../../../ennous/HANDOFF.md", import.meta.url)) }, () => {
  assert.equal(read("../ennous/HANDOFF.md"), read("HANDOFF.md"));
});

const SPEC = `targetTemplates:
  app:
    sources:
      - path: Sources
    settings:
      groups: [app]
targets:
  ennous-jot_iOS:
    sources:
      - path: Sources
    info:
      path: ennous-jot_iOS/Info.plist
      properties:
        CFBundleVersion: "0.1.0"
    entitlements:
      path: ennous-jot_iOS/ennous-jot_iOS.entitlements
    scheme: {}
    settings:
      base:
        ENABLE_BITCODE: false
      groups: [app]
    dependencies:
      - framework: libapp.a
        embed: false
`;
test("the iOS project gets iCloud once, however often it is set up", () => {
  const key = "com.apple.developer.ubiquity-container-identifiers";
  const once = addInfoProperties(addEntitlements(SPEC, { [key]: [JOT, ENNOUS] }, {}), { NSUbiquitousContainers: { [JOT]: {} } });
  assert.equal(addInfoProperties(addEntitlements(once, { [key]: [JOT, ENNOUS] }, {}), { NSUbiquitousContainers: { [JOT]: {} } }), once);
  assert.match(once, /CFBundleVersion/);
});

test("the iOS project gets the actions and the controls once", () => {
  const once = addShortcuts(SPEC, { appId: "io.natelaffan.ennousjot", team: "ABCDE12345" });
  assert.equal(addShortcuts(once, { appId: "io.natelaffan.ennousjot", team: "ABCDE12345" }), once);
  const [app, controls] = once.split("\ntargets:\n")[1].split("\n  JotControls:\n");
  for (const path of ["App", "Shared"]) assert.ok(app.includes(`- path: ../../../shortcuts/${path} `));
  assert.ok(app.includes("- target: JotControls") && app.includes("shortcuts/App/jot.h"));
  // The template above the targets is Tauri's own, and stays as it is.
  assert.ok(once.startsWith(SPEC.split("targets:\n  ")[0]));
  assert.match(controls, /PRODUCT_BUNDLE_IDENTIFIER: io\.natelaffan\.ennousjot\.controls/);
  assert.match(controls, /DEVELOPMENT_TEAM: ABCDE12345/);
  assert.ok(controls.includes('CFBundleVersion: "0.1.0"') && !controls.includes("shortcuts/App"));
});

test("the actions, the controls and the page mean the same links", () => {
  const swift = read("shortcuts/Shared/OpenJot.swift"), page = read("src/app/links.js");
  for (const [, what] of swift.matchAll(/"ennousjot:\/\/(\w+)"/g)) assert.ok(page.includes(`what === "${what}"`), what);
  assert.ok(read("src-tauri/src/shortcuts.rs").includes("ennousjot://open?id=") && page.includes('what === "open"'));
  // Every function in the header is there in Rust.
  for (const [, name] of read("shortcuts/App/jot.h").matchAll(/(jot_\w+)\(/g)) assert.ok(read("src-tauri/src/shortcuts.rs").includes(`extern "C" fn ${name}(`), name);
});
