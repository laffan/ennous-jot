/** Jot's own glyphs, drawn as Ennous's are (ui/icons.js): 24 px, 1.5 px ink. */
const icon = (paths) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

export const LIST = icon(`<path d="M4 7h16M4 12h16M4 17h10"/>`);
export const NEW_DOC = icon(`<path d="M12 5.5H7A1.5 1.5 0 0 0 5.5 7v10A1.5 1.5 0 0 0 7 18.5h10a1.5 1.5 0 0 0 1.5-1.5v-5"/><path d="m10.5 13.5.4-2.3 6.6-6.6a1.35 1.35 0 0 1 1.9 1.9l-6.6 6.6z"/>`);
export const NEW_NOTEBOOK = icon(`<path d="M4.5 16.5c2.2-5 4.4-8.500 6-7.700 2 1-3.500 7.400-1.300 8.400 2 .9 4.300-5 6-4.300 1.500.6-.8 3.900.6 4.400 1 .4 2.300-.6 3.700-2.300"/>`);
export const COMMAND = icon(`<circle cx="6" cy="12" r=".9" fill="currentColor"/><circle cx="12" cy="12" r=".9" fill="currentColor"/><circle cx="18" cy="12" r=".9" fill="currentColor"/>`);
export const PIN = icon(`<path d="M9 4.500h6l-.8 5.200 2.800 3.300H7l2.800-3.300zM12 13v6.500"/>`);
export const ARCHIVE = icon(`<path d="M4.500 5.500h15v3.500h-15zM6 9v9.500h12V9M10 12.500h4"/>`);
export const INBOX = icon(`<path d="M4.500 13.500 7 6h10l2.500 7.500v4.500h-15zM4.500 13.500H9c.3 1.600 1.400 2.500 3 2.500s2.700-.9 3-2.500h4.500"/>`);
export const TRASH = icon(`<path d="M5 7h14M9.500 7V4.500h5V7M7 7l.8 12.500h8.400L17 7M10.300 10.500v5.500M13.700 10.500v5.500"/>`);
export const SEND = icon(`<path d="M4.500 12h14M13 6.500l5.500 5.500-5.500 5.500"/>`);
export const SETTINGS = icon(`<path d="M4 8h9M19 8h1M4 16h1M11 16h9"/><circle cx="16" cy="8" r="2.500"/><circle cx="8" cy="16" r="2.500"/>`);
export const CLOUD_OFF = icon(`<path d="M8 17.500h9.500a3.500 3.500 0 0 0 .6-6.900A5.500 5.500 0 0 0 9 7.500M6.700 10.200a3.700 3.700 0 0 0 .8 7.300M4.500 4.500l15 15"/>`);

// The keyboard bar's.
export const CHECKBOX = icon(`<rect x="5" y="5" width="14" height="14" rx="2.500"/><path d="m8.500 12.200 2.400 2.400 4.800-5"/>`);
export const BULLETS = icon(`<path d="M10 7h10M10 12h10M10 17h10"/><path d="M5 7h.01M5 12h.01M5 17h.01" stroke-width="2.600"/>`);
export const HEADING = icon(`<path d="M7 5.500v13M17 5.500v13M7 12h10"/>`);
export const QUOTE = icon(`<path d="M5.500 6v12M10 8h9M10 12h9M10 16h6"/>`);
export const BOLD = icon(`<path d="M8 5.500h4.800a3.200 3.200 0 0 1 0 6.400H8zM8 11.900h5.600a3.300 3.300 0 0 1 0 6.600H8z"/>`);
export const ITALIC = icon(`<path d="M10.500 5.500h6M7.500 18.500h6M13.700 5.500l-3.400 13"/>`);
export const HIGHLIGHT = icon(`<path d="M5 19.500h14M8 15.500l1.200-4 6.300-6.300 3 3-6.300 6.300z"/>`);
export const INDENT = icon(`<path d="M4.500 5.500h15M11.500 10h8M11.500 14h8M4.500 18.500h15M5 9.800l2.800 2.200L5 14.200"/>`);
export const OUTDENT = icon(`<path d="M4.500 5.500h15M11.500 10h8M11.500 14h8M4.500 18.500h15M7.800 9.800 5 12l2.800 2.200"/>`);
export const UNDO = icon(`<path d="M8.500 5.500 4.500 9.500l4 4M5 9.500h9a5 5 0 0 1 0 10h-3"/>`);
export const REDO = icon(`<path d="m15.500 5.500 4 4-4 4M19 9.500h-9a5 5 0 0 0 0 10h3"/>`);
export const IMAGE = icon(`<rect x="4.500" y="5.500" width="15" height="13" rx="2"/><circle cx="9" cy="10" r="1.300"/><path d="m5 16.500 4-3.500 3 2.500 3.500-3.500 4 4"/>`);
export const HIDE_KEYBOARD = icon(`<rect x="4" y="4.500" width="16" height="9.500" rx="2"/><path d="M7.500 7.500h.01M10.500 7.500h.01M13.500 7.500h.01M16.500 7.500h.01M9 11h6M9.500 17.500l2.500 2.500 2.500-2.500"/>`);
