import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { AlertTriangle, Castle, Check, ChevronLeft, Lightbulb, Loader2, Plus, RefreshCw } from "lucide-react";
import type { Palace } from "../domain/entities/types";
import { useBackButton } from "../hooks/useBackButton";
import { IS_TAURI_RUNTIME } from "../infrastructure/appUpdater";
import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";
import { switchToFullApp } from "./liteMode";
import { Loading } from "./Loading";
import { LiteNotes } from "./LiteNotes";
import { LiteRecall } from "./LiteRecall";
import { SwipeToDelete } from "./SwipeToDelete";

// The only part that loads the canvas editor, and only once a palace is opened.
const LitePalaceView = lazy(() => import("./LitePalaceView").then((m) => ({ default: m.LitePalaceView })));

// Brings the markdown renderer for the release notes, so it loads after the first screen.
const UpdateBanner = lazy(() => import("../components/UpdateBanner").then((m) => ({ default: m.UpdateBanner })));

type Tab = "palaces" | "notes" | "recall";

const TABS: { id: Tab; label: string; icon: typeof Castle }[] = [
  { id: "palaces", label: "Palaces", icon: Castle },
  { id: "notes", label: "Add", icon: Plus },
  { id: "recall", label: "Recall", icon: Lightbulb },
];

/**
 * The phone app: see the palaces, add stops and notes, recall what is due. Everything else lives in
 * the full app, one tap away and kept out of this one's startup.
 */
