/**
 * Shortcuts and Control Center in the Tauri-generated iOS project:
 *
 *   - `shortcuts/App` and `shortcuts/Shared` are compiled into the app
 *     itself. Xcode collects an app's actions from its own target and not
 *     from the packages Tauri's plugins are.
 *   - `shortcuts/Controls` and `shortcuts/Shared` make JotControls, an
 *     extension with the buttons for Control Center. It needs iOS 18, and
 *     on an older system the app is there without it.
 *
 * Everything goes into the XcodeGen spec, marked, so that a later run
 * replaces it.
 */
import { appTargetOf } from "./ios-project.mjs";

export const TARGET = "JotControls";
const MARK = "# ennous-shortcuts";
const BEGIN = `${MARK} BEGIN: scripts/ios-shortcuts.mjs`;
const END = `${MARK} END`;
const FROM = "../../../shortcuts"; // src-tauri/gen/apple is where the spec is

/** @param {{ appId: string, team?: string }} options */
export function addShortcuts(spec, { appId, team }) {
  const clean = spec
    .replace(new RegExp(`^ *${BEGIN}\\n[\\s\\S]*?^ *${END}\\n`, "gm"), "")
    .replace(new RegExp(`^.* ${MARK}\\n`, "gm"), "");
  const app = appTargetOf(clean);
  const at = clean.indexOf(`\n  ${app}:`);
  let target = clean.slice(at);

  /** Lines after an entry of the app's own target. */
  function add(entry, lines) {
    if (!entry.test(target)) throw new Error(`Couldn't find ${entry} in ${app} in project.yml.`);
    target = target.replace(entry, (found) => found + lines.map((line) => `${line} ${MARK}\n`).join(""));
  }
  add(/^    sources:[ \t]*\n/m, [`      - path: ${FROM}/App`, `      - path: ${FROM}/Shared`]);
  add(/^    settings:[ \t]*\n      base:[ \t]*\n/m, [
    '        SWIFT_VERSION: "5.0"',
    `        SWIFT_OBJC_BRIDGING_HEADER: ${FROM}/App/jot.h`,
  ]);
  add(/^    dependencies:[ \t]*\n/m, [
    `      - target: ${TARGET}`,
    // Weak: the app also runs on systems from before there was one.
    "      - { sdk: AppIntents.framework, weak: true }",
  ]);

  // The versions have to be the app's.
  const version = (key) => (target.match(new RegExp(`^ *${key}: (.+)$`, "m")) || [])[1]?.trim() || '"1.0"';
  target = `${target.replace(/\s*$/, "\n")}  ${BEGIN}
  ${TARGET}:
    type: app-extension
    platform: iOS
    deploymentTarget: "18.0"
    sources:
      - path: ${FROM}/Controls
      - path: ${FROM}/Shared
    info:
      path: ${TARGET}/Info.plist
      properties:
        CFBundleDisplayName: Jot
        CFBundleShortVersionString: ${version("CFBundleShortVersionString")}
        CFBundleVersion: ${version("CFBundleVersion")}
        NSExtension:
          NSExtensionPointIdentifier: com.apple.widgetkit-extension
    settings:
      base:
        PRODUCT_NAME: ${TARGET}
        PRODUCT_BUNDLE_IDENTIFIER: ${appId}.controls
        TARGETED_DEVICE_FAMILY: "1,2"
        SWIFT_VERSION: "5.0"
        SWIFT_ACTIVE_COMPILATION_CONDITIONS: JOT_CONTROLS
        SKIP_INSTALL: true${team ? `\n        DEVELOPMENT_TEAM: ${team}` : ""}
    dependencies:
      - sdk: AppIntents.framework
      - sdk: SwiftUI.framework
      - sdk: WidgetKit.framework
  ${END}
`;
  return clean.slice(0, at) + target;
}
