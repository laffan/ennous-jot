/**
 * Links in a Doc: `[text](url)` reads as its text until the caret is in
 * it. ⌘-click opens one; on a touch screen a tap offers to open or edit it.
 */
import { Decoration, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import { RangeSetBuilder } from "@codemirror/state";
import { focusSentenceBounds } from "./focus-mode.js";
import { rectAnchor } from "../../ui/popover.js";
import { openMenu } from "../../ui/menu.js";
import { IN_APP } from "../../app/library.js";

const LINK_RE = /(?<!!)\[([^\]]+)\]\(([^)]+)\)/g;

export const hasModifier = (e) => e.metaKey || e.ctrlKey;

/** Only addresses that belong outside the app: a link into Ennous (a PDF
 *  bookmark, a section) is kept as text here and works once it is there. */
export async function openUrl(url) {
  const address = /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
  if (!/^(https?|mailto|tel|zotero|ennous[a-z-]*):/i.test(address)) return;
  if (!IN_APP) { window.open(address, "_blank", "noopener"); return; }
  const opener = await import("@tauri-apps/plugin-opener");
  await opener.openUrl(address).catch((e) => console.warn("[link]", e));
}

class LinkWidget extends WidgetType {
  constructor(text, url, dimmed) { super(); Object.assign(this, { text, url, dimmed }); }
  eq(o) { return this.text === o.text && this.url === o.url && this.dimmed === o.dimmed; }
  toDOM(view) {
    const span = document.createElement("span");
    span.className = `cm-link-rendered${this.dimmed ? " focus-mode-dim" : ""}`;
    span.textContent = this.text;
    span.title = this.url;
    // On the press, before the caret lands and this element is replaced.
    span.addEventListener("pointerdown", (e) => {
      if (!hasModifier(e)) return;
      e.preventDefault();
      e.stopPropagation();
      void openUrl(this.url);
    });
    if (window.matchMedia("(pointer: coarse)").matches) {
      span.addEventListener("touchend", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const pos = view.posAtDOM(span);
        openMenu(rectAnchor(span.getBoundingClientRect()), [
          { label: "Open link", onPick: () => openUrl(this.url) },
          { label: "Edit", onPick: () => { view.dispatch({ selection: { anchor: pos + 1 } }); view.focus(); } },
        ], { label: "Link", align: "center" });
      });
    }
    return span;
  }
  ignoreEvent() { return window.matchMedia("(pointer: coarse)").matches; }
}

function decorate(view, appState) {
  const builder = new RangeSetBuilder();
  const { doc, selection } = view.state;
  const lit = appState ? focusSentenceBounds(view, appState) : null;
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = doc.lineAt(pos);
      for (const m of line.text.matchAll(LINK_RE)) {
        const a = line.from + m.index;
        const b = a + m[0].length;
        if (m[1].startsWith("@")) continue; // a citation, as Ennous writes them
        if (selection.ranges.some((r) => r.from >= a && r.to <= b)) continue;
        builder.add(a, b, Decoration.replace({ widget: new LinkWidget(m[1], m[2], !!lit && (b <= lit.from || a >= lit.to)) }));
      }
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

export function createLinkDecoratorPlugin(appState) {
  return [
    ViewPlugin.fromClass(class {
      constructor(view) { this.focus = !!appState?.focusMode; this.decorations = decorate(view, appState); }
      update(u) {
        const focus = !!appState?.focusMode;
        if (focus !== this.focus || u.docChanged || u.viewportChanged || u.selectionSet) this.decorations = decorate(u.view, appState);
        this.focus = focus;
      }
    }, { decorations: (v) => v.decorations }),
    // With the caret in a link its markdown is showing, not the widget.
    EditorView.domEventHandlers({
      mousedown(e, view) {
        if (!hasModifier(e)) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos == null) return false;
        const line = view.state.doc.lineAt(pos);
        for (const m of line.text.matchAll(LINK_RE)) {
          const a = line.from + m.index;
          if (pos < a || pos > a + m[0].length) continue;
          e.preventDefault();
          void openUrl(m[2]);
          return true;
        }
        return false;
      },
    }),
  ];
}
