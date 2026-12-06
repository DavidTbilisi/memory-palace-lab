import { useEffect, useRef, useState, type ReactNode } from "react";

const UNDO_MS = 5000;

/**
 * A list row that is deleted by dragging it to the left, past half its width (80 px at least). Nothing is deleted
 * for five seconds, while the row offers Undo; leaving the list deletes it at once.
 */
export function SwipeToDelete({ name, onDelete, children }: { name: string; onDelete: () => Promise<void>; children: ReactNode }) {
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; width: number; moved: boolean; dx: number } | null>(null);
  // Set by a drag, so the click that ends it does not open the row.
  const dragged = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deleteRef = useRef(onDelete);
  useEffect(() => {
    deleteRef.current = onDelete;
  });

  const commit = () => {
    timer.current = null;
    deleteRef.current().catch((caught: unknown) => {
      setPending(false);
      setError(caught instanceof Error ? caught.message : String(caught));
    });
  };
  const start = () => {
    setDx(0);
    setError(null);
    setPending(true);
    timer.current = setTimeout(commit, UNDO_MS);
  };
  // A swipe is a decision: leaving the list before the Undo time runs out still deletes.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        commit();
      }
    },
    [],
  );

  if (pending) {
    return (
      <li className="flex items-center justify-between gap-3 bg-red-950/40 px-4 py-3 text-sm text-zinc-300">
        <span className="min-w-0 truncate">Deleted {name}</span>
        <button
          type="button"
          onClick={() => {
            if (timer.current) clearTimeout(timer.current);
            timer.current = null;
            setPending(false);
          }}
          className="h-9 shrink-0 rounded-md border border-zinc-600 px-4 text-zinc-100"
        >
          Undo
        </button>
      </li>
    );
  }

  return (
    <li className="relative overflow-hidden">
      <div aria-hidden className="absolute inset-0 flex items-center justify-end bg-red-700 px-5 text-sm font-medium text-white">
        Delete
      </div>
      <div
        // pan-y: the page still scrolls up and down; a sideways drag comes here.
        style={{ transform: `translateX(${dx}px)`, touchAction: "pan-y", transition: dragging ? "none" : "transform 150ms" }}
        className="relative bg-zinc-950"
        onPointerDown={(event) => {
          dragged.current = false;
          drag.current = { x: event.clientX, y: event.clientY, width: event.currentTarget.offsetWidth, moved: false, dx: 0 };
        }}
        onPointerMove={(event) => {
          const d = drag.current;
          if (!d) return;
          const x = event.clientX - d.x;
          if (!d.moved && (Math.abs(x) < 10 || Math.abs(x) < Math.abs(event.clientY - d.y))) return;
          if (!d.moved) event.currentTarget.setPointerCapture?.(event.pointerId);
          d.moved = true;
          setDragging(true);
          d.dx = Math.min(0, x);
          setDx(d.dx);
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          setDragging(false);
          dragged.current = !!d?.moved;
          // Read from the drag, not state: the last move may not have rendered yet.
          if (d?.moved && -d.dx > Math.max(80, d.width / 2)) start();
          else setDx(0);
        }}
        onPointerCancel={() => {
          drag.current = null;
          setDragging(false);
          setDx(0);
        }}
        onClickCapture={(event) => {
          if (dragged.current) event.stopPropagation();
        }}
      >
        {children}
      </div>
      <button type="button" className="sr-only" onClick={start}>
        Delete {name}
      </button>
      {error ? <p className="px-4 pb-2 text-sm text-red-300">{error}</p> : null}
    </li>
  );
}
