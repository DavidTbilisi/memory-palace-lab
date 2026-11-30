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

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Suspense fallback={null}>
      <App />
    </Suspense>
  </React.StrictMode>,
);
