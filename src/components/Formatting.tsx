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
      title={t.key ? t.name + " (" + t.key + ")" : t.name}
      onMouseDown={e => e.preventDefault()}
      onClick={() => { setMenu(null); if (view) t.run(view); }}>
      {t.icon}{full && <>{t.name}<small>{t.key}</small></>}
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
