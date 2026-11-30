import React, { Suspense, lazy } from "react";
import ReactDOM from "react-dom/client";
import { IS_TAURI_RUNTIME } from "./infrastructure/appUpdater";
import { hydrateSyncPreferences } from "./domain/services/syncPreferences";
import { createTauriSyncPreferencesFile } from "./infrastructure/sync/syncPreferencesFile";
import { isLiteMode } from "./lite/liteMode";
import "./index.css";

const lite = isLiteMode();

// Each app is its own chunk: the light phone app must not load the canvas editor at startup.
const App = lazy(() =>
  lite
    ? import("./lite/LiteApp").then((m) => ({ default: m.LiteApp }))
    : import("./app/MemoryPalaceApp").then((m) => ({ default: m.MemoryPalaceApp })),
);

if (IS_TAURI_RUNTIME) {
  // The sync connection lives in the app data folder, not only in webview storage, so it
  // survives whatever happens to the latter. Loading it is async; the store starts from the
  // localStorage cache and settles once the file has been read. The light app loads the sync
  // store only when it syncs, and restores it then.
  const hydrated = hydrateSyncPreferences(createTauriSyncPreferencesFile());
  if (!lite) {
    void hydrated
      .then(() => import("./store/syncStore"))
      .then(({ useSyncStore }) => useSyncStore.getState().restore());
  }
}

if (import.meta.env.DEV && !lite) {
  void Promise.all([import("./store/palaceStore"), import("./store/syncStore")]).then(
    ([{ usePalaceStore }, { useSyncStore }]) => {
      (window as { __mp_store?: typeof usePalaceStore }).__mp_store = usePalaceStore;
      // Sync is driven from Settings by hand, which makes the two-device check in
      // scripts/two-device-sync/ unrunnable without a handle on the store: the vault folder and
      // passphrase have to be typed into a native dialog that no test can reach.
      (window as { __mp_sync_store?: typeof useSyncStore }).__mp_sync_store = useSyncStore;
    },
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      <App />
    </Suspense>
  </React.StrictMode>,
);
