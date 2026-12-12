import { useEffect, useMemo, useRef, useState } from "react";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { EditorView } from "@codemirror/view";
import type { CompiledSection } from "../projects";
import type { Entry } from "../fs";

function documents(entries: Entry[]): string[] {
  return entries.flatMap(e => [...(e.isDir ? [] : [e.path]), ...documents(e.children ?? [])]);
}

function outline(text: string, sections?: CompiledSection[]) {
  const items = (sections ?? []).map(s => ({ pos: s.start, title: s.name, depth: s.depth, section: true }));
  markdownLanguage.parser.parse(text).iterate({
    enter(node) {
      const level = /^(?:ATX|Setext)Heading([1-6])$/.exec(node.name);
      if (!level) return;
      const title = text.slice(node.from, node.to).split("\n")[0].replace(/^#+\s*|\s+#+$/g, "");
      items.push({ pos: node.from, title, depth: Number(level[1]) - (sections ? 0 : 1), section: false });
    },
  });
  return items.sort((a,b) => a.pos - b.pos);
}

interface Props {
  project?: Entry;
  sections?: CompiledSection[];
  path: string;
  view: EditorView | null;
  edit: (path: string) => void;
  read: (path: string) => void;
}

export function ReadingControls({ project, path, view, sections, edit, read }: Props) {
  const [expanded, expand] = useState(false);
  const [current, setCurrent] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const files = useMemo(() => documents(project?.children ?? []), [project]);
  const chapters = useMemo(() => sections?.filter(s => !s.isPart), [sections]);
  const index = chapters ? current : files.indexOf(path);
  const items = useMemo(() => expanded && view ? outline(view.state.doc.toString(), sections) : [],
    [expanded, view, view?.state.doc, sections]);

  useEffect(() => {
    if (!view || !chapters?.length) return;
    const scroll = () => {
      const y = view.scrollDOM.scrollTop + 126;
      let i = 0;
      while (i + 1 < chapters.length && view.lineBlockAt(chapters[i + 1].start).top <= y) i++;
      setCurrent(i);
    };
    scroll();
    view.scrollDOM.addEventListener("scroll", scroll);
    return () => view.scrollDOM.removeEventListener("scroll", scroll);
  }, [view, chapters]);

  useEffect(() => {
    if (!expanded) return;
    const outside = (e: Event) => { if (!host.current?.contains(e.target as Node)) expand(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") expand(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [expanded]);

  function jump(pos: number) {
    expand(false);
    view?.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: "start", yMargin: 12 }) });
    if (!sections) view?.focus();
  }
  function step(i: number) {
    if (chapters?.[i]) { jump(chapters[i].start); setCurrent(i); }
    else if (files[i]) edit(files[i]);
  }

  return <div className="reading-controls" ref={host}>
    {project && <>
      <button aria-label="Previous section" disabled={index <= 0} onClick={() => step(index - 1)}>←</button>
      <button title={chapters?.[index] ? "Edit " + chapters[index].name : "Edit section"} aria-pressed={!sections} disabled={!files.length} onClick={() => sections && edit(files[index] ?? files[0])}>Edit</button>
      <button aria-pressed={!!sections} onClick={() => !sections && read(project.path)}>Read</button>
      <button aria-label="Next section" disabled={index < 0 || index >= files.length - 1} onClick={() => step(index + 1)}>→</button>
    </>}
    <button aria-expanded={expanded} onClick={() => expand(!expanded)}>Outline</button>
    {expanded && <nav aria-label="Outline" className="outline-menu">
      {items.length ? items.map((item,i) => <button key={i} style={{ paddingLeft: 10 + item.depth * 12 }}
        className={item.section ? "chapter" : ""} onClick={() => jump(item.pos)}>{item.title}</button>)
        : <p>Add a Markdown heading to start your outline.</p>}
    </nav>}
  </div>;
}
