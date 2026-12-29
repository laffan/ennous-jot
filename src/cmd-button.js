/** Ennous has an on-screen ⌘ key for touch. Jot's touch controls don't need one. */
export const isCmdHeld = (event) => !!(event && (event.metaKey || event.ctrlKey));
