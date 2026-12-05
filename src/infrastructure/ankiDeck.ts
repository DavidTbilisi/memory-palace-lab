import type { AnkiDeck } from "../domain/services/ankiImport";
import { IS_TAURI_RUNTIME } from "./appUpdater";

/** The whole file is held in memory, its pictures and sounds too. */
const MAX_DECK_BYTES = 256 * 1024 * 1024;

/** The notes and cards of an .apkg or .colpkg file. Only the desktop app can open one. */
export async function readAnkiDeck(file: File): Promise<AnkiDeck> {
  if (!IS_TAURI_RUNTIME) {
    throw new Error("Only the desktop app can open a deck file. Here, export it from Anki as Notes in Plain Text (.txt).");
  }
  if (file.size > MAX_DECK_BYTES) {
    throw new Error("This deck file is over 256 MB. Export it from Anki in smaller decks, or without Include media.");
  }
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<AnkiDeck>("anki_read", new Uint8Array(await file.arrayBuffer()));
}
