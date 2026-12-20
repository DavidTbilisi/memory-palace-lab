import { Eye, Undo2, X } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Locus, RecallRating } from "../domain/entities/types";
import type { DueQueueSnapshot, GlobalDueItem } from "../domain/services/dueQueue";
import { savedPicturePart } from "../domain/services/picturePart";
import { isLearning } from "../domain/services/spacedRepetition";
import { asksForLabel, dueStopName, walkCardCover, walkHiddenNodeIds } from "../domain/services/walkReveal";
import { OccludedPicture } from "../lite/OccludedPicture";
import { usePalaceStore } from "../store/palaceStore";
import { CueMedia } from "./CueMedia";
import { FlightResults, type FlightRating } from "./FlightResults";
import { invalidateDueQueueCache } from "./hooks/useDueQueue";
import { MathText } from "./MathText";
import { NoteSoundButton } from "./NoteSounds";
import { cardFor } from "./recallCard";
import { Button } from "./ui/button";
import { RecallRatingButtons } from "./WalkModeBar";

type FlightState = {
  sessionId: string;
  items: GlobalDueItem[];
  index: number;
  revealed: boolean;
  /** Nodes revealed so far in this flight. */
  revealedNodeIds: string[];
  /** One for each rating given, in order. */
  ratings: FlightRating[];
  undo: { item: GlobalDueItem; before: Locus; rating: RecallRating; asksAgain: boolean } | null;
};

const RATING_KEYS: Record<string, RecallRating> = { "1": "again", "2": "hard", "3": "good", "4": "easy" };

/** The due stops in the order they are flown: most overdue first, but a palace is finished before the next. */
export function flightOrder(items: readonly GlobalDueItem[]): GlobalDueItem[] {
  const palaceIds = [...new Set(items.map((item) => item.palaceId))];
  return palaceIds.flatMap((id) => items.filter((item) => item.palaceId === id));
}

/** A review of every due stop on the atlas map, one card at a time: fly there, reveal, rate. */
export function useReviewFlight() {
  const rateDueStop = usePalaceStore((s) => s.rateDueStop);
  const undoDueRating = usePalaceStore((s) => s.undoDueRating);
  const [state, setState] = useState<FlightState | null>(null);
  const shownAt = useRef(0);
  const revealedAt = useRef(0);
  // Held from a rating until the next stop is on screen, so a double press rates once. A layout
  // effect, here and for the keys below, so a quick press on the card just shown is not lost.
  const busy = useRef(false);
  useLayoutEffect(() => {
    busy.current = false;
  }, [state]);

  return useMemo(() => {
    const stop = state?.items[state.index] ?? null;
    return {
      active: state !== null,
      finished: state !== null && stop === null,
      stop,
      step: state?.index ?? 0,
      total: state?.items.length ?? 0,
      revealed: state?.revealed ?? false,
      state,
      canUndo: !!state?.undo,
      start(items: readonly GlobalDueItem[]) {
        shownAt.current = performance.now();
        setState({
          sessionId: crypto.randomUUID(),
          items: flightOrder(items),
          index: 0,
          revealed: false,
          revealedNodeIds: [],
          ratings: [],
          undo: null,
        });
      },
      end: () => setState(null),
      reveal() {
        if (!state || !stop || state.revealed) return;
        revealedAt.current = performance.now();
        setState({ ...state, revealed: true, revealedNodeIds: [...state.revealedNodeIds, stop.nodeId] });
      },
      async rate(rating: RecallRating) {
        if (!state?.revealed || !stop || busy.current) return;
        busy.current = true;
        const rated = await rateDueStop(stop, rating, {
          sessionId: state.sessionId,
          timeToRevealMs: Math.round(revealedAt.current - shownAt.current),
          timeFromRevealToRatingMs: Math.round(performance.now() - revealedAt.current),
        });
        if (!rated) {
          // The store has said why; the stop stays, to be rated again.
          busy.current = false;
          return;
        }
        invalidateDueQueueCache(stop.palaceId);
        // A card on its learning steps is asked again in this flight, after the rest.
        const asksAgain = isLearning(stop.slot ? rated.after.slotSchedules?.[stop.slot] : rated.after);
        shownAt.current = performance.now();
        setState(
          (now) =>
            now && {
              ...now,
              items: asksAgain ? [...now.items, stop] : now.items,
              index: now.index + 1,
              revealed: false,
              ratings: [...now.ratings, { palaceId: stop.palaceId, palaceName: stop.palaceName, rating }],
              undo: { item: stop, before: rated.before, rating, asksAgain },
            },
        );
      },
      async undo() {
        if (!state?.undo || busy.current) return;
        busy.current = true;
        const { item, before, rating, asksAgain } = state.undo;
        if (!(await undoDueRating(item, before, rating, state.sessionId))) {
          busy.current = false;
          return;
        }
        invalidateDueQueueCache(item.palaceId);
        revealedAt.current = performance.now();
        setState(
          (now) =>
            now && {
              ...now,
              // The copy queued for its learning step goes too; it was the last one added.
              items: asksAgain ? now.items.slice(0, -1) : now.items,
              index: now.index - 1,
              revealed: true,
              ratings: now.ratings.slice(0, -1),
              undo: null,
            },
        );
      },
    };
  }, [state, rateDueStop, undoDueRating]);
}

