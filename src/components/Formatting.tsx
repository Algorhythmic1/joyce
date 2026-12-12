import { shortcut } from "../shortcuts";
import { useEffect, useRef, useState } from "react";
import { syntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import { insertLink, setHeading, toggleBullets, toggleInline, toggleNumbers, toggleQuote } from "../editor/commands";
import { insertImages } from "../editor/images";
import { BulletsIcon, Chevron, CodeIcon, LinkIcon, NumbersIcon, QuoteIcon, ImageIcon } from "./icons";

type Tool = { name: string; key: string; icon: React.ReactNode; run: (v: EditorView) => void; node?: string };
const inline: Tool[] = [
  { name: "Bold", key: "⌘B", icon: <b>B</b>, run: toggleInline("**"), node: "StrongEmphasis" },
  { name: "Italic", key: "⌘I", icon: <i>I</i>, run: toggleInline("*"), node: "Emphasis" },
  { name: "Strikethrough", key: "⇧⌘X", icon: <s>S</s>, run: toggleInline("~~"), node: "Strikethrough" },
];
const blocks: Tool[] = [0,1,2,3].map(n => ({
  name: n ? "Heading " + n : "Paragraph", key: "⌘" + n, icon: n ? "H" + n : "¶",
  run: setHeading(n), node: n ? "ATXHeading" + n : "Paragraph",
}));
const lists: Tool[] = [
  { name: "Bulleted list", key: "⇧⌘8", icon: <BulletsIcon />, run: toggleBullets, node: "BulletList" },
  { name: "Numbered list", key: "⇧⌘7", icon: <NumbersIcon />, run: toggleNumbers, node: "OrderedList" },
];
const quote: Tool = { name: "Quote", key: "⇧⌘9", icon: <QuoteIcon />, run: toggleQuote, node: "Blockquote" };
const link: Tool = { name: "Link", key: "⌘K", icon: <LinkIcon />, run: insertLink, node: "Link" };
const code: Tool = { name: "Inline code", key: "⌘E", icon: <CodeIcon />, run: toggleInline("`"), node: "InlineCode" };

export function Formatting({ view }: { view: EditorView | null }) {
  const [menu, setMenu] = useState<string | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const image: Tool = { name: "Insert image", key: "", icon: <ImageIcon />, run: () => file.current?.click() };
  useEffect(() => {
    if (!menu) return;
    const outside = (e: Event) => { if (!host.current?.contains(e.target as Node)) setMenu(null); };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setMenu(null); view?.focus(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [view, menu]);

  const active = new Set<string>();
  if (view) {
    const { from, to } = view.state.selection.main;
    const start = syntaxTree(view.state).resolveInner(from, 1);
    for (let n: typeof start | null = start; n; n = n.parent) {
      if (n.to >= to) active.add(n.name);
    }
  }
  const button = (t: Tool, full = false) => (
    <button key={t.name} className={full ? "format-item" : "icon-button"} disabled={!view}
      aria-label={t.name} aria-pressed={t.node ? active.has(t.node) : undefined}
      title={t.key ? t.name + " (" + shortcut(t.key) + ")" : t.name}
      onMouseDown={e => e.preventDefault()}
      onClick={() => { setMenu(null); if (view) t.run(view); }}>
      {t.icon}{full && <>{t.name}<small>{shortcut(t.key)}</small></>}
    </button>
  );
  const dropdown = (name: string, label: React.ReactNode, tools: Tool[]) => (
    <div className={"format-group " + name}>
      <button className="icon-button" disabled={!view} aria-label={name} title={name}
        aria-expanded={menu === name} onClick={() => setMenu(menu === name ? null : name)}>
        {label}{name !== "More" && <Chevron open />}
      </button>
      {menu === name && <div className="format-menu">{tools.map(t => button(t, true))}</div>}
    </div>
  );
  return (
    <div ref={host} className="format-tools" data-tauri-drag-region>
      {dropdown("Style", blocks.find(t => active.has(t.node!))?.name ?? "Paragraph", blocks)}
      <div className="tool-group">{inline.map(t => button(t))}</div>
      {dropdown("Lists", active.has("OrderedList") ? <NumbersIcon /> : "Lists", lists)}
      <div className="tool-group">{[quote, link, image].map(t => button(t))}</div>
      {dropdown("More", "•••", [code, ...inline, ...blocks, ...lists, quote, link, image])}
      <input hidden ref={file} type="file" accept="image/*" multiple onChange={e => {
        const files = Array.from(e.target.files ?? []).filter(f => f.type.startsWith("image/"));
        if (view && files.length) void insertImages(view, files, view.state.selection.main.head);
        e.target.value = "";
      }} />
    </div>
  );
}

/** Anchor to the first visible end of the selection, including backward selections. */
export function SelectionMenu({ view }: { view: EditorView }) {
  const host = useRef<HTMLDivElement>(null);
  const { from, to } = view.state.selection.main;
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let frame = 0;
    const place = () => {
      const bounds = view.scrollDOM.getBoundingClientRect();
      const a = view.coordsAtPos(from);
      const b = view.coordsAtPos(to);
      const top = Math.max(bounds.top + 4, 78);
      const anchor = [a, b].find(rect => rect && rect.bottom >= top && rect.top < bounds.bottom);
      if (!anchor || !view.hasFocus) { el.style.visibility = "hidden"; return; }
      const x = b && a && Math.abs(a.top - b.top) < 2 ? (a.left + b.right) / 2 : anchor.left;
      const y = anchor.top - el.offsetHeight - 8;
      const left = Math.max(bounds.left + 4, Math.min(x - el.offsetWidth / 2, bounds.right - el.offsetWidth - 4));
      el.style.left = left + "px";
      el.style.top = (y >= top ? y : anchor.bottom + 8) + "px";
      el.style.visibility = "visible";
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(view.scrollDOM);
    view.scrollDOM.addEventListener("scroll", schedule);
    view.contentDOM.addEventListener("focus", schedule);
    view.contentDOM.addEventListener("blur", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      view.scrollDOM.removeEventListener("scroll", schedule);
      view.contentDOM.removeEventListener("focus", schedule);
      view.contentDOM.removeEventListener("blur", schedule);
    };
  }, [view, from, to]);
  if (from === to) return null;
  return (
    <div className="selection-menu" ref={host} role="group" aria-label="Format selection">
      {[...inline, link, quote, ...blocks.slice(1)].map(t => (
        <button key={t.name} className="icon-button" title={t.name} aria-label={t.name}
          onMouseDown={e => e.preventDefault()} onClick={() => t.run(view)}>{t.icon}</button>
      ))}
    </div>
  );
}
