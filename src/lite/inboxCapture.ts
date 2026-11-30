import type { Editor } from "@tldraw/editor";
import { buildRowsFromShapes } from "../../mcp-server/src/buildRowsFromShapes";
import { createBaselineSnapshotJson, SnapshotEditor } from "../../mcp-server/src/snapshotEditor";
import { createGeoMemoryNode } from "../canvas/createMemoryShapes";
import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";
import { INBOX_NAME, splitCapture } from "./inbox";

/**
 * Save a quick note as a new node in the Inbox palace, without opening its canvas: the palace's
 * saved canvas is edited as JSON, the way the command-line tool adds nodes, and the node rows
 * are rebuilt from it. Loaded on demand, since node creation needs tldraw's id helpers.
 */
export async function captureToInbox(text: string): Promise<void> {
  const { title, content } = splitCapture(text);
  if (!title) throw new Error("Write something first.");
  const repo = getPalaceRepository();
  const inbox =
    (await repo.listPalaces()).find((palace) => palace.name === INBOX_NAME) ??
    (await repo.createPalace(INBOX_NAME));
  const snap = await repo.loadPalace(inbox.id);
  if (!snap) throw new Error("The Inbox palace could not be opened.");

  const editor = new SnapshotEditor(snap.palace.editorSnapshot ?? (await createBaselineSnapshotJson()));
  // Each note goes under the lowest one, so the Inbox reads top to bottom in capture order.
  let bottom = 0;
  for (const id of editor.getCurrentPageShapeIds()) {
    const bounds = editor.getShapePageBounds(id);
    if (bounds) bottom = Math.max(bottom, bounds.y + bounds.h);
  }
  // The point is the node's centre; a node is 180 × 100.
  createGeoMemoryNode(editor as unknown as Editor, inbox.id, { x: 90, y: bottom + 40 + 50 }, { title, content });
  await repo.savePalace(buildRowsFromShapes(editor, snap.palace, snap.routes, snap.loci));
}
