import type { MemoryNode } from "../domain/entities/types";
import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";

/** The palace quick notes land in, to be placed later on the desktop. Created on first capture. */
export const INBOX_NAME = "Inbox";

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** A quick note as typed: its first line is the node's title, the rest its note, one paragraph a line. */
export function splitCapture(text: string): { title: string; content: string } {
  const lines = text.trim().split(/\r?\n/);
  const title = lines[0]?.trim() ?? "";
  const content = lines
    .slice(1)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
  return { title, content };
}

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

/** The Inbox's notes, newest first (each capture lands below the last). */
export async function loadInboxNotes(): Promise<MemoryNode[]> {
  const repo = getPalaceRepository();
  const inbox = (await repo.listPalaces()).find((palace) => palace.name === INBOX_NAME);
  if (!inbox) return [];
  const snap = await repo.loadPalace(inbox.id);
  if (!snap) return [];
  const yOf = new Map(snap.canvasObjects.map((object) => [object.id, object.y]));
  return [...snap.nodes].sort((a, b) => (yOf.get(b.objectId) ?? 0) - (yOf.get(a.objectId) ?? 0));
}
