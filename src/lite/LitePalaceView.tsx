import { useEffect, useMemo, useRef, useState } from "react";
import { MemoryPalaceCanvas } from "../canvas/MemoryPalaceCanvas";
import type { MemoryPalaceMeta } from "../canvas/memoryMeta";
import { isMemoryNodeShape } from "../canvas/memoryNodeShape";
import { sanitizeContentHtml } from "../components/sanitizeContentHtml";
import type { Locus, MemoryNode } from "../domain/entities/types";
import { isStopHeld } from "../domain/services/spacedRepetition";
import { walkOrderedLoci } from "../domain/services/walkService";
import { usePalaceStore } from "../store/palaceStore";
import { Loading } from "./Loading";

/** Write a node's note onto its shape and save the palace, the way the desktop inspector does. */
async function saveNote(nodeId: string, html: string): Promise<void> {
  const editor = usePalaceStore.getState().editorRef;
  if (!editor) throw new Error("The palace is still opening.");
  const shape = editor
    .getCurrentPageShapes()
    .find((s) => isMemoryNodeShape(s) && (s.meta as MemoryPalaceMeta).mpNodeId === nodeId);
  if (!shape) throw new Error("This node is no longer in the palace.");
  editor.updateShape({ id: shape.id, type: shape.type, meta: { ...shape.meta, mpContent: sanitizeContentHtml(html) } });
  // Let the canvas's change listener run first, so its draft timer is cleared by the save.
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
  await usePalaceStore.getState().saveCurrent();
}

/** `heldStopId` is set on a stop that is suspended or skipped, which the row can put back in review. */
type Row = { key: string; number: number | null; label: string; node: MemoryNode; heldStopId?: string };

/** Take stops of the open palace out of review or put them back (all of them without ids), saved so Recall sees it. */
async function holdAndSave(locusIds: string[] | null, hold: Pick<Locus, "suspended" | "buriedUntil">): Promise<void> {
  const palaceId = usePalaceStore.getState().currentPalace?.id;
  if (!palaceId) return;
  await usePalaceStore.getState().holdStops([{ palaceId, ...(locusIds ? { locusIds } : {}) }], hold);
  await usePalaceStore.getState().saveCurrent();
}

const allSuspended = (stops: Locus[]) => stops.length > 0 && stops.every((stop) => stop.suspended);

/** Suspends a group of stops, or resumes it once all are suspended; a stop skipped for today stays skipped. */
function SuspendButton({ stops, name, locusIds }: { stops: Locus[]; name: string; locusIds: string[] | null }) {
  if (stops.length === 0) return null;
  const suspended = allSuspended(stops);
  return (
    <button
      type="button"
      aria-label={`${suspended ? "Resume" : "Suspend"} ${name}`}
      onClick={() => void holdAndSave(locusIds, { suspended: !suspended })}
      className="h-9 shrink-0 rounded-md border border-zinc-700 px-3 text-xs normal-case tracking-normal text-zinc-300 active:bg-zinc-900"
    >
      {suspended ? "Resume" : "Suspend"}
    </button>
  );
}

