/** For the log lines Ennous's paste code writes. */
export function describeClipboard(data) {
  return data ? { types: [...(data.types || [])], files: data.files?.length ?? 0 } : null;
}
export function describeActiveElement() {
  const el = document.activeElement;
  return el ? `${el.tagName.toLowerCase()}.${el.className}` : "none";
}
