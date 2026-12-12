import { useState } from "react";
import { allPaths, isTauri, join, storage, uniquePath } from "../fs";
import { initProject } from "../projects";
import icon from "../../assets/icon.svg";

async function start(root: string, sample: boolean) {
  const taken = allPaths(await storage.listTree(root));
  if (!sample) {
    const file = uniquePath(root, "Untitled", ".md", taken);
    await storage.createFile(file);
    return file;
  }
  const folder = uniquePath(root, "The Night Ferry", "", taken);
  await storage.createDir(folder);
  const sections = [
    ["Departure.md", "# Departure\n\nThe ferry left the island at midnight. From the upper deck I watched the village windows go out, one by one. Only the lighthouse stayed bright.\n\n## Try it yourself\n\nSelect a phrase to format it. Choose the word count below to set a goal, or open the idea canvas to sketch the next scene."],
    ["Arrival.md", "# Arrival\n\nBy dawn the sea was still. Someone on the pier was holding a sign with my name on it.\n\n> What happens next?\n\nTry dragging this section above Departure in the sidebar. Select the project name to read both sections together."],
  ];
  for (const [name, text] of sections) {
    await storage.createFile(join(folder, name));
    await storage.write(join(folder, name), text);
  }
  await initProject(folder, sections.map(([name]) => name));
  return join(folder, sections[0][0]);
}

export function Welcome({ open }: { open: (root: string, path?: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function choose(mode: "new" | "open" | "sample") {
    setBusy(true);
    setError("");
    try {
      const root = await storage.pickFolder();
      if (root) open(root, mode === "open" ? undefined : await start(root, mode === "sample"));
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  return (
    <main className="welcome" data-tauri-drag-region>
      <img src={icon} width="84" height="84" alt="" />
      <h1>Joyce</h1>
      <p>{isTauri ? "Choose where to keep your writing. Each document is a plain Markdown file in that folder." :
        "Browser demo · Writing is saved only in this browser. Images last until you reload. Use the desktop app to open a folder on your computer."}</p>
      <button className="primary" disabled={busy} onClick={() => choose("new")}>Start writing</button>
      <button className="secondary" disabled={busy} onClick={() => choose("open")}>{isTauri ? "Open existing folder" : "Open demo folder"}</button>
      <button className="link-button" disabled={busy} onClick={() => choose("sample")}>Explore a sample project</button>
      {error && <div role="alert">{error}</div>}
    </main>
  );
}
