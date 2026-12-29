/** Jot has no Midnight mode. Ennous's themes ask whether it is on. */
export const MIDNIGHT_COLORS = Object.freeze({});
export const isMidnightActive = () => false;
export const effectiveAppearanceSetting = (settings) => settings?.appearance || "auto";
