import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import { Palette, fileChoices, remember, type Choice } from "./components/Palette";
import { Chevron } from "./components/icons";
import { ReadingControls } from "./components/ReadingControls";
import { DocumentBar } from "./components/DocumentBar";
import { SelectionMenu } from "./components/Formatting";
import { Welcome } from "./components/Welcome";
import { Editor } from "./components/Editor";
import { Sidebar, type CreateKind } from "./components/Sidebar";
import { sectionMarks } from "./editor/sections";
import { SYNC_EVENT } from "./editor/setup";
import type { SectionIcon } from "./sectionIcons";
import {
  applyOrder, compileProject, descendantsOf, findEntry, initProject, insertIntoOrder, isOrdered, makeProject, placeInOrder, projectOf,
  removeFromOrder, renameInOrder, setSectionIcon, takeFromOrder, type Compiled, type Placement,
} from "./projects";
import { Toolbar, type Panel } from "./components/Toolbar";
import { PublishPanel } from "./components/PublishPanel";
import { forgetLinks, linkedImageRefs, moveLinks, retargetLocalImage } from "./integrations/github";
import { DocGoalPanel } from "./components/DocGoalPanel";
import { countChars, forgetDocGoals, goalState, moveDocGoals, useDocGoal } from "./docGoals";
import { SettingsPanel } from "./components/SettingsPanel";
import { ProgressPanel } from "./components/ProgressPanel";
import { startReminders } from "./reminders";
import { bindFolder, flushFolderState, reloadFolderState, toRel } from "./folderState";
import { flushCanvases, releaseCanvases, reloadCanvas } from "./canvas/sessions";
import { SyncPanel, statusText } from "./components/SyncPanel";
import { onRemoteChanges, useSync } from "./sync";
import { goalFor, periodTotal, recordWriting, useDays, useGoals, type Period } from "./stats";
import { ASSETS_DIR, allPaths, basename, dirname, displayName, isTauri, isWithin, join, slugify, storage, uniquePath, type Entry } from "./fs";
import { CANVAS_WIDTH, fontStack, loadSettings, saveSettings, type Settings } from "./settings";
import { Resizer } from "./components/Resizer";

const narrowScreen = matchMedia("(max-width: 740px)");
const ROOT_KEY = "joyce:root";
const LAST_KEY = "joyce:last-file";
const SAVE_DELAY = 400;
const TEXT_EXT = /\.(md|markdown|txt)$/i;
const CanvasWorkspace = lazy(() => import("./components/CanvasWorkspace"));

// Image Markdown and link URLs aren't words anyone wrote.
const countWords = (text: string) =>
  text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\]\([^)]*\)/g, "]")
    .match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu)?.length ?? 0;

/** Relative references to images in a document's assets folder. */
const IMAGE_REF = new RegExp(`!\\[[^\\]]*\\]\\(\\s*<?(${ASSETS_DIR}/[^)\\s>]+)>?`, "g");

const fileToBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const safeDecode = (s: string) => {
  try {
    return decodeURI(s);
  } catch {
    return s;
  }
};

let imageCounter = 0;