export type ReviewFlight = ReturnType<typeof useReviewFlight>;

/**
 * What the flight keeps hidden, by the same rule as a recall-first walk: every node on the routes
 * it visits, until revealed in this flight.
 */
export function flightHiddenNodeIds(
  { state, stop, revealed }: Pick<ReviewFlight, "state" | "stop" | "revealed">,
  snapshots: readonly DueQueueSnapshot[],
): ReadonlySet<string> {
  const routeIds = new Set(stop ? state!.items.map((item) => item.routeId) : []);
  const cover = walkCardCover(stop?.slot ?? null, stop?.nodeId ?? null, null);
  // An event's date image gives its date away; a saved palace does not say which event it belongs to.
  const dateImages = asksForLabel(stop?.slot ?? null)
    ? (snapshots.find(({ palace }) => palace.id === stop!.palaceId)?.nodes ?? []).filter((node) => node.storeRole === "date-image")
    : [];
  return walkHiddenNodeIds({
    walkOpen: stop !== null,
    recallMode: true,
    answerRevealed: revealed,
    currentNodeId: stop?.nodeId ?? null,
    routeNodeIds: snapshots.flatMap(({ loci }) =>
      loci.filter((locus) => routeIds.has(locus.routeId)).map((locus) => locus.nodeId),
    ),
    // A card asked a second time hides its node again.
    revealedNodeIds: (state?.revealedNodeIds ?? []).filter((id) => id !== stop?.nodeId),
    cardCover: { ...cover, hiddenNodeIds: dateImages.map((node) => node.id) },
  });
}

/** For a stop that is a part of a picture: the picture, with the part covered until revealed. */
function StopPicture({ stop, snapshot, revealed }: { stop: GlobalDueItem; snapshot: DueQueueSnapshot; revealed: boolean }) {
  const { editorSnapshot } = snapshot.palace;
  const { nodeId } = stop;
  const part = useMemo(() => savedPicturePart(editorSnapshot, nodeId), [editorSnapshot, nodeId]);
  if (!part?.src) return null;
  return (
    <div className="w-48 shrink-0">
      <OccludedPicture
        part={part}
        src={part.src}
        askedNodeId={nodeId}
        hiddenNodeIds={new Set(snapshot.loci.filter((locus) => locus.routeId === stop.routeId).map((locus) => locus.nodeId))}
        revealed={revealed || asksForLabel(stop.slot)}
      />
    </div>
  );
}