/** One palace: its picture (pan and pinch only) over its stops, route by route, with their notes. */
export function LitePalaceView({ palaceId }: { palaceId: string }) {
  const currentPalace = usePalaceStore((s) => s.currentPalace);
  const nodes = usePalaceStore((s) => s.nodes);
  const routes = usePalaceStore((s) => s.routes);
  const loci = usePalaceStore((s) => s.loci);
  const canvasReloadKey = usePalaceStore((s) => s.canvasReloadKey);
  const setFocusNodeId = usePalaceStore((s) => s.setFocusNodeId);

  useEffect(() => {
    void usePalaceStore.getState().openPalace(palaceId);
  }, [palaceId]);

  const sections = useMemo(() => {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const placed = new Set<string>();
    const out: { title: string; rows: Row[]; stops: Locus[] }[] = [];
    for (const route of routes) {
      if (route.hidden) continue;
      const rows: Row[] = [];
      const stops = loci.filter((locus) => locus.routeId === route.id);
      walkOrderedLoci(stops, "forward").forEach((locus, i) => {
        const node = byId.get(locus.nodeId);
        if (!node) return;
        placed.add(node.id);
        rows.push({
          key: locus.id,
          number: i,
          label: locus.label,
          node,
          ...(isStopHeld(locus) ? { heldStopId: locus.id } : {}),
        });
      });
      if (rows.length > 0) out.push({ title: route.name, rows, stops });
    }
    const loose = nodes.filter((node) => !placed.has(node.id));
    if (loose.length > 0) {
      out.push({
        title: out.length > 0 ? "Not on a route" : "Nodes",
        rows: loose.map((node) => ({ key: node.id, number: null, label: "", node })),
        stops: [],
      });
    }
    return out;
  }, [loci, nodes, routes]);

  if (currentPalace?.id !== palaceId) return <Loading />;

  return (
    <div className="flex h-full flex-col">
      <div className="h-[42%] min-h-40 border-b border-zinc-800">
        <MemoryPalaceCanvas
          key={`${palaceId}:${canvasReloadKey}`}
          palaceId={palaceId}
          editorSnapshot={currentPalace.editorSnapshot}
          viewOnly
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {loci.length > 0 ? (
          <div className="flex items-center justify-between gap-3 border-b border-zinc-900 px-4 py-2">
            <span className="text-sm text-zinc-400">
              {allSuspended(loci) ? "Whole palace suspended" : "Whole palace"}
            </span>
            <SuspendButton stops={loci} name="the whole palace" locusIds={null} />
          </div>
        ) : null}
        {sections.length === 0 ? (
          <p className="p-6 text-center text-sm text-zinc-500">This palace is empty.</p>
        ) : (
          sections.map((section) => (
            <section key={section.title}>
              <h2 className="sticky top-0 flex items-center justify-between gap-3 bg-zinc-950/95 px-4 py-2 text-xs uppercase tracking-wide text-zinc-500">
                <span className="min-w-0 truncate">{section.title}</span>
                <SuspendButton
                  stops={section.stops}
                  name={`route ${section.title}`}
                  locusIds={section.stops.map((stop) => stop.id)}
                />
              </h2>
              <ul className="divide-y divide-zinc-900">
                {section.rows.map((row) => (
                  <StopRow key={row.key} row={row} onFocus={() => setFocusNodeId(row.node.id)} />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </div>
  );
}

function StopRow({ row, onFocus }: { row: Row; onFocus: () => void }) {
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const { node } = row;
  const html = sanitizeContentHtml(node.content);

  useEffect(() => {
    if (editing && editorRef.current) {
      editorRef.current.innerHTML = html;
      editorRef.current.focus();
    }
    // Filled once when editing starts; typing must not be reset by a re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await saveNote(node.id, editorRef.current?.innerHTML ?? "");
      setEditing(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <li>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          onFocus();
        }}
        className="flex w-full items-baseline gap-3 px-4 py-3 text-left active:bg-zinc-900"
      >
        {row.number !== null ? <span className="w-6 shrink-0 text-xs text-zinc-500">{row.number}</span> : null}
        <span className="min-w-0 flex-1">
          {row.label && row.label !== node.title ? (
            <span className="block text-xs text-zinc-500">{row.label}</span>
          ) : null}
          <span className="block text-sm text-zinc-100">{node.title}</span>
        </span>
        {row.heldStopId ? <span className="text-xs text-amber-300/80">suspended</span> : null}
        {node.content && !open ? <span className="text-xs text-zinc-600">note</span> : null}
      </button>
      {open ? (
        <div className="px-4 pb-3">
          {editing ? (
            <>
              <div
                ref={editorRef}
                contentEditable
                role="textbox"
                aria-multiline
                aria-label={`Note for ${node.title}`}
                className="min-h-24 rounded-md border border-zinc-700 bg-zinc-900 p-3 text-base text-zinc-100 focus:border-violet-500 focus:outline-none"
              />
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void save()}
                  className="h-11 rounded-md bg-violet-600 px-5 text-sm font-medium text-white disabled:opacity-40"
                >
                  {saving ? "Saving…" : "Save"}
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="h-11 rounded-md px-4 text-sm text-zinc-400"
                >
                  Cancel
                </button>
                {error ? <span className="text-sm text-red-300">{error}</span> : null}
              </div>
            </>
          ) : (
            <>
              {html.trim() ? (
                <div className="text-sm text-zinc-300" dangerouslySetInnerHTML={{ __html: html }} />
              ) : (
                <p className="text-sm text-zinc-600">No note yet.</p>
              )}
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="mt-2 h-10 rounded-md border border-zinc-700 px-4 text-sm text-zinc-200"
              >
                {html.trim() ? "Edit note" : "Add note"}
              </button>
              {row.heldStopId ? (
                <button
                  type="button"
                  onClick={() => void holdAndSave([row.heldStopId!], { suspended: false, buriedUntil: null })}
                  className="ml-2 mt-2 h-10 rounded-md border border-zinc-700 px-4 text-sm text-zinc-200"
                >
                  Resume reviews
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </li>
  );
}
