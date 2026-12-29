/** Ennous's bundled styles. Here they are simply there: an edit to one is
 *  kept as a style of the same id, and undoing it brings the bundled one back. */
const files = import.meta.glob("../assets/style-presets/*.json", { eager: true });

export const builtInStyles = Object.entries(files).map(([path, mod]) => {
  const file = path.split("/").pop().replace(/\.json$/, "");
  const data = mod.default ?? mod;
  return { ...data, id: `preset_${file}`, name: data.name || file };
});

/** The styles in a file: one exported, a list, or bare. */
export function readStyleFile(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("That file isn't a style."); }
  const found = (Array.isArray(data) ? data : data?.styles || (data?.style ? [data.style] : [data]))
    .filter((s) => s && typeof s === "object" && !Array.isArray(s) && (s.name || s.lightColors || s.darkColors || s.fontFamily));
  if (!found.length) throw new Error("There are no styles in that file.");
  return found;
}

/** `styles` with these added, each under a name of its own. */
export function withImported(styles, found, now = Date.now()) {
  const names = new Set(styles.map((s) => s.name));
  const added = found.map((s, i) => {
    const base = s.name || "Imported style";
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
    names.add(name);
    const { order, _migrated, hidden, ...style } = s;
    return { ...style, id: `style_${now}_${i}`, name };
  });
  return { styles: [...styles, ...added], added };
}
