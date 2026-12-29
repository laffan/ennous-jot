#!/usr/bin/env node
/**
 * Build Jot and install it on an iPhone or iPad, over Wi-Fi or a cable:
 *
 *   npm run deploy:ios                      the only device there is
 *   npm run deploy:iphone                   the only iPhone (--family iPhone)
 *   npm run deploy:ios -- --device "Name"   by name or UDID, or all of them
 *   npm run deploy:ios -- --device all
 *   npm run deploy:ios -- --ipa path.ipa    one that is built already
 *
 * The device has to be paired in Xcode, unlocked, and registered with the
 * team the project signs with (npm run ios:open).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const APPLE = "src-tauri/gen/apple";

function run(tool, args, { show = false } = {}) {
  const r = spawnSync(tool, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: show ? "inherit" : "pipe" });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${tool} ${args[0]} failed (${r.signal ?? r.status})\n${[r.stdout, r.stderr].filter(Boolean).join("\n").trim()}`);
  return r.stdout;
}

const ipas = () => existsSync(join(APPLE, "build"))
  ? readdirSync(join(APPLE, "build"), { recursive: true }).filter((f) => f.endsWith(".ipa")).map((f) => join(APPLE, "build", f))
  : [];

function build() {
  if (!existsSync(APPLE)) throw new Error("There is no iOS project yet: run `npm run ios:init`.");
  run("node", ["scripts/ios-setup.mjs", "--check"]);
  const started = Date.now() - 1000;
  // Tauri's own export, for development: signed for the team's devices.
  run("npx", ["tauri", "ios", "build", "--export-method", "debugging"], { show: true });
  const fresh = ipas().filter((f) => statSync(f).mtimeMs >= started);
  if (fresh.length !== 1) throw new Error(`Expected one new .ipa in ${APPLE}/build and found ${fresh.length}. Name it with --ipa.`);
  return fresh[0];
}

/** Without its window scene, trackpad scrolling is sideways on an iPad. The
 *  project's own Info.plist can lose what src-tauri/Info.ios.plist says. */
function checkScene(app) {
  const info = JSON.parse(run("plutil", ["-convert", "json", "-o", "-", join(app, "Info.plist")]));
  const [scene] = info.UIApplicationSceneManifest?.UISceneConfigurations?.UIWindowSceneSessionRoleApplication ?? [];
  if (scene?.UISceneDelegateClassName !== "TaoSceneDelegate" || !info.UIApplicationSupportsIndirectInputEvents) {
    console.warn("! This build doesn't have the window scene from src-tauri/Info.ios.plist, so a trackpad will scroll sideways in landscape. `npm run ios:init` makes the project again.");
  }
}

/** What Shortcuts and Control Center look for in an app. */
function checkShortcuts(app) {
  for (const [path, what] of [["Metadata.appintents", "Shortcuts actions"], ["PlugIns/JotControls.appex", "Control Center buttons"]]) {
    if (!existsSync(join(app, path))) console.warn(`! This build has no ${what} (${path} is missing).`);
  }
}

function deploy({ device, family, ipa }, dir) {
  const families = ["iPhone", "iPad"].filter((f) => !family || f.toLowerCase() === family.toLowerCase());
  if (!families.length) throw new Error("--family is iPhone or iPad.");
  // The result goes to a file: Xcode's progress would be mixed into it.
  const devicectl = (args, timeout = 20) => {
    const out = join(dir, "result.json");
    rmSync(out, { force: true });
    run("xcrun", ["devicectl", ...args, "--timeout", String(timeout), "--json-output", out]);
    return JSON.parse(readFileSync(out, "utf8")).result;
  };

  const found = [];
  for (const d of devicectl(["list", "devices"]).devices) {
    // Xcode has changed what these are called.
    const hw = d.properties?.hardware ?? d.hardwareProperties;
    const link = d.properties?.connection ?? d.connectionProperties;
    const name = d.properties?.state?.name ?? d.deviceProperties?.name;
    if (!families.includes(hw?.productFamily ?? hw?.deviceType) || !hw.udid) continue;
    if ((hw.fidelity ?? hw.reality) !== "physical" || link?.pairingState !== "paired") continue;
    if ((link.state ?? link.tunnelState) === "unavailable") continue;
    found.push({ name: name || hw.productFamily, udid: hw.udid, id: d.identifier });
  }
  const is = (d) => [d.name, d.udid, d.id].some((v) => v?.toLowerCase() === device.toLowerCase());
  const chosen = !device || device === "all" ? found : found.filter(is);
  const list = found.map((d) => `  ${d.name}  --device ${d.udid}`).join("\n");
  if (!chosen.length) throw new Error(`No paired ${families.join(" or ")}${device ? ` called "${device}"` : ""} can be reached. Unlock it, and check Xcode → Window → Devices.\n${list}`);
  if (!device && chosen.length > 1) throw new Error(`There is more than one device. Choose with --device, or --device all.\n${list}`);

  const from = resolve(ipa ?? build());
  run("ditto", ["-x", "-k", from, dir]);
  const app = readdirSync(join(dir, "Payload")).find((f) => f.endsWith(".app"));
  if (!app) throw new Error(`There is no app in ${from}.`);
  checkScene(join(dir, "Payload", app));
  checkShortcuts(join(dir, "Payload", app));
  for (const { name, udid } of chosen) {
    console.log(`▸ Installing on ${name}…`);
    devicectl(["device", "install", "app", "--device", udid, join(dir, "Payload", app)], 180);
    console.log(`✓ ${name}`);
  }
}

const dir = mkdtempSync(join(tmpdir(), "jot-"));
try {
  const { values } = parseArgs({ options: { device: { type: "string" }, family: { type: "string" }, ipa: { type: "string" } } });
  deploy(values, dir);
} catch (e) {
  console.error(`✗ ${e.message}`);
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
