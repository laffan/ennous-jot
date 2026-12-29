#!/usr/bin/env node
/**
 * Put what Jot needs into the Tauri-generated iOS project. `tauri ios
 * init` makes src-tauri/gen/apple afresh (it isn't committed), so this
 * runs after it, as part of `npm run ios:init`, and is safe to run again:
 *
 *   1. iCloud: Jot's own container, where its items live, and Ennous's,
 *      where they are sent (src-tauri/icloud). A free Apple ID can't sign
 *      for iCloud: `npm run ios:init -- --no-icloud` makes a project
 *      without it, whose items stay on the device.
 *   2. Shortcuts actions and the Control Center buttons (ios-shortcuts.mjs).
 *   3. The icon and the privacy manifest.
 *
 * With --check it changes nothing, and fails when it should be run again.
 *
 * The signing team chosen in Xcode is only in the generated project, so it
 * is read from there first and kept in the spec.
 */
import { execSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { addEntitlements, addInfoProperties, appTargetOf, readPlist } from "./ios-project.mjs";
import { addShortcuts, TARGET as CONTROLS } from "./ios-shortcuts.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const appleDir = resolve(root, "src-tauri/gen/apple");
const specPath = resolve(appleDir, "project.yml");
const withICloud = !process.argv.includes("--no-icloud");

function fail(msg) {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

if (!existsSync(specPath)) fail("There is no src-tauri/gen/apple/project.yml: run `npm run ios:init` first.");
const original = readFileSync(specPath, "utf8");
const app = appTargetOf(original);
if (!app) fail("Couldn't find the `<app>_iOS` target in project.yml.");

// Before a build. The project isn't in git, so pulling Jot doesn't bring
// what is new in it.
if (process.argv.includes("--check")) {
  if (!original.includes(`  ${CONTROLS}:\n`)) fail("This iOS project is from before Jot had Shortcuts actions and Control Center buttons. Run `npm run ios:setup`, then this again.");
  process.exit(0);
}

const catalog = resolve(appleDir, "Assets.xcassets/AppIcon.appiconset");
const icons = resolve(root, "src-tauri/icons/ios");
if (existsSync(catalog)) {
  for (const file of readdirSync(icons)) if (existsSync(resolve(catalog, file))) copyFileSync(resolve(icons, file), resolve(catalog, file));
} else console.warn(`No icons in ${catalog}: the app will have Tauri's.`);
copyFileSync(resolve(root, "src-tauri/appstore/PrivacyInfo.xcprivacy"), resolve(appleDir, app, "PrivacyInfo.xcprivacy"));

const appId = JSON.parse(readFileSync(resolve(root, "src-tauri/tauri.conf.json"), "utf8")).identifier;
const project = readdirSync(appleDir).find((f) => f.endsWith(".xcodeproj"));
const team = project && (readFileSync(resolve(appleDir, project, "project.pbxproj"), "utf8").match(/DEVELOPMENT_TEAM = "?([A-Z0-9]{10})"?;/) || [])[1];

try {
  let spec = original;
  if (withICloud) {
    const entitlements = readPlist(resolve(root, "src-tauri/icloud/Entitlements.plist"));
    const info = readPlist(resolve(root, "src-tauri/icloud/Info.plist"));
    if (!info.NSUbiquitousContainers) fail("Couldn't read src-tauri/icloud/Info.plist.");
    spec = addEntitlements(spec, entitlements, readPlist(resolve(appleDir, `${app}/${app}.entitlements`)));
    spec = addInfoProperties(spec, info);
  }
  if (team) {
    spec = spec.replace(/^.* # ennous-team\n/gm, "")
      .replace(/^      PRODUCT_BUNDLE_IDENTIFIER: .*\n/m, (line) => `${line}      DEVELOPMENT_TEAM: ${team} # ennous-team\n`);
  }
  spec = addShortcuts(spec, { appId, team });
  if (spec !== original) writeFileSync(specPath, spec);
} catch (e) { fail(e.message); }

// Not ios-project.mjs's regenerate: that one runs CocoaPods too, which
// fails on the Podfile Tauri writes, and Jot has no pods.
try {
  execSync("xcodegen generate", { cwd: appleDir, stdio: "inherit" });
} catch { fail("`xcodegen generate` failed. Is XcodeGen installed (brew install xcodegen)?"); }

console.log(withICloud
  ? `\n✓ ${app} is set up, with iCloud.\n  Now open it once in Xcode (npm run ios:open) and choose your team under Signing & Capabilities, for ${app} and for ${CONTROLS}. Both containers have to be ticked for ${app}.`
  : `\n✓ ${app} is set up without iCloud: items stay on the device.`);