export function LiteApp() {
  const [tab, setTab] = useState<Tab>("palaces");
  const [openId, setOpenId] = useState<string | null>(null);
  const [palaces, setPalaces] = useState<Palace[] | null>(null);
  // Bumped after a sync, so every view reads the palaces again.
  const [version, setVersion] = useState(0);

  // Read again on every return to the list: a capture may have just created the Inbox.
  useEffect(() => {
    if (tab === "palaces" && !openId) void getPalaceRepository().listPalaces().then(setPalaces);
  }, [version, tab, openId]);

  const open = palaces?.find((palace) => palace.id === openId) ?? null;

  const showScreen = useCallback((screen: { tab: Tab; openId: string | null }) => {
    setTab(screen.tab);
    setOpenId(screen.openId);
  }, []);
  useBackButton("lite", { tab, openId }, showScreen);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-zinc-950 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-zinc-100">
      <header className="flex items-center gap-2 border-b border-zinc-800 px-2 py-1.5">
        {open ? (
          <button
            type="button"
            aria-label="Back to palaces"
            onClick={() => window.history.back()}
            className="flex h-11 w-11 items-center justify-center rounded-md text-zinc-300 active:bg-zinc-800"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        ) : null}
        <h1 className="min-w-0 flex-1 truncate px-1 text-base font-semibold">
          {open ? open.name : TABS.find((t) => t.id === tab)!.label}
        </h1>
        <LiteSyncButton onSynced={() => setVersion((v) => v + 1)} />
        <button
          type="button"
          onClick={() => switchToFullApp(true)}
          className="h-11 rounded-md px-3 text-sm text-zinc-400 active:bg-zinc-800"
        >
          Full app
        </button>
      </header>
      <Suspense fallback={null}>
        <UpdateBanner />
      </Suspense>

      <main className="min-h-0 flex-1 overflow-hidden">
        {open ? (
          <Suspense fallback={<Loading />}>
            <LitePalaceView key={`${open.id}:${version}`} palaceId={open.id} />
          </Suspense>
        ) : tab === "palaces" ? (
          <PalaceList
            palaces={palaces}
            onOpen={setOpenId}
            onDeleted={() => void getPalaceRepository().listPalaces().then(setPalaces)}
          />
        ) : tab === "notes" ? (
          <LiteNotes version={version} />
        ) : (
          <LiteRecall version={version} />
        )}
      </main>

      {open ? null : (
        <nav className="grid grid-cols-3 border-t border-zinc-800">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              aria-current={tab === id ? "page" : undefined}
              className={`flex h-14 flex-col items-center justify-center gap-0.5 text-xs ${
                tab === id ? "text-violet-300" : "text-zinc-500"
              }`}
            >
              <Icon className="h-5 w-5" />
              {label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

/** Into the full app's Trash, from which it can be restored for 30 days. */
async function trashPalace(palaceId: string): Promise<void> {
  const { usePalaceStore } = await import("../store/palaceStore");
  await usePalaceStore.getState().deletePalace(palaceId);
}

function PalaceList({
  palaces,
  onOpen,
  onDeleted,
}: {
  palaces: Palace[] | null;
  onOpen: (id: string) => void;
  onDeleted: () => void;
}) {
  if (!palaces) return <Loading />;
  if (palaces.length === 0) {
    return <p className="p-6 text-center text-sm text-zinc-500">No palaces yet. Sync, or build one in the full app.</p>;
  }
  const sorted = [...palaces].sort(
    (a, b) => (a.atlasPath ?? "").localeCompare(b.atlasPath ?? "") || a.name.localeCompare(b.name),
  );
  return (
    <ul className="h-full divide-y divide-zinc-900 overflow-y-auto">
      {sorted.map((palace) => (
        <SwipeToDelete
          key={palace.id}
          name={palace.name}
          onDelete={async () => {
            await trashPalace(palace.id);
            onDeleted();
          }}
        >
          <button
            type="button"
            onClick={() => onOpen(palace.id)}
            className="flex w-full flex-col items-start px-4 py-3 text-left active:bg-zinc-900"
          >
            <span className="text-sm text-zinc-100">{palace.name}</span>
            {palace.atlasPath ? <span className="text-xs text-zinc-500">{palace.atlasPath}</span> : null}
          </button>
        </SwipeToDelete>
      ))}
    </ul>
  );
}

type SyncView = { kind: "idle" | "working" | "done" | "problem"; message?: string };

/** Sync on demand. The sync engine is loaded on the first tap, not at startup. */
function LiteSyncButton({ onSynced }: { onSynced: () => void }) {
  const [view, setView] = useState<SyncView>({ kind: "idle" });
  if (!IS_TAURI_RUNTIME) return null;

  const run = async () => {
    setView({ kind: "working" });
    try {
      const { useSyncStore } = await import("../store/syncStore");
      useSyncStore.getState().restore();
      const before = useSyncStore.getState();
      if (!before.dir) return setView({ kind: "problem", message: "Set up sync in the full app first." });
      if (!before.unlocked) return setView({ kind: "problem", message: "Unlock sync in the full app first." });
      await before.syncNow();
      const after = useSyncStore.getState();
      if (after.status === "error") setView({ kind: "problem", message: after.error ?? "Sync failed." });
      else if (after.conflicts.length > 0) {
        setView({ kind: "problem", message: `${after.conflicts.length} to resolve in the full app.` });
      } else setView({ kind: "done" });
      onSynced();
    } catch (error) {
      setView({ kind: "problem", message: error instanceof Error ? error.message : String(error) });
    }
  };

  const icon =
    view.kind === "working" ? (
      <Loader2 className="h-5 w-5 animate-spin" />
    ) : view.kind === "done" ? (
      <Check className="h-5 w-5 text-emerald-400" />
    ) : view.kind === "problem" ? (
      <AlertTriangle className="h-5 w-5 text-amber-300" />
    ) : (
      <RefreshCw className="h-5 w-5" />
    );

  return (
    <>
      {view.kind === "problem" ? (
        <span className="max-w-[40vw] truncate text-xs text-amber-200" title={view.message}>
          {view.message}
        </span>
      ) : null}
      <button
        type="button"
        aria-label="Sync"
        disabled={view.kind === "working"}
        onClick={() => void run()}
        className="flex h-11 w-11 items-center justify-center rounded-md text-zinc-300 active:bg-zinc-800"
      >
        {icon}
      </button>
    </>
  );
}
