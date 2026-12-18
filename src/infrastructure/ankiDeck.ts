import { ankiExportOf } from "../domain/services/ankiExport";
import type { AnkiDeck } from "../domain/services/ankiImport";
import { IS_TAURI_RUNTIME } from "./appUpdater";
import { getPalaceRepository } from "./palaceRepositoryProvider";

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

/** Every palace as one .apkg, downloaded; how many notes it holds. Only the desktop app can write one. */
export async function exportAnkiDeck(now = new Date()): Promise<number> {
  if (!IS_TAURI_RUNTIME) throw new Error("Only the desktop app can write an Anki deck.");
  const repo = getPalaceRepository();
  const snapshots = await Promise.all((await repo.listPalaces()).map((palace) => repo.loadPalace(palace.id)));
  const deck = ankiExportOf(snapshots.filter((snap) => snap !== null), now.toISOString());
  if (deck.notes.length === 0) throw new Error("No stop has a node with a title to export.");
  const { invoke } = await import("@tauri-apps/api/core");
  const bytes = await invoke<ArrayBuffer>("anki_write", { deck });
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `memory-palace-${now.toISOString().slice(0, 10)}.apkg`;
  anchor.click();
  URL.revokeObjectURL(url);
  return deck.notes.length;
}
