import { useEffect, useRef, useState } from "react";
import { displayName, type Entry } from "../fs";
import { SearchIcon } from "./icons";

export type Choice = { name: string; detail?: string; run: () => void };
const RECENT = "joyce:recent";
function recent(): string[] {
  try {
    const paths = JSON.parse(localStorage.getItem(RECENT) ?? "[]");
    return Array.isArray(paths) ? paths.filter(p => typeof p === "string") : [];
  } catch { return []; }
}
export function remember(path: string) {
  try { localStorage.setItem(RECENT, JSON.stringify([path, ...recent().filter(p => p !== path)].slice(0, 30))); }
  catch { /* History is optional when storage is full. */ }
}

export function fileChoices(root: string, tree: Entry[], open: (path: string) => void): Choice[] {
  const paths = recent();
  const files = (entries: Entry[]): Entry[] => entries.flatMap(e => [
    ...(!e.isDir ? [e] : []), ...files(e.children ?? []),
  ]);
  const rank = (e: Entry) => paths.includes(e.path) ? paths.indexOf(e.path) : Infinity;
  return files(tree).sort((a,b) => rank(a) - rank(b)).map(e => ({
    name: displayName(e.name),
    detail: (paths.includes(e.path) ? "Recent · " : "") + e.path.slice(root.length + 1),
    run: () => open(e.path),
  }));
}

export function Palette({ title, choices, close }: { title: string; choices: Choice[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, filter] = useState("");
  const [index, select] = useState(0);
  const results = choices.filter(c => query.trim().toLowerCase().split(/\s+/)
    .every(word => (c.name + " " + (c.detail ?? "")).toLowerCase().includes(word)));
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    dialog.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index, query]);
  const choose = (choice: Choice) => {
    dialog.current?.close();
    close();
    choice.run();
  };
  return (
    <dialog className="palette" aria-label={title} ref={dialog} onCancel={close}
      onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="palette-input">
        <SearchIcon />
        <input placeholder={title} aria-label={title} role="combobox" aria-expanded="true" aria-controls="choices"
          aria-activedescendant={results[index] ? "option-" + index : undefined}
          value={query} onChange={e => { filter(e.target.value); select(0); }}
          onKeyDown={e => {
            if (!results.length) return;
            if (e.key === "Enter" && results[index]) choose(results[index]);
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              select((index + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length);
            }
          }} />
        <button aria-label="Close search" onClick={close}>Esc</button>
      </div>
      <div id="choices" role="listbox" aria-label={title}>
        {results.map((c,i) => <button key={i} id={"option-" + i} role="option" tabIndex={-1}
          aria-selected={i === index} onClick={() => choose(c)}>
          <span>{c.name}</span><small>{c.detail}</small>
        </button>)}
        {!results.length && <p>No matches</p>}
      </div>
    </dialog>
  );
}
