import { useEffect, useState } from "react";
import { APP_VERSION } from "../appVersion";
import { IS_MOBILE, IS_TAURI_RUNTIME, checkForUpdate, downloadAndInstallUpdate } from "../infrastructure/appUpdater";
import { ReleaseNotes } from "./ReleaseNotes";

/** Big enough for a finger on a phone. */
const buttonSize = IS_MOBILE ? "h-11 px-3 text-sm" : "px-2 py-1 text-xs";

type UpdateState =
  | { phase: "idle" }
  | { phase: "available"; version: string; notes?: string }
  | { phase: "downloading"; version: string; percent: number | null }
  | { phase: "error"; version: string; message: string };

/**
 * Self-update banner: checks the release manifest once on startup and offers
 * a one-click install, with the release notes a click away.
 * Desktop and Android; silent when up to date or offline. Settings › About exposes the same check on demand.
 */
export function UpdateBanner() {
  const [state, setState] = useState<UpdateState>({ phase: "idle" });
  const [dismissed, setDismissed] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);

  useEffect(() => {
    if (!IS_TAURI_RUNTIME) return;
    let disposed = false;
    void checkForUpdate()
      .then((result) => {
        if (!disposed && result.status === "available") {
          setState({ phase: "available", version: result.version, notes: result.notes });
        }
      })
      .catch(() => {
        // Offline, dev build without signature, or rate-limited — stay quiet.
      });
    return () => {
      disposed = true;
    };
  }, []);

  if (!IS_TAURI_RUNTIME || dismissed || state.phase === "idle") return null;

  const installUpdate = () => {
    const { version } = state;
    setState({ phase: "downloading", version, percent: null });
    void downloadAndInstallUpdate((percent) => setState({ phase: "downloading", version, percent })).catch(
      (error: unknown) => {
        setState({ phase: "error", version, message: error instanceof Error ? error.message : String(error) });
      },
    );
  };

  const notes = state.phase === "available" ? state.notes : undefined;

  return (
    <div className="border-b border-violet-800/60 bg-violet-950/60 text-sm text-violet-100">
      <div className={`flex items-center gap-3 px-3 py-2 ${IS_MOBILE ? "flex-wrap" : ""}`}>
        <span className={IS_MOBILE ? "w-full" : "min-w-0 flex-1"}>
          {state.phase === "available"
            ? `Update available: v${state.version} (you have v${APP_VERSION}).`
            : state.phase === "downloading"
              ? `Downloading v${state.version}${state.percent !== null ? ` — ${state.percent}%` : "…"}`
              : `Update failed: ${state.message}`}
        </span>
        {notes ? (
          <button
            type="button"
            aria-expanded={notesOpen}
            aria-controls="update-banner-notes"
            onClick={() => setNotesOpen((open) => !open)}
            className={`shrink-0 rounded border border-violet-500/60 ${buttonSize} text-violet-100 hover:bg-violet-900`}
          >
            What&apos;s new
          </button>
        ) : null}
        {state.phase !== "downloading" ? (
          <button
            type="button"
            onClick={installUpdate}
            className={`shrink-0 rounded border border-violet-500/60 ${buttonSize} font-medium text-violet-100 hover:bg-violet-900`}
          >
            {state.phase === "error" ? "Try again" : IS_MOBILE ? "Update" : "Install & restart"}
          </button>
        ) : null}
        {state.phase !== "downloading" ? (
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className={`shrink-0 rounded border border-zinc-600 ${buttonSize} text-zinc-300 hover:bg-zinc-800`}
          >
            Later
          </button>
        ) : null}
      </div>
      {notes && notesOpen ? (
        <ReleaseNotes
          id="update-banner-notes"
          notes={notes}
          className="border-t border-violet-800/60 px-3 pb-2"
        />
      ) : null}
    </div>
  );
}
