import { shortcut } from "../shortcuts";
import type { EditorView } from "@codemirror/view";
import { Formatting } from "./Formatting";
import { FocusIcon, CanvasIcon, CloudIcon, ProgressRing, PublishIcon, SidebarIcon } from "./icons";

interface Props {
  canvasOpen: boolean;
  canvasMaximized: boolean;
  onFocus?: () => void;
  onToggleCanvas: () => void;
  view: EditorView | null;
  onToggleSidebar: () => void;
  panel: Panel | null;
  onTogglePanel: (panel: Panel) => void;
  /** Whether a document is open, which saving to GitHub needs. */
  hasDoc: boolean;
  /** Fraction of today's goal written, or null without a daily goal. */
  todayProgress: number | null;
  /** Sync state for the cloud button: null when sync is off. */
  syncState: string | null;
  syncTitle: string;
}

export type Panel = "type" | "progress" | "publish" | "docGoal" | "sync";

export function Toolbar({ view, onFocus, onToggleSidebar, panel, onTogglePanel, todayProgress, hasDoc, syncState, syncTitle, canvasOpen, canvasMaximized, onToggleCanvas }: Props) {
  return (
    <header className="toolbar" data-tauri-drag-region>
      <button className="icon-button sidebar-toggle" aria-label="Toggle sidebar" onClick={onToggleSidebar} title={shortcut("Toggle sidebar (⌘\\)")}>
        <SidebarIcon />
      </button>
      {canvasMaximized ? <div className="toolbar-canvas-label" data-tauri-drag-region>Ideas / Canvas</div> : <Formatting view={view} />}
      <div className="panel-buttons">
        {onFocus && <button className="icon-button" aria-label="Focus mode" title={shortcut("Focus mode (⇧⌘F)")} onClick={onFocus}><FocusIcon /></button>}
        <button className={`icon-button${canvasOpen ? " active" : ""}`} aria-label="Toggle idea canvas" aria-pressed={canvasOpen} title={shortcut("Idea canvas (⇧⌘M)")}
          onMouseDown={e => e.stopPropagation()} onClick={onToggleCanvas}><CanvasIcon/></button>
        <button
          className={`icon-button sync-button${panel === "sync" ? " active" : ""}${syncState ? ` sync-${syncState}` : ""}`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => onTogglePanel("sync")}
          title={syncTitle}
        >
          <CloudIcon />
        </button>
        {hasDoc && (
          <button
            className={`icon-button${panel === "publish" ? " active" : ""}`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => onTogglePanel("publish")}
            title="Publish to a site"
          >
            <PublishIcon />
          </button>
        )}
        <button
          className={`icon-button${panel === "progress" ? " active" : ""}`}
          // Don't let the panel's click-outside handler see this, or it would close and reopen.
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => onTogglePanel("progress")}
          title={todayProgress === null ? "Progress & goals" : `Progress & goals: ${Math.round(todayProgress * 100)}% of today's goal`}
        >
          <ProgressRing value={todayProgress} />
        </button>
        <button
          aria-label="Typography & theme" className={`icon-button type-button${panel === "type" ? " active" : ""}`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => onTogglePanel("type")}
          title="Typography & theme"
        >
          Aa
        </button>
      </div>
    </header>
  );
}
