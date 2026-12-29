/** The colours and theme a style has in light or in dark. */
import { migrateStyle } from "./styles-panel-shared.js";

export function resolveStyleForAppearance(style, appearance) {
  const s = migrateStyle(style);
  let mode = appearance || "dark";
  if (mode === "auto") mode = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  return mode === "dark"
    ? { themeId: s.darkThemeId, colors: s.darkColors || {} }
    : { themeId: s.lightThemeId, colors: s.lightColors || {} };
}
