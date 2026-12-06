import type { MemoryNode } from "../domain/entities/types";
import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";

/** The palace quick notes land in, to be placed later on the desktop. Created on first capture. */
export const INBOX_NAME = "Inbox";

export { splitCapture } from "../domain/services/nodeImport";

/** A route a quick stop can be added to. */
export type CaptureRoute = { palaceId: string; palaceName: string; routeId: string; routeName: string };

/** Every route of every palace, palace by palace, for the quick-add picker. */
export async function loadCaptureRoutes(): Promise<CaptureRoute[]> {
  const repo = getPalaceRepository();
  const palaces = [...(await repo.listPalaces())].sort((a, b) => a.name.localeCompare(b.name));
  const snaps = await Promise.all(palaces.map((palace) => repo.loadPalace(palace.id)));
  return snaps.flatMap((snap) =>
    (snap?.routes ?? []).map((route) => ({
      palaceId: snap!.palace.id,
      palaceName: snap!.palace.name,
      routeId: route.id,
      routeName: route.name,
    })),
  );
}

/** The Inbox's notes, newest first (each capture lands below the last), each with its palace's id. */
export async function loadInboxNotes(): Promise<(MemoryNode & { palaceId: string })[]> {
  const repo = getPalaceRepository();
  const inbox = (await repo.listPalaces()).find((palace) => palace.name === INBOX_NAME);
  if (!inbox) return [];
  const snap = await repo.loadPalace(inbox.id);
  if (!snap) return [];
  const yOf = new Map(snap.canvasObjects.map((object) => [object.id, object.y]));
  return [...snap.nodes].map((node) => ({ ...node, palaceId: inbox.id })).sort((a, b) => (yOf.get(b.objectId) ?? 0) - (yOf.get(a.objectId) ?? 0));
}