export default function App() {
  const [settings, setSettings] = useState(loadSettings);
  const [root, setRoot] = useState(() => localStorage.getItem(ROOT_KEY));
  const [tree, setTree] = useState<Entry[]>([]);
  // `id` identifies an editor session; it survives renames so the view isn't rebuilt.
  const [doc, setDoc] = useState<{ id: number; path: string; text: string } | null>(null);
  const nextId = useRef(0);
  // A project shown as one continuous, read-only document. Exclusive with `doc`.
  const [project, setProject] = useState<{ path: string; compiled: Compiled; version: number; startAt?: number } | null>(null);
  const [words, setWords] = useState(0);
  const [chars, setChars] = useState(0);
  const [, setSelection] = useState<EditorView["state"]["selection"]>();
  const [reader, setReader] = useState<EditorView | null>(null);
  const [view, setView] = useState<EditorView | null>(null);
  const [reveal, setReveal] = useState<{ path: string } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [palette, setPalette] = useState<"files" | "actions" | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [focused, setFocused] = useState(false);
  const [typing, setTyping] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [canvasOpen, setCanvasOpen] = useState(false);
  const [narrow, setNarrow] = useState(() => narrowScreen.matches);
  const [drawer, setDrawer] = useState(false);
  const showSidebar = narrow ? drawer : settings.sidebar;
  const [maximized, setCanvasMaximized] = useState(false);
  const canvasMaximized = canvasOpen && (maximized || narrow);
  useEffect(() => {
    const resize = () => { setNarrow(narrowScreen.matches); setDrawer(false); };
    narrowScreen.addEventListener("change", resize);
    return () => narrowScreen.removeEventListener("change", resize);
  }, []);
  useEffect(() => {
    if (narrow && drawer) document.querySelector<HTMLElement>(".sidebar .new-button")?.focus();
  }, [narrow, drawer]);
  const canvasMaximizedRef = useRef(false);
  const previousCanvas = useRef({ open: false, maximized: false });
  canvasMaximizedRef.current = canvasMaximized;

  const report = useCallback((e: unknown) => setToast(String(e)), []);
  const closeCanvas = useCallback(() => {
    void flushCanvases().catch(report);
    setCanvasOpen(false);
    setCanvasMaximized(false);
    setTyping(false);
  }, [report]);

  // --- Saving ---------------------------------------------------------------
  const pending = useRef<{ path: string; text: string } | null>(null);
  const saveTimer = useRef<number | undefined>(undefined);

  const [save, setSave] = useState<"saving" | "saved" | "error">("saved");
  const writing = useRef<Promise<boolean> | null>(null);
  // A switch, blur and timer may race. Keep the latest draft until its write succeeds.
  const flush = useCallback(async (): Promise<boolean> => {
    clearTimeout(saveTimer.current);
    while (pending.current) {
      if (!writing.current) {
        const draft = pending.current;
        setSave("saving");
        writing.current = storage.write(draft.path, draft.text).then(() => {
          if (pending.current === draft) {
            pending.current = null;
            setSave("saved");
          }
          return true;
        }).catch(error => {
          report(error);
          setSave("error");
          return false;
        }).finally(() => { writing.current = null; });
      }
      if (!await writing.current) return false;
    }
    return true;
  }, [report]);

  // Word count of the open document as of the last change, for measuring each edit.
  const lastCount = useRef(0);

  const onChange = (text: string, typed: boolean, fromSync = false) => {
    if (!doc) return;
    const count = countWords(text);
    if (typed) recordWriting(count - lastCount.current);
    lastCount.current = count;
    setWords(count);
    setChars(countChars(text));
    // Another computer's edit is already on disk; nothing to save.
    if (fromSync) return;
    setSave("saving");
    pending.current = { path: doc.path, text };
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(flush, SAVE_DELAY);
  };

  useEffect(() => {
    const onHide = () => void flush();
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!pending.current) return;
      void flush();
      if (!isTauri) event.preventDefault();
    };
    window.addEventListener("blur", onHide);
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("blur", onHide);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [flush]);

  useEffect(() => {
    if (!isTauri) return;
    let disposed = false;
    let off: (() => void) | undefined;
    void import("@tauri-apps/api/window").then(async ({ getCurrentWindow }) => {
      if (disposed) return;
      const window = getCurrentWindow();
      const unlisten = await window.onCloseRequested(async e => {
        e.preventDefault();
        try { if (!await flush()) return; await flushFolderState(); await flushCanvases(); await window.destroy(); }
        catch (error) { report(`Joyce is still open because saving failed: ${String(error)}`); }
      });
      if (disposed) unlisten(); else off = unlisten;
    }).catch(report);
    return () => { disposed = true; off?.(); };
  }, [flush, report]);

  // --- Files ----------------------------------------------------------------
  const refresh = useCallback(async () => {
    if (!root) return;
    try {
      setTree(applyOrder(await storage.listTree(root)));
    } catch (e) {
      report(e);
    }
  }, [root, report]);

  const openFile = useCallback(
    async (path: string) => {
      setCanvasMaximized(false);
      if (narrowScreen.matches) closeCanvas();
      if (!await flush()) return;
      try {
        const text = await storage.read(path);
        setTyping(false);
        setProject(null);
        setDoc({ id: ++nextId.current, path, text });
        lastCount.current = countWords(text);
        setWords(lastCount.current);
        setChars(countChars(text));
        remember(path);
        localStorage.setItem(LAST_KEY, path);
      } catch (e) {
        report(e);
      }
    },
    [closeCanvas, flush, report],
  );

  useEffect(() => {
    if (!root) return;
    storage.allowImages(root).catch(report);
    // Goals, stats and other app data that live in the writing folder.
    bindFolder(root).catch(report);
    refresh();
    const last = localStorage.getItem(LAST_KEY);
    if (last && isWithin(last, root)) openFile(last);
    // Pick up changes made outside the app whenever we come back to it.
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [root, refresh, openFile]);

  const pickFolder = async () => {
    const picked = await storage.pickFolder().catch(report);
    if (!picked || picked === root) return;
    if (!await flush()) return;
    try { await flushCanvases(); } catch (e) { report(e); return; }
    setCanvasOpen(false);
    setCanvasMaximized(false);
    setDoc(null);
    setProject(null);
    localStorage.setItem(ROOT_KEY, picked);
    setRoot(picked);
  };

  const create = async (kind: CreateKind, dir: string, placement?: Placement) => {
    if (!root || !await flush()) return;
    const taken = allPaths(tree);
    const ordered = isOrdered(tree, root, dir);
    const folderName = kind === "project" ? "Untitled Project" : ordered ? "New Part" : "New Folder";
    const path = kind === "file" ? uniquePath(dir, "Untitled", ".md", taken) : uniquePath(dir, folderName, "", taken);
    const firstSection = join(path, "Untitled.md");
    try {
      await (kind === "file" ? storage.createFile(path) : storage.createDir(path));
      if (kind === "project") {
        // A project starts with one section, ready to write in.
        await storage.createFile(firstSection);
        await initProject(path, [basename(firstSection)]);
      }
      const dirEntry = findEntry(tree, dir);
      if (ordered && dirEntry) {
        // New sections go after the one being edited, if it's in the same place.
        const where = placement ?? (doc && dirname(doc.path) === dir ? { after: basename(doc.path) } : "end");
        await placeInOrder(dirEntry, basename(path), where);
      }
      if (!showSidebar) toggleSidebar();
      setRenaming(path);
      await refresh();
      if (kind === "file") await openFile(path);
      if (kind === "project") await openFile(firstSection);
    } catch (e) {
      report(e);
    }
  };

  const rename = async (path: string, name: string | null) => {
    setRenaming(null);
    if (narrow) setDrawer(false);
    view?.focus();
    const entry = findEntry(tree, path);
    name = name?.trim() ?? "";
    if (!entry || !name) return;
    if (name.includes("/")) return report("Names can't contain “/”.");
    const ext = entry.isDir ? "" : (entry.name.match(TEXT_EXT)?.[0] ?? ".md");
    const to = join(dirname(path), entry.isDir || TEXT_EXT.test(name) ? name : name + ext);
    if (to === path) return;
    const parent = findEntry(tree, dirname(path));
    await relocate(path, to, async () => {
      if (parent) await renameInOrder(parent, basename(path), basename(to));
    });
  };

  /** Renames or moves a file or folder, keeping everything that points at it in step. */
  /** Moves one file or folder on disk and updates everything keyed by its path. */
  const renameOnDisk = async (path: string, to: string) => {
    // Boards inside save first, then reopen from their new place.
    await releaseCanvases(path);
    await storage.rename(path, to);
    moveLinks(path, to);
    moveDocGoals(path, to);
    if (doc && isWithin(doc.path, path)) {
      const moved = to + doc.path.slice(path.length);
      setDoc((d) => (d && d.path === doc.path ? { ...d, path: moved } : d));
      remember(moved);
      localStorage.setItem(LAST_KEY, moved);
    }
    if (project && isWithin(project.path, path)) {
      const moved = to + project.path.slice(path.length);
      setProject((p) => (p && p.path === project.path ? { ...p, path: moved } : p));
    }
  };

  const relocate = async (path: string, to: string, beforeRefresh?: () => Promise<void>): Promise<boolean> => {
    try {
      if (!await flush()) return false;
      await renameOnDisk(path, to);
      // Order bookkeeping happens before the sidebar redraws, so nothing jumps around.
      await beforeRefresh?.();
      await refresh();
      return true;
    } catch (e) {
      report(e);
      return false;
    }
  };

  /**
   * A document's images live in the assets folder beside it — pasted into the
   * text, or chosen as a hero — so when the document changes folders they go
   * with it and the links keep working.
   */
  const carryImages = async (from: string, to: string) => {
    const fromDir = dirname(from);
    const toDir = dirname(to);
    if (fromDir === toDir) return;
    const text = await storage.read(to);
    let updated = text;
    // Decoded path → how the Markdown writes it, if it does. A hero may be the only reference.
    const refs = new Map<string, string>();
    for (const raw of text.matchAll(IMAGE_REF)) refs.set(safeDecode(raw[1]), raw[1]);
    for (const local of linkedImageRefs(to)) {
      if (local.startsWith(`${ASSETS_DIR}/`) && !refs.has(local)) refs.set(local, local);
    }
    for (const [decoded, raw] of refs) {
      const name = decoded.slice(ASSETS_DIR.length + 1);
      const src = join(join(fromDir, ASSETS_DIR), name);
      // On a name clash in the destination, number the copy and update what points at it.
      for (let i = 1; i <= 50; i++) {
        const destName = i === 1 ? name : name.replace(/(\.[^.]+)?$/, `-${i}$1`);
        try {
          await storage.rename(src, join(join(toDir, ASSETS_DIR), destName));
          if (destName !== name) {
            updated = updated.split(`(${raw})`).join(`(${ASSETS_DIR}/${encodeURI(destName)})`);
            retargetLocalImage(to, `${ASSETS_DIR}/${name}`, `${ASSETS_DIR}/${destName}`);
          }
          break;
        } catch (e) {
          // Anything but a clash (usually: the image is already gone) means leave it be.
          if (!String(e).includes("already exists")) break;
        }
      }
    }
    if (updated !== text) {
      await storage.write(to, updated);
      if (doc?.path === from) await openFile(to);
    }
  };

  const saveImage = async (file: File): Promise<string | null> => {
    if (!doc) return null;
    const ext = (file.type.split("/")[1] ?? "png").replace("jpeg", "jpg").replace("svg+xml", "svg");
    const base = slugify(displayName(basename(doc.path))) || "image";
    const name = `${base}-${Date.now().toString(36)}${(imageCounter++ % 36).toString(36)}.${ext}`;
    try {
      await storage.writeImage(join(join(dirname(doc.path), ASSETS_DIR), name), await fileToBase64(file));
      return `${ASSETS_DIR}/${name}`;
    } catch (e) {
      report(e);
      return null;
    }
  };

  const move = async (path: string, destDir: string, placement?: Placement) => {
    if (!root) return;
    const name = basename(path);
    const srcDir = dirname(path);
    const srcEntry = findEntry(tree, srcDir);
    const destEntry = findEntry(tree, destDir);
    const destOrdered = isOrdered(tree, root, destDir);

    // Restructuring within a project only changes its outline, not any files.
    if (srcDir === destDir) {
      if (!destOrdered || !destEntry || !placement) return;
      try {
        await placeInOrder(destEntry, name, placement);
        await refresh();
      } catch (e) {
        report(e);
      }
      return;
    }

    if (isWithin(destDir, path)) return;
    // A section travels with its sub-sections.
    const srcOrdered = !!srcEntry && isOrdered(tree, root, srcDir);
    const family = [name, ...(srcOrdered ? descendantsOf(srcEntry!, name) : [])];
    const taken = allPaths(tree);
    const clash = family.find((n) => taken.has(join(destDir, n)));
    if (clash) return report(`“${displayName(clash)}” is already in “${basename(destDir)}”.`);

    try {
      if (!await flush()) return;
      const node = srcOrdered ? await takeFromOrder(srcEntry!, name) : undefined;
      for (const n of family) await renameOnDisk(join(srcDir, n), join(destDir, n));
      if (destEntry && destOrdered) await insertIntoOrder(destEntry, node ?? { name, children: [] }, placement ?? "end");
      await refresh();
      for (const n of family) {
        if (!findEntry(tree, join(srcDir, n))?.isDir) await carryImages(join(srcDir, n), join(destDir, n)).catch(report);
      }
    } catch (e) {
      report(e);
      await refresh();
    }
  };

  const setIcon = async (path: string, icon: SectionIcon | null) => {
    const parent = findEntry(tree, dirname(path));
    if (!parent) return;
    try {
      await setSectionIcon(parent, basename(path), icon);
      await refresh();
    } catch (e) {
      report(e);
    }
  };

  const setProjectFlag = async (path: string, flag: boolean) => {
    const entry = findEntry(tree, path);
    if (!entry) return;
    try {
      await makeProject(entry, flag);
      if (!flag && project?.path === path) setProject(null);
      await refresh();
    } catch (e) {
      report(e);
    }
  };

  // --- Projects as one document ----------------------------------------------
  const projectVersion = useRef(0);

  const openProject = useCallback(
    async (path: string, section?: string) => {
      const entry = findEntry(tree, path);
      if (!entry) return;
      if (!await flush()) return;
      try {
        const compiled = await compileProject(entry);
        setDoc(null);
        const startAt = compiled.sections.find(s => s.path === section)?.start;
        setProject({ path, compiled, version: ++projectVersion.current, startAt });
      } catch (e) {
        report(e);
      }
    },
    [tree, flush, report],
  );

  // Keep the continuous view current as sections are added, reordered or edited elsewhere.
  const projectPath = project?.path;
  useEffect(() => {
    if (projectPath) openProject(projectPath);
    // Only the tree changing should trigger this; openProject changes with it.
  }, [tree]);

  const trash = async (path: string) => {
    try {
      if (!await flush()) return;
      await releaseCanvases(path);
      await storage.trash(path);
      forgetLinks(path);
      forgetDocGoals(path);
      if (doc && isWithin(doc.path, path)) {
        setDoc(null);
        localStorage.removeItem(LAST_KEY);
      }
      if (project && isWithin(project.path, path)) setProject(null);
      const parent = findEntry(tree, dirname(path));
      if (parent) await removeFromOrder(parent, basename(path));
      await refresh();
    } catch (e) {
      report(e);
    }
  };

  // --- Sync -------------------------------------------------------------------
  const sync = useSync();
  // Latest values for the long-lived listener below.
  const latest = useRef({ doc, view, tree, refresh, flush, root });
  latest.current = { doc, view, tree, refresh, flush, root };

  useEffect(
    () =>
      onRemoteChanges(async (paths) => {
        const { doc, view, tree, refresh, flush, root } = latest.current;
        if (root) reloadCanvas(root, paths);
        await refresh();
        if (paths.some((p) => p.startsWith(".joyce/"))) await reloadFolderState();
        const rel = doc && toRel(doc.path);
        if (!doc || !rel || !paths.includes(rel)) return;
        const text = await storage.read(doc.path).catch(() => null);
        if (text === null) return;
        if (pending.current?.path === doc.path) {
          // Typing here hasn't been saved yet, and a change arrived from elsewhere:
          // keep theirs beside this document, then save ours as the newest.
          const ext = basename(doc.path).match(TEXT_EXT)?.[0] ?? ".md";
          const copy = uniquePath(dirname(doc.path), `${displayName(basename(doc.path))} (from another computer)`, ext, allPaths(tree));
          await storage.write(copy, text);
          if (!await flush()) return;
          await refresh();
          return;
        }
        if (!view || view.state.doc.toString() === text) return;
        // Show the other computer's version in place, keeping the cursor about where it was.
        const head = Math.min(view.state.selection.main.head, text.length);
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: text },
          selection: { anchor: head },
          userEvent: SYNC_EVENT,
        });
      }),
    [],
  );

  // --- Settings & chrome ----------------------------------------------------
  const updateSettings = (patch: Partial<Settings>) =>
    setSettings((s) => {
      const next = { ...s, ...patch };
      saveSettings(next);
      return next;
    });

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  useEffect(() => {
    if (!panel) return;
    const close = () => setPanel(null);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [panel]);

  const toggleFocus = useCallback(() => {
    setPanel(null);
    setTyping(false);
    setFocused(value => !value);
    view?.focus();
  }, [view]);

  const createRef = useRef(create);
  createRef.current = create;
  const toggleSidebar = () => narrow ? setDrawer(!drawer) : updateSettings({ sidebar: !settings.sidebar });
  const toggleSidebarRef = useRef(toggleSidebar);
  toggleSidebarRef.current = toggleSidebar;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setTyping(false);
        if (!panel && !palette) {
          setFocused(false);
          if (!renaming && !(e.target as Element)?.closest?.(".sidebar-menu, .icon-picker")) setDrawer(false);
        }
        setPanel(null);
      }
      if (palette) return;
      if (!e.metaKey && !e.ctrlKey) return;
      const key = e.key.toLowerCase();
      if (key === "f" && e.shiftKey && doc && !canvasMaximizedRef.current) {
        toggleFocus();
      } else if (key === "p" && root) {
        setFocused(false);
        setDrawer(false);
        setPanel(null);
        setTyping(false);
        setPalette(e.shiftKey ? "actions" : "files");
      } else if (key === "m" && e.shiftKey && root) { setFocused(false); setCanvasOpen(open => !open); setCanvasMaximized(false); setPanel(null); setTyping(false); }
      else if (key === "\\") { setFocused(false); toggleSidebarRef.current(); }
      else if (key === "n" && root) {
        if (canvasMaximizedRef.current) return;
        setFocused(false);
        const dir = doc ? dirname(doc.path) : (project?.path ?? root);
        createRef.current(e.shiftKey ? "dir" : "file", dir);
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [root, doc, project, panel, palette, toggleFocus, renaming]);

  useEffect(() => {
    const previous = previousCanvas.current;
    if (previous.open !== canvasOpen || previous.maximized !== canvasMaximized) {
      view?.requestMeasure();
      if ((previous.open && !canvasOpen) || (previous.maximized && !canvasMaximized)) view?.focus();
    }
    previousCanvas.current = { open: canvasOpen, maximized: canvasMaximized };
  }, [canvasOpen, canvasMaximized, view]);

  const typingTimer = useRef<number | undefined>(undefined);
  const startTyping = () => {
    if (!settings.autoHide || focused || canvasOpen) return;
    setTyping(true);
    clearTimeout(typingTimer.current);
    typingTimer.current = window.setTimeout(() => setTyping(false), 2400);
  };
  useEffect(() => {
    const show = () => setTyping(false);
    const events = ["pointermove", "pointerdown", "focusin", "wheel"];
    events.forEach(event => window.addEventListener(event, show));
    return () => {
      clearTimeout(typingTimer.current);
      events.forEach(event => window.removeEventListener(event, show));
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  // --- Goals ----------------------------------------------------------------
  const days = useDays();
  const goals = useGoals();
  const today = periodTotal(days, goals, "day").words;

  const docGoal = useDocGoal(doc?.path ?? null);
  const docCount = docGoal?.unit === "chars" ? chars : words;
  const docState = docGoal ? goalState(docGoal, docCount) : null;
  const unitLabel = docGoal?.unit === "chars" ? "characters" : words === 1 ? "word" : "words";

  // Celebrate reaching a document's goal while writing it (not on open, and not for
  // limits, where getting close isn't an achievement).
  const lastDocState = useRef<{ id: number; state: string | null } | null>(null);
  useEffect(() => {
    const prev = lastDocState.current;
    lastDocState.current = doc ? { id: doc.id, state: docState } : null;
    if (!doc || !docGoal || docGoal.mode === "atMost" || prev?.id !== doc.id) return;
    if (prev.state === "under" && docState === "met") {
      setToast(`Document goal reached: ${docGoal.target.toLocaleString()} ${docGoal.unit === "chars" ? "characters" : "words"}.`);
    }
  }, [doc, docGoal, docState]);

  useEffect(() => startReminders(), []);

  // Congratulate once when a goal is crossed while writing (not when a goal is
  // lowered, or on launch). The longest period crossed wins.
  const lastTotals = useRef<Record<Period, number> | null>(null);
  useEffect(() => {
    const periods: Period[] = ["month", "week", "day"];
    const totals = Object.fromEntries(periods.map((p) => [p, periodTotal(days, goals, p).words])) as Record<Period, number>;
    const prev = lastTotals.current;
    lastTotals.current = totals;
    if (!prev) return;
    const crossed = periods.find((p) => {
      const goal = goalFor(goals, p);
      return goal && prev[p] < goal && totals[p] >= goal && totals[p] > prev[p];
    });
    if (crossed) {
      const name = { day: "Daily", week: "Weekly", month: "Monthly" }[crossed];
      setToast(`${name} goal reached: ${goalFor(goals, crossed)!.toLocaleString()} words.`);
    }
  }, [days, goals]);

  // Each project has its own canvas; writing outside any project shares the folder's.
  const canvasFolder = useRef("");
  const canvasTarget = project?.path ?? doc?.path;
  // Just after a rename the tree hasn't caught up yet: keep the current board until it does.
  if (root && (!canvasTarget || findEntry(tree, canvasTarget) || !isWithin(canvasFolder.current, root))) {
    canvasFolder.current = (canvasTarget && projectOf(tree, root, canvasTarget)?.path) || root;
  }

  const cssVars = {
    "--font": fontStack(settings.font),
    "--font-size": `${settings.fontSize}px`,
    "--line-height": settings.lineHeight,
    "--measure": `calc(${settings.measure}ch + 4rem)`,
    "--sidebar-width": `${settings.sidebarWidth}px`,
    ...(settings.canvasWidth ? { "--canvas-width": `${settings.canvasWidth}px` } : {}),
  } as React.CSSProperties;

  if (!root) {
    return <Welcome open={(folder, path) => {
      localStorage.setItem(ROOT_KEY, folder);
      if (path) localStorage.setItem(LAST_KEY, path);
      setRoot(folder);
    }} />;
  }

  const targetDir = doc ? dirname(doc.path) : project?.path ?? root;
  const readingControls = canvasTarget && <ReadingControls key={canvasTarget} path={canvasTarget}
    project={projectOf(tree, root, canvasTarget)} sections={project?.compiled.sections}
    view={project ? reader : view} edit={openFile} read={path => openProject(path, doc?.path)} />;
  const actions: Choice[] = [
    { name: "Open document", run: () => setPalette("files") },
    { name: "New document", run: () => create("file", targetDir) },
    { name: "New folder", run: () => create("dir", targetDir) },
    { name: "New project", run: () => create("project", root) },
    { name: "Choose writing folder", run: pickFolder },
    { name: "Toggle sidebar", run: toggleSidebar },
    { name: "Toggle idea canvas", run: () => canvasOpen ? closeCanvas() : setCanvasOpen(true) },
    { name: "Typography & theme", run: () => setPanel("type") },
    { name: "Progress & goals", run: () => setPanel("progress") },
    { name: "Sync", run: () => setPanel("sync") },
  ];
  if (doc && !canvasMaximized) actions.push(
    { name: "Focus mode", run: toggleFocus },
    { name: "Set document goal", run: () => setPanel("docGoal") },
    { name: "Publish to a site", run: () => setPanel("publish") },
  );

  const focusMode = focused && !!doc;
  const enterFocus = doc && !canvasMaximized ? toggleFocus : undefined;
  const classes = [
    "app", !showSidebar && "no-sidebar", typing && doc && !canvasOpen && !panel && "typing",
    focusMode && "focus-mode", settings.focusCount && "focus-count",
  ].filter(Boolean).join(" ");
  return (
    <div className={classes} style={cssVars}>
      {palette && <Palette key={palette} title={palette === "files" ? "Open document" : "Find a command"}
        choices={palette === "files" ? fileChoices(root, tree, openFile) : actions} close={() => setPalette(null)} />}
      {narrow && drawer && <button className="drawer-backdrop" aria-label="Close sidebar" onClick={() => setDrawer(false)}/>}
      {showSidebar && (
        <Sidebar
          root={root}
          tree={tree}
          reveal={reveal}
          openPath={doc?.path ?? null}
          openProject={project?.path ?? null}
          renaming={renaming}
          onOpen={path => { setDrawer(false); void openFile(path); }}
          onOpenProject={path => { setDrawer(false); if (narrow) closeCanvas(); setCanvasMaximized(false); void openProject(path); }}
          onSetProject={setProjectFlag}
          onSetIcon={setIcon}
          width={settings.sidebarWidth}
          onResize={(sidebarWidth) => updateSettings({ sidebarWidth })}
          onCreate={create}
          onRename={rename}
          onMove={move}
          onStartRename={setRenaming}
          onTrash={trash}
          onSearch={mode => { setDrawer(false); setPalette(mode); }}
          onPickFolder={pickFolder}
        />
      )}
      <main
        className="main" inert={narrow && drawer}
        onKeyDown={(e) =>
          !e.metaKey && !e.ctrlKey && e.key.length === 1 && (e.target as Element).closest(".cm-editor") && startTyping()
        }
      >
        {focusMode && <button className="exit-focus" onClick={toggleFocus} title="Exit focus mode (Esc)">Exit focus</button>}
        <Toolbar
          onFocus={enterFocus}
          view={canvasMaximized ? null : view}
          canvasOpen={canvasOpen}
          canvasMaximized={canvasMaximized}
          onToggleCanvas={() => { if (canvasOpen) closeCanvas(); else { setCanvasOpen(true); setCanvasMaximized(false); setPanel(null); setTyping(false); } }}
          onToggleSidebar={toggleSidebar}
          panel={panel}
          onTogglePanel={(p) => setPanel((open) => (open === p ? null : p))}
          todayProgress={goals.daily ? today / goals.daily : null}
          syncState={sync.info?.enabled ? (sync.info.status?.state ?? "syncing") : null}
          syncTitle={sync.info?.enabled ? `Sync: ${statusText(sync.info.status)}` : "Sync"}
          hasDoc={!!doc && !canvasMaximized}
        />
        {panel === "type" && <SettingsPanel enterFocus={enterFocus} settings={settings} onChange={updateSettings} />}
        {panel === "progress" && <ProgressPanel />}
        {panel === "sync" && <SyncPanel info={sync.info} reload={sync.reload} root={root} />}
        {panel === "docGoal" && doc && <DocGoalPanel key={doc.path} path={doc.path} goal={docGoal} words={words} chars={chars} />}
        {panel === "publish" && doc && (
          <PublishPanel localPath={doc.path} getText={() => view?.state.doc.toString() ?? doc.text} />
        )}
        <div className="workspace-panes">
        <div className="writing-surface" hidden={canvasMaximized} inert={canvasMaximized}>
        {doc && view && !focusMode && !canvasMaximized && !panel && !palette && <SelectionMenu view={view} />}
        {doc && <DocumentBar key={`bar-${doc.id}`} path={doc.path} root={root} save={save} retry={flush}
          reveal={path => { if (!showSidebar) toggleSidebar(); setReveal({ path }); }} rename={rename}>
          {readingControls}
        </DocumentBar>}
        {project && <div className="document-bar project-bar">
          <strong>{basename(project.path)}</strong><span>Read only</span>{readingControls}
        </div>}
        {doc ? (
          <Editor
            key={doc.id}
            scrollKey={doc.path}
            initial={doc.text}
            onChange={onChange}
            onReady={setView}
            onSelection={setSelection}
            autoFocus={!renaming}
            dir={dirname(doc.path)}
            saveImage={saveImage}
          />
        ) : project ? (
          <Editor
            key={`project-${project.version}`}
            scrollKey={project.path}
            startAt={project.startAt}
            initial={project.compiled.text}
            onChange={() => {}}
            // Formatting buttons stay off: this view is for reading the whole thing through.
            onReady={setReader}
            autoFocus={false}
            readOnly
            dir={project.path}
            saveImage={async () => null}
            extra={sectionMarks(project.compiled.sections, openFile)}
          />
        ) : (
          <div className="empty">
            <div className="empty-actions">
              <p>Select a document or start a new one.</p>
              <button className="primary" onClick={() => create("file", root)}>New document</button>
              <button className="secondary" onClick={() => setPalette("files")}>Open document</button>
            </div>
          </div>
        )}
        {project && (
          <footer className="statusbar">
            <span>
              {basename(project.path)} · {project.compiled.sections.filter((s) => !s.isPart).length} sections ·{" "}
              {countWords(project.compiled.text).toLocaleString()} words
            </span>
          </footer>
        )}
        {doc && (
          // Going over a limit keeps the count visible even while the rest of the chrome fades.
          <footer className={`statusbar${docState === "over" ? " alert" : ""}`}>
            <button
              className={`statusbar-count${docState ? ` ${docState}` : ""}${panel === "docGoal" ? " active" : ""}`}
              title={docGoal ? "Document goal" : "Set a goal for this document"}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => setPanel((open) => (open === "docGoal" ? null : "docGoal"))}
            >
              {docGoal
                ? `${docCount.toLocaleString()} / ${docGoal.target.toLocaleString()} ${unitLabel}`
                : `${words.toLocaleString()} ${unitLabel}`}
              {docGoal && (
                <span className="mini-meter" aria-hidden="true">
                  <span style={{ width: `${Math.min(1, docCount / docGoal.target) * 100}%` }} />
                </span>
              )}
              {docState === "met" && docGoal?.mode !== "atMost" && <span className="statusbar-check"> ✓</span>}
              <Chevron open />
            </button>
            {settings.showCharacters && docGoal?.unit !== "chars" && <span>· {chars.toLocaleString()} characters</span>}
            {settings.showReadingTime && <span title="Estimated at 200 words per minute">· {Math.ceil(words / 200)} min read</span>}
            {settings.showToday && <button className="daily-status" title="Progress & goals"
              onMouseDown={e => e.stopPropagation()} onClick={() => setPanel(panel === "progress" ? null : "progress")}>
              Today {today.toLocaleString()}
              {!!goals.daily && <>
                <span className="mini-meter" aria-hidden="true">
                  <span style={{ width: Math.min(100, today / goals.daily * 100) + "%" }} />
                </span>
                {Math.round(today / goals.daily * 100)}%
              </>}
            </button>}
          </footer>
        )}
        </div>
        {canvasOpen && <aside className={`canvas-pane${canvasMaximized ? " maximized" : ""}`} aria-label="Ideas sidebar">
          {!canvasMaximized && (
            <Resizer
              edge="left"
              width={settings.canvasWidth}
              min={CANVAS_WIDTH.min}
              max={CANVAS_WIDTH.max}
              cssVar="--canvas-width"
              label="Resize ideas sidebar"
              onResize={(canvasWidth) => updateSettings({ canvasWidth })}
            />
          )}
          <Suspense fallback={<div className="empty">Opening your canvas…</div>}>
            <CanvasWorkspace key={canvasFolder.current} root={canvasFolder.current} maximized={canvasMaximized}
              onToggleMaximized={narrow ? undefined : () => { setCanvasMaximized(value => !value); setPanel(null); setTyping(false); }} onClose={closeCanvas}/>
          </Suspense>
        </aside>}
        </div>
        {toast && <div className="toast" role="status" onClick={() => setToast(null)}>{toast}</div>}
      </main>
    </div>
  );
}
