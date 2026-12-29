// The names two apps and four files have to agree on, and what
// `npm run ios:init` adds to the project Tauri generates.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { addEntitlements, addInfoProperties } from "../../scripts/ios-project.mjs";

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

const SPEC = `targets:
  ennous-jot_iOS:
    info:
      path: ennous-jot_iOS/Info.plist
      properties:
        CFBundleVersion: "0.1.0"
    entitlements:
      path: ennous-jot_iOS/ennous-jot_iOS.entitlements
    scheme: {}
`;
test("the iOS project gets iCloud once, however often it is set up", () => {
  const key = "com.apple.developer.ubiquity-container-identifiers";
  const once = addInfoProperties(addEntitlements(SPEC, { [key]: [JOT, ENNOUS] }, {}), { NSUbiquitousContainers: { [JOT]: {} } });
  assert.equal(addInfoProperties(addEntitlements(once, { [key]: [JOT, ENNOUS] }, {}), { NSUbiquitousContainers: { [JOT]: {} } }), once);
  assert.match(once, /CFBundleVersion/);
});
