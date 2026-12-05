import type { Editor } from "@tldraw/editor";
import { buildRowsFromShapes } from "../../mcp-server/src/buildRowsFromShapes";
import { createBaselineSnapshotJson, SnapshotEditor } from "../../mcp-server/src/snapshotEditor";
import { createGeoMemoryNode, pointBelowContent } from "../canvas/createMemoryShapes";
import { isMemoryNodeShape } from "../canvas/memoryNodeShape";
import type { PalaceSnapshot } from "../domain/entities/types";
import { appendStops } from "../domain/services/routeEditing";
import { newCardSchedule } from "../domain/services/spacedRepetition";
import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";
import { INBOX_NAME, splitCapture, type CaptureRoute } from "./inbox";

/**
 * A palace's rows with one more node, made from typed text without opening the canvas: the
 * saved canvas is edited as JSON, the way the command-line tool adds nodes, and the node rows
 * are rebuilt from it. Loaded on demand, since node creation needs tldraw's id helpers.
 */
async function withNewNode(palaceId: string, text: string): Promise<{ rows: PalaceSnapshot; nodeId: string }> {
  const snap = await getPalaceRepository().loadPalace(palaceId);
  if (!snap) throw new Error("The palace could not be opened.");
  const editor = new SnapshotEditor(snap.palace.editorSnapshot ?? (await createBaselineSnapshotJson()));
  const canvas = editor as unknown as Editor;
  const { nodeId } = createGeoMemoryNode(canvas, palaceId, pointBelowContent(canvas), splitCapture(text));
  return { rows: buildRowsFromShapes(editor, snap.palace, snap.routes, snap.loci), nodeId };
}

function requireText(text: string): void {
  if (!splitCapture(text).title) throw new Error("Write something first.");
}

/** Save a quick note as a new node in the Inbox palace, under the last one. */
export async function captureToInbox(text: string): Promise<void> {
  requireText(text);
  const repo = getPalaceRepository();
  const inbox =
    (await repo.listPalaces()).find((palace) => palace.name === INBOX_NAME) ??
    (await repo.createPalace(INBOX_NAME));
  await repo.savePalace((await withNewNode(inbox.id, text)).rows);
}

/** Delete a note from the Inbox palace, the way the command-line tool deletes a node. */
export async function deleteInboxNote(palaceId: string, nodeId: string): Promise<void> {
  const repo = getPalaceRepository();
  const snap = await repo.loadPalace(palaceId);
  if (!snap?.palace.editorSnapshot) throw new Error("The Inbox could not be opened.");
  const editor = new SnapshotEditor(snap.palace.editorSnapshot);
  for (const shapeId of editor.getCurrentPageShapeIds()) {
    const shape = editor.getShape(shapeId);
    if (isMemoryNodeShape(shape) && shape.meta?.mpNodeId === nodeId) editor.deleteShape(shapeId);
  }
  const rows = buildRowsFromShapes(editor, snap.palace, snap.routes, snap.loci);
  await repo.savePalace({ ...rows, loci: rows.loci.filter((locus) => locus.nodeId !== nodeId) });
}

/**
 * Save a card as the next stop of a route: the text becomes a new node in the route's palace,
 * and the cue is the stop's label, which is what a review asks. Typed rather than placed and
 * encoded, it is asked today on the learning steps. Returns the stop's number.
 */
export async function captureStop(text: string, cue: string, route: CaptureRoute): Promise<number> {
  requireText(text);
  const { rows, nodeId } = await withNewNode(route.palaceId, text);
  if (!rows.routes.some((candidate) => candidate.id === route.routeId)) throw new Error("That route is gone.");
  const stop = appendStops(rows.loci, route.routeId, [nodeId]).added[0]!;
  await getPalaceRepository().savePalace({ ...rows, loci: [...rows.loci, { ...stop, ...newCardSchedule(), label: cue.trim() }] });
  return rows.loci.filter((locus) => locus.routeId === route.routeId).length;
}
