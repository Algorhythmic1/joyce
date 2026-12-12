import { useState } from "react";
import { basename, dirname, displayName } from "../fs";

interface Props {
  root: string;
  path: string;
  save: "saving" | "saved" | "error";
  retry: () => void;
  reveal: (dir: string) => void;
  rename: (path: string, name: string) => void;
  children?: React.ReactNode;
}

export function DocumentBar({ root, path, save, retry, reveal, rename, children }: Props) {
  const [editing, edit] = useState(false);
  const name = displayName(basename(path));
  const folders = [dirname(path)];
  while (folders[0].length > root.length) folders.unshift(dirname(folders[0]));
  return (
    <div className={`document-bar ${save}`} data-tauri-drag-region>
      <div className="breadcrumbs">
        {folders.map(p => <button key={p} title={`Show ${p} in sidebar`} onClick={() => reveal(p)}>
          {basename(p) || "/"} <span aria-hidden="true">›</span>
        </button>)}
      </div>
      {editing ? <input className="rename-input" aria-label="Document name" autoFocus defaultValue={name}
        onFocus={e => e.target.select()}
        onKeyDown={e => {
          if (e.key === "Escape") { e.currentTarget.value = name; e.currentTarget.blur(); }
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        onBlur={e => { edit(false); if (e.target.value !== name) rename(path, e.target.value); }} />
        : <button className="document-title" title={`Rename ${name}`} onClick={() => edit(true)}>{name}</button>}
      <span role="status" className="save-state">
        {save === "error" ? <>Unsaved <button onClick={retry}>Retry</button></> : save === "saving" ? "Saving…" : "✓ Saved"}
      </span>
      {children}
    </div>
  );
}
