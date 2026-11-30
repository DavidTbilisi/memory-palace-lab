import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { X } from "lucide-react";
import { REDRAW_MARK_LABELS, REDRAW_MARKS, scoreRedraw } from "../domain/services/redraw";
import { walkOrderedLoci } from "../domain/services/walkService";
import { usePalaceStore } from "../store/palaceStore";
import { cn } from "../utils/cn";
import { useCanvasNodeTitles } from "./hooks/useCanvasNodeTitles";
import { Button } from "./ui/button";

type Point = [number, number];

const SNIPPET_CHARS = 90;

function snippet(html: string): string {
  const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  return text.length > SNIPPET_CHARS ? `${text.slice(0, SNIPPET_CHARS - 1)}…` : text;
}

const PANEL = "pointer-events-auto rounded-md border border-zinc-700 bg-zinc-900/95 text-xs text-zinc-100 shadow-lg";

/**
 * Redraw a route from memory (backlog 22). Drawing: an opaque sheet covers the palace and its
 * panels, and the learner draws the stops in order. Comparing: the sheet turns clear so the drawing
 * sits over the real palace, and each stop is marked Right, Missing or Wrong.
 */
export function RedrawOverlay() {
  const redraw = usePalaceStore((s) => s.redraw);
  const currentPalaceId = usePalaceStore((s) => s.currentPalace?.id ?? null);
  const loci = usePalaceStore((s) => s.loci);
  const nodes = usePalaceStore((s) => s.nodes);
  const editorRef = usePalaceStore((s) => s.editorRef);
  const compareRedraw = usePalaceStore((s) => s.compareRedraw);
  const markRedrawStop = usePalaceStore((s) => s.markRedrawStop);
  const saveRedraw = usePalaceStore((s) => s.saveRedraw);
  const cancelRedraw = usePalaceStore((s) => s.cancelRedraw);
  const canvasTitles = useCanvasNodeTitles(editorRef);
  const [strokes, setStrokes] = useState<Point[][]>([]);
  const drawing = useRef(false);

  const startedAt = redraw?.startedAt;
  useEffect(() => setStrokes([]), [startedAt]);

  const stops = useMemo(
    () => (redraw ? walkOrderedLoci(loci.filter((locus) => locus.routeId === redraw.routeId), "forward") : []),
    [loci, redraw],
  );

  if (!redraw || redraw.palaceId !== currentPalaceId) return null;
  const comparing = redraw.comparedAt !== null;
  const score = scoreRedraw(stops.map((locus) => locus.id), redraw.marks);

  const pointAt = (event: PointerEvent<SVGSVGElement>): Point => {
    const box = event.currentTarget.getBoundingClientRect();
    return [Math.round(event.clientX - box.left), Math.round(event.clientY - box.top)];
  };
  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    const point = pointAt(event);
    setStrokes((previous) => [...previous, [point]]);
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!drawing.current) return;
    const point = pointAt(event);
    setStrokes((previous) => [...previous.slice(0, -1), [...(previous[previous.length - 1] ?? []), point]]);
  };
  const onPointerUp = () => {
    drawing.current = false;
  };

  return (
    <div
      data-testid="redraw-overlay"
      className={cn("absolute inset-0 z-[600]", comparing ? "pointer-events-none" : "bg-zinc-950")}
    >
      <svg
        role="img"
        aria-label="Redraw pad"
        className={cn("absolute inset-0 h-full w-full", comparing ? "pointer-events-none" : "cursor-crosshair touch-none")}
        onPointerDown={comparing ? undefined : onPointerDown}
        onPointerMove={comparing ? undefined : onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {strokes.map((stroke, index) => (
          <polyline
            key={index}
            points={(stroke.length === 1 ? [stroke[0]!, stroke[0]!] : stroke).map((point) => point.join(",")).join(" ")}
            fill="none"
            stroke={comparing ? "#f59e0b" : "#e4e4e7"}
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </svg>

      {!comparing ? (
        <div role="region" aria-label="Redraw" className={cn(PANEL, "absolute left-2 top-2 flex flex-wrap items-center gap-2 px-3 py-2")}>
          <span>
            Redraw <span className="font-semibold">{redraw.routeName}</span>: draw its {stops.length} stops from memory, in order.
          </span>
          <Button size="sm" variant="ghost" type="button" className="h-7 px-2 text-xs" disabled={strokes.length === 0} onClick={() => setStrokes((previous) => previous.slice(0, -1))}>
            Undo
          </Button>
          <Button size="sm" variant="ghost" type="button" className="h-7 px-2 text-xs" disabled={strokes.length === 0} onClick={() => setStrokes([])}>
            Clear
          </Button>
          <Button size="sm" type="button" className="h-7 px-2 text-xs" onClick={() => compareRedraw(strokes.length)}>
            Compare with the palace
          </Button>
          <Button size="sm" variant="ghost" type="button" className="h-7 px-2 text-xs" onClick={cancelRedraw}>
            Cancel
          </Button>
        </div>
      ) : (
        <div
          role="region"
          aria-label="Mark the redraw"
          className={cn(PANEL, "absolute bottom-2 right-2 top-2 flex w-80 flex-col")}
        >
          <div className="border-b border-zinc-800 px-3 py-2">
            <div className="font-semibold">Mark each stop</div>
            <div className="text-zinc-400">Your drawing is in amber over the palace.</div>
          </div>
          <ol className="min-h-0 flex-1 overflow-auto px-2 py-1">
            {stops.map((locus, index) => {
              const node = nodes.find((candidate) => candidate.id === locus.nodeId);
              const title = canvasTitles.get(locus.nodeId) ?? node?.title?.trim() ?? "Untitled node";
              const detail = snippet(node?.content ?? "");
              const mark = redraw.marks[locus.id];
              return (
                <li key={locus.id} data-testid="redraw-stop" className="border-b border-zinc-800/60 py-1.5 last:border-b-0">
                  <div className="truncate">
                    <span className="text-zinc-500">{index + 1}.</span> <span className="font-medium">{title}</span>
                  </div>
                  {detail ? <div className="truncate text-zinc-400">{detail}</div> : null}
                  <div className="mt-1 flex gap-1" role="group" aria-label={`Stop ${index + 1}: ${title}`}>
                    {REDRAW_MARKS.map((option) => (
                      <Button
                        key={option}
                        size="sm"
                        type="button"
                        variant={mark === option ? "default" : "outline"}
                        aria-pressed={mark === option}
                        className="h-6 px-2 text-[11px]"
                        onClick={() => markRedrawStop(locus.id, option)}
                      >
                        {REDRAW_MARK_LABELS[option]}
                      </Button>
                    ))}
                  </div>
                </li>
              );
            })}
          </ol>
          <div className="flex items-center gap-2 border-t border-zinc-800 px-3 py-2">
            <span data-testid="redraw-score" className="flex-1">
              {score.right} of {score.stops} right{score.unmarked ? ` · ${score.unmarked} to mark` : ""}
            </span>
            <Button size="sm" variant="ghost" type="button" className="h-7 px-2 text-xs" onClick={cancelRedraw}>
              Cancel
            </Button>
            <Button size="sm" type="button" className="h-7 px-2 text-xs" disabled={score.unmarked > 0} onClick={saveRedraw}>
              Save score
            </Button>
          </div>
          <div className="px-3 pb-2 text-[11px] text-zinc-500">
            Due stops are rescheduled: Right counts as Good, Missing or Wrong as Again.
          </div>
        </div>
      )}
    </div>
  );
}

/** The last redraw's score, under the walk bar until dismissed. */
export function RedrawResultBanner() {
  const result = usePalaceStore((s) => s.redrawResult);
  const dismiss = usePalaceStore((s) => s.dismissRedrawResult);
  if (!result) return null;
  return (
    <div
      role="status"
      data-testid="redraw-result"
      className="flex min-w-0 items-center gap-2 border-b border-amber-800/50 bg-amber-950/30 px-2 py-1 text-xs text-amber-100"
    >
      <span className="min-w-0 flex-1 truncate">
        Redraw of {result.routeName}: {result.right} of {result.stops} right ({result.scorePct}%).
        {result.rescheduled ? ` ${result.rescheduled} due ${result.rescheduled === 1 ? "stop" : "stops"} rescheduled.` : ""}
      </span>
      <Button size="sm" variant="ghost" type="button" aria-label="Dismiss" title="Dismiss" className="h-7 w-7 shrink-0 px-0" onClick={dismiss}>
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
