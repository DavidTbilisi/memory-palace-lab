import type { AnkiDeck } from "../domain/services/ankiImport";
import { IS_TAURI_RUNTIME } from "./appUpdater";

/** The whole file is held in memory, and its pictures and sounds would not be imported anyway. */
const MAX_DECK_BYTES = 256 * 1024 * 1024;

/** The notes and cards of an .apkg or .colpkg file. Only the desktop app can open one. */
export async function readAnkiDeck(file: File): Promise<AnkiDeck> {
  if (!IS_TAURI_RUNTIME) {
    throw new Error("Only the desktop app can open a deck file. Here, export it from Anki as Notes in Plain Text (.txt).");
  }
  if (file.size > MAX_DECK_BYTES) {
    throw new Error("This deck file is over 256 MB. Export it from Anki again without Include media: pictures and sounds are not imported.");
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<AnkiDeck>("anki_read", new Uint8Array(await file.arrayBuffer()));
}