/** The card asked at the stop the camera is in front of. */
export function ReviewFlightPanel({ flight, snapshots }: { flight: ReviewFlight; snapshots: readonly DueQueueSnapshot[] }) {
  const { stop, revealed, step, total, finished, canUndo, reveal, rate, undo, end } = flight;
  const snapshot = snapshots.find(({ palace }) => palace.id === stop?.palaceId);
  const locus = snapshot?.loci.find(({ id }) => id === stop?.locusId);
  const card = stop && snapshot && locus ? cardFor(stop, snapshot) : null;

  useLayoutEffect(() => {
    // Before the page's own shortcuts, and instead of them: a walk left open on the canvas listens for the same keys.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      const rating = RATING_KEYS[event.key];
      if (event.key === " ") {
        event.stopPropagation();
        if (target?.closest("button")) return; // Space presses the button it is on.
        reveal();
      } else if (rating) void rate(rating);
      else if (event.key === "u" || event.key === "U") void undo();
      else if (event.key === "Escape") end();
      else return;
      event.stopPropagation();
      event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [reveal, rate, undo, end]);

  const undoButton = (
    <Button size="sm" variant="ghost" aria-label="Undo the last rating" disabled={!canUndo} onClick={() => void undo()}>
      <Undo2 className="h-4 w-4" />
    </Button>
  );
  return (
    <section
      aria-label="Review flight"
      className="pointer-events-auto flex w-full max-w-2xl flex-col gap-2 rounded-md border border-violet-700 bg-zinc-900 px-3 py-2"
    >
      <div className="flex items-center gap-2 text-xs text-zinc-400">
        <p className="min-w-0 flex-1 truncate">
          {stop
            ? `${step + 1} of ${total} · ${stop.palaceName} · ${stop.routeName} · ${dueStopName(stop.locusLabel, stop.slot, stop.stopNumber)}`
            : "Flight finished"}
        </p>
        <Button size="sm" variant="ghost" onClick={end}>
          <X className="mr-1 h-3.5 w-3.5" />
          {finished ? "Close" : "End flight"}
        </Button>
      </div>
      <div className="flex items-start gap-3">
        {stop && card && !(stop.slot === "reverse" && !revealed) && (
          <CueMedia compact key={`${step}:${stop.locusId}`} html={locus?.cueMedia} />
        )}
        {stop && snapshot && <StopPicture stop={stop} snapshot={snapshot} revealed={revealed} />}
        <div aria-live="polite" className="max-h-40 min-w-0 flex-1 overflow-y-auto">
          {card ? (
            <>
              <p data-testid="flight-cue" className="text-sm font-semibold text-violet-100">
                <MathText text={card.cue} />
              </p>
              <p data-testid="flight-answer" className={revealed ? "text-sm text-zinc-100" : "text-xs text-zinc-400"}>
                <MathText text={revealed ? card.answer : card.prompt} />
              </p>
            </>
          ) : (
            <p className="text-sm text-zinc-300">
              {finished ? `🎉 Done: ${total} ${total === 1 ? "card" : "cards"} reviewed.` : "This stop is no longer there. End the flight and start it again."}
            </p>
          )}
          {finished && (
            <FlightResults
              ratings={flight.state!.ratings}
              emojis={new Map(snapshots.flatMap(({ palace }) => (palace.emoji ? [[palace.id, palace.emoji] as const] : [])))}
            />
          )}
        </div>
        {stop && revealed && (
          <NoteSoundButton key={`note:${step}`} html={snapshot?.nodes.find(({ id }) => id === stop.nodeId)?.content} />
        )}
      </div>
      <div className="flex items-center justify-end gap-2">
        {undoButton}
        {card &&
          (revealed ? (
            <RecallRatingButtons onRate={(rating) => void rate(rating)} />
          ) : (
            <Button key={step} size="sm" autoFocus onClick={reveal}>
              <Eye className="mr-1 h-4 w-4" />
              Reveal
            </Button>
          ))}
      </div>
    </section>
  );
}
