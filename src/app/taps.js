/**
 * What a modifier key does by itself, tapped three times: ⌘ lights the
 * Campfire Cursor and puts it out. The taps, their names and the setting
 * are Ennous's; of the things it has on them, Jot has this one.
 */
import { toggleCampfire } from "../campfire/campfire.js";
import { FIVE_TAP_SUFFIX, readTripleTaps } from "../ui/triple-tap-gestures.js";
import { installTripleTap } from "../ui/triple-tap.js";

export const TAPS = [["campfire", "Campfire Cursor"]];
const RUN = { campfire: toggleCampfire };

/** The gesture for `action`: "Meta", "Shift+Meta", "Alt*5", or "". */
export const tapFor = (settings, action) => readTripleTaps(settings)[action];

const isFive = (gesture) => gesture.endsWith(FIVE_TAP_SUFFIX);
const keysOf = (gesture) => (isFive(gesture) ? gesture.slice(0, -FIVE_TAP_SUFFIX.length) : gesture);

/** A gesture as a shortcut is written, each tap a key: "Meta+Meta+Meta". */
export function tapKeys(gesture) {
  if (!gesture) return "";
  const held = keysOf(gesture).split("+");
  const key = held.pop();
  return [...held, ...Array(isFive(gesture) ? 5 : 3).fill(key)].join("+");
}

export function installTaps(state) {
  const used = () => TAPS.map(([action]) => tapFor(state.settings, action));
  installTripleTap((gesture) => {
    const at = used().indexOf(gesture);
    if (at >= 0) RUN[TAPS[at][0]](state);
  }, { fives: () => used().filter(isFive).map(keysOf) });
}
