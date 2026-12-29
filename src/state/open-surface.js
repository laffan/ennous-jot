/** Which surface is up. In Jot an item is open or none is, and a Doc's is the main editor. */
export const hasOpenFile = (state) => state.surface === "doc";
export const mainEditorHoldsDoc = (state) => state.surface === "doc";
