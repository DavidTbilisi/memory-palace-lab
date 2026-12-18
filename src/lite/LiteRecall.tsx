import { useEffect, useMemo, useRef, useState } from "react";
import { ChoiceButtons, ChoiceResult, useMultipleChoice } from "../components/MultipleChoice";
import { CueMedia } from "../components/CueMedia";
import { NoteSounds } from "../components/NoteSounds";
import { MathText } from "../components/MathText";
import { TYPED_ANSWER_FIELD, TypedAnswerResult } from "../components/TypedAnswerResult";
import type { Locus, PalaceSnapshot, RecallRating } from "../domain/entities/types";
import { createAnalyticsEvent } from "../domain/services/analyticsService";
import { clozeCardText, isClozeCard } from "../domain/services/cloze";
import { confusionNeighbours } from "../domain/services/confusion";
import { buildDueQueue, heldBackNote, type GlobalDueItem } from "../domain/services/dueQueue";
import {
  isSlotFilled,
  isTimelineCard,
  nedfCardText,
  normalizeNedf,
  rateStopCard,
  reverseCardText,
  timelineCardText,
  type NedfCardText,
} from "../domain/services/nedf";
import { choicesFor, type Choice } from "../domain/services/multipleChoice";
import { savedPicturePart } from "../domain/services/picturePart";
import { groupDueItemsByDeck, isDeckPaused, palacesInDeck, type ReviewDeck } from "../domain/services/reviewDecks";
import { formatGap, isLeech, isLearning, reviewStateOf, startOfTomorrow } from "../domain/services/spacedRepetition";
import { typedAnswerFor } from "../domain/services/typedAnswer";
import { asksForLabel, dueStopName, hiddenStopCue } from "../domain/services/walkReveal";
import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";
import { loadDeckLimits, loadFsrs, loadPausedDecks, loadReviewLimits, RECALL_RATING_VALUES } from "../store/palaceStoreHelpers";
import { Loading } from "./Loading";
import { OccludedPicture } from "./OccludedPicture";

const RATINGS: { rating: RecallRating; label: string; tone: string }[] = [
  { rating: "again", label: "Again", tone: "bg-red-900/60 text-red-100" },
  { rating: "hard", label: "Hard", tone: "bg-amber-900/60 text-amber-100" },
  { rating: "good", label: "Good", tone: "bg-emerald-900/60 text-emerald-100" },
  { rating: "easy", label: "Easy", tone: "bg-sky-900/60 text-sky-100" },
];

function textOf(html: string): string {
  return new DOMParser().parseFromString(html, "text/html").body.textContent?.trim() ?? "";
}

/** What a due stop asks and answers: the same card text the desktop walk shows, from the saved rows. */
export function cardFor(item: GlobalDueItem, snap: PalaceSnapshot): NedfCardText {
  const titleOf = (id: string) => snap.nodes.find((node) => node.id === id)?.title ?? "";
  const node = snap.nodes.find((candidate) => candidate.id === item.nodeId);
  const title = node?.title || "Untitled node";
  const nedf = normalizeNedf(node?.nedf);
  const timeline =
    node?.storeRole === "event" && node.address ? { date: node.address, dateImage: null } : null;
  const neighbour = confusionNeighbours(snap.edges, item.nodeId)
    .map(titleOf)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))[0];
  const content = textOf(node?.content ?? "");
  if (isClozeCard(item.slot)) return clozeCardText(item.slot, title, content);
  if (item.slot === "reverse") return reverseCardText(title, item.locusLabel, content);
  const card = isTimelineCard(item.slot)
    ? timeline
      ? timelineCardText(item.slot, { title, ...timeline })
      : null
    : item.slot && isSlotFilled(nedf, item.slot)
      ? nedfCardText(item.slot, nedf!, title, neighbour)
      : null;
  if (card) return card;
  return {
    cue: hiddenStopCue(item.locusLabel),
    prompt: "Recall what is stored here and what it means, then reveal.",
    answer: [title, content].filter(Boolean).join(" — "),
  };
}

/**
 * `heldBack` says what the day's limits left out of `items`, when they left anything.
 * `decks` are the decks with cards due, counted before `items` is narrowed to one of them.
 */
type Session = {
  snapshots: Map<string, PalaceSnapshot>;
  items: GlobalDueItem[];
  heldBack: string | null;
  decks: ReviewDeck[];
};

/** Every deck and the decks under it, in order, with how deep each one sits. */
function flattenDecks(decks: readonly ReviewDeck[], depth = 0): { deck: ReviewDeck; depth: number }[] {
  return decks.flatMap((deck) => [{ deck, depth }, ...flattenDecks(deck.decks, depth + 1)]);
}

/**
 * The due cards across the palaces, within this device's daily limits unless `overLimit`;
 * only those of the deck at `deckPath` (its atlas path, "" for Ungrouped) when one is given.
 */
async function loadDue(overLimit: boolean, deckPath: string | null): Promise<Session> {
  const repo = getPalaceRepository();
  const paused = loadPausedDecks();
  const palaces = (await repo.listPalaces()).filter((palace) => !isDeckPaused(palace.atlasPath, paused));
  const loaded = await Promise.all(palaces.map((palace) => repo.loadPalace(palace.id)));
  const snapshots = new Map<string, PalaceSnapshot>();
  for (const snap of loaded) if (snap) snapshots.set(snap.palace.id, snap);
  const queue = buildDueQueue([...snapshots.values()], undefined, overLimit ? undefined : loadReviewLimits(), loadDeckLimits());
  const palaceRows = [...snapshots.values()].map((snap) => snap.palace);
  const inDeck = deckPath === null ? null : new Set(palacesInDeck(deckPath, palaceRows).map((palace) => palace.id));
  return {
    snapshots,
    items: inDeck ? queue.items.filter((item) => inDeck.has(item.palaceId)) : queue.items,
    heldBack: heldBackNote(queue),
    decks: groupDueItemsByDeck(queue.items, palaceRows),
  };
}

/** Every due stop across the palaces, one card at a time: cue, reveal, rate. */
/** `deck` is the atlas path of the deck to start on ("" is Ungrouped), or null for every deck. */
export function LiteRecall({ version, deck = null }: { version: number; deck?: string | null }) {
  const [session, setSession] = useState<Session | null>(null);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  // What was typed on the last card revealed. While answers are being typed, the next field takes the cursor.
  const [typed, setTyped] = useState("");
  // The answer picked on the last card revealed, when it was asked with choices.
  const [picked, setPicked] = useState<Choice | null>(null);
  const [multipleChoice, setMultipleChoice] = useMultipleChoice();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  // Set by "Review them anyway": this visit goes past the day's limits.
  const [overLimit, setOverLimit] = useState(false);
  // The atlas path of the deck reviewed ("" is Ungrouped), or null for every deck. Back to all on leaving the tab.
  const [deckPath, setDeckPath] = useState<string | null>(deck);
  const sessionId = useMemo(() => crypto.randomUUID(), []);
  // On the clock of event.timeStamp (performance.now), which the clicks below stamp.
  const shownAt = useRef(0);
  const revealedAt = useRef(0);
  // The last rating and the stop as it was before it, so a mis-tap can be taken back.
  const [undo, setUndo] = useState<{ item: GlobalDueItem; before: Locus; rating: RecallRating; requeued: boolean } | null>(
    null,
  );

  const undoRating = async () => {
    if (!undo || busy || !session) return;
    setBusy(true);
    setError(null);
    const repo = getPalaceRepository();
    try {
      const fresh = (await repo.loadPalace(undo.item.palaceId)) ?? session.snapshots.get(undo.item.palaceId)!;
      // Only the schedule goes back: anything else edited since the rating is kept.
      const next = {
        ...fresh,
        loci: fresh.loci.map((locus) =>
          locus.id === undo.item.locusId ? { ...locus, ...reviewStateOf(undo.before) } : locus,
        ),
      };
      await repo.savePalace(next);
      session.snapshots.set(undo.item.palaceId, next);
      // shortcut: the undone rating stays in the analytics log and its counts; this event says so.
      await repo.appendAnalyticsEvents([
        createAnalyticsEvent({
          eventType: "walk_rating_undone",
          eventGroup: "review",
          sessionId,
          palaceId: undo.item.palaceId,
          routeId: undo.item.routeId,
          nodeId: undo.item.nodeId,
          payload: { rating: undo.rating, locusId: undo.item.locusId, routeName: undo.item.routeName, slot: undo.item.slot },
        }),
      ]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return;
    } finally {
      setBusy(false);
    }
    // The copy queued for its learning step goes too; it was the last thing added.
    if (undo.requeued) session.items.pop();
    setUndo(null);
    setIndex((i) => i - 1);
    setRevealed(false);
    shownAt.current = performance.now();
  };
  /** Take the card shown out of this session and out of review: until tomorrow, or until resumed. */
  const hold = async (held: GlobalDueItem, change: Pick<Locus, "suspended" | "buriedUntil">) => {
    if (busy || !session) return;
    setBusy(true);
    setError(null);
    const repo = getPalaceRepository();
    try {
      const fresh = (await repo.loadPalace(held.palaceId)) ?? session.snapshots.get(held.palaceId)!;
      const next = {
        ...fresh,
        loci: fresh.loci.map((locus) => (locus.id === held.locusId ? { ...locus, ...change } : locus)),
      };
      await repo.savePalace(next);
      session.snapshots.set(held.palaceId, next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return;
    } finally {
      setBusy(false);
    }
    // The stop is out, so every card of it still queued goes: this one and any after it.
    setSession(
      (current) =>
        current && {
          ...current,
          items: current.items.filter((queued, at) => at < index || queued.locusId !== held.locusId),
        },
    );
    setUndo(null);
    setRevealed(false);
    shownAt.current = performance.now();
  };
  const undoButton = undo ? (
    <button
      type="button"
      disabled={busy}
      onClick={() => void undoRating()}
      className="h-11 rounded-md border border-zinc-700 px-4 text-sm text-zinc-300"
    >
      Undo last rating
    </button>
  ) : null;

  useEffect(() => {
    let live = true;
    setSession(null);
    void loadDue(overLimit, deckPath).then((loaded) => {
      if (!live) return;
      setSession(loaded);
      setIndex(0);
      setRevealed(false);
      setUndo(null);
      shownAt.current = performance.now();
    });
    return () => {
      live = false;
    };
  }, [version, reload, overLimit, deckPath]);

  const item = session?.items[index];
  const editorSnapshot = item && session.snapshots.get(item.palaceId)?.palace.editorSnapshot;
  const picture = useMemo(
    () => (item ? savedPicturePart(editorSnapshot, item.nodeId) : null),
    [editorSnapshot, item],
  );

  const itemSnap = item && session.snapshots.get(item.palaceId);
  const choices =
    multipleChoice && item && itemSnap
      ? choicesFor(item, itemSnap.loci, itemSnap.nodes, `${sessionId}:${index}:${item.locusId}:${item.slot}`)
      : null;

  if (!session) return <Loading />;
  const deckOptions = flattenDecks(session.decks);
  const deckName = deckOptions.find(({ deck }) => deck.path === deckPath)?.deck.name ?? deckPath;
  const deckPicker =
    deckOptions.length > 0 ? (
      <select
        aria-label="Deck"
        value={deckPath === null ? "" : `deck:${deckPath}`}
        onChange={(event) => setDeckPath(event.target.value ? event.target.value.slice("deck:".length) : null)}
        className="h-11 min-w-0 max-w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-100"
      >
        <option value="">All decks · {deckOptions.filter(({ depth }) => depth === 0).reduce((n, { deck }) => n + deck.dueCount, 0)}</option>
        {deckOptions.map(({ deck, depth }) => (
          <option key={`${depth}:${deck.path}:${deck.name}`} value={`deck:${deck.path}`}>
            {"\u00a0\u00a0".repeat(depth)}
            {deck.name} · {deck.dueCount}
          </option>
        ))}
        {/* A deck opened from Palaces with nothing due still shows as picked. */}
        {deckPath !== null && !deckOptions.some(({ deck }) => deck.path === deckPath) ? (
          <option value={`deck:${deckPath}`}>{deckName} · 0</option>
        ) : null}
      </select>
    ) : null;
  if (!item) {
    const where = deckPath === null ? "" : ` in ${deckName}`;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        {deckPicker}
        <p className="text-sm text-zinc-400">
          {index > 0 ? `Done: ${index} reviewed. Nothing else is due${where}.` : `Nothing is due${where}.`}
        </p>
        <button
          type="button"
          onClick={() => setReload((n) => n + 1)}
          className="h-11 rounded-md border border-zinc-700 px-5 text-sm text-zinc-200"
        >
          Check again
        </button>
        {session.heldBack ? (
          <>
            <p className="text-sm text-zinc-500">{session.heldBack}</p>
            <button
              type="button"
              onClick={() => setOverLimit(true)}
              className="h-11 rounded-md border border-zinc-700 px-5 text-sm text-zinc-200"
            >
              Review them anyway
            </button>
          </>
        ) : null}
        {undoButton}
        {error ? <p className="text-sm text-red-300">{error}</p> : null}
      </div>
    );
  }
  const snap = session.snapshots.get(item.palaceId)!;
  const card = cardFor(item, snap);
  const node = snap.nodes.find((candidate) => candidate.id === item.nodeId);
  const typedTarget = typedAnswerFor(item.slot, node?.title ?? "", node?.storeRole === "event" ? node.address : null, item.locusLabel);
  const scheduleOf = (locus: Locus | undefined) => (item.slot ? locus?.slotSchedules?.[item.slot] : locus);
  // When each rating would bring the card back, shown on its button.
  const stop = snap.loci.find((locus) => locus.id === item.locusId);
  const shownIso = new Date().toISOString();
  const gapFor = (rating: RecallRating) => {
    const next = stop && scheduleOf(rateStopCard(stop, item.slot, rating, shownIso, loadFsrs()))?.nextReviewAt;
    return next ? formatGap(shownIso, next) : "";
  };

  const reveal = (at: number) => {
    revealedAt.current = at;
    setRevealed(true);
  };

  const rate = async (rating: RecallRating, at: number) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const repo = getPalaceRepository();
    const ratedAt = new Date().toISOString();
    try {
      // Read the palace again, so a save made since this session loaded is not overwritten.
      const fresh = (await repo.loadPalace(item.palaceId)) ?? snap;
      const next = {
        ...fresh,
        loci: fresh.loci.map((locus) =>
          locus.id === item.locusId ? rateStopCard(locus, item.slot, rating, ratedAt, loadFsrs()) : locus,
        ),
      };
      await repo.savePalace(next);
      session.snapshots.set(item.palaceId, next);
      // A card on its learning steps is asked again in this session, after the rest of the queue.
      const schedule = scheduleOf(next.loci.find((locus) => locus.id === item.locusId));
      const requeued = isLearning(schedule);
      if (requeued) session.items.push({ ...item, nextReviewAt: schedule!.nextReviewAt! });
      const before = fresh.loci.find((locus) => locus.id === item.locusId);
      setUndo(before ? { item, before, rating, requeued } : null);
      await repo.appendAnalyticsEvents([
        createAnalyticsEvent({
          eventType: "walk_recall_rated",
          eventGroup: "review",
          sessionId,
          palaceId: item.palaceId,
          routeId: item.routeId,
          nodeId: item.nodeId,
          payload: {
            rating,
            ratingValue: RECALL_RATING_VALUES[rating],
            ratedAt,
            locusId: item.locusId,
            routeName: item.routeName,
            nodeTitle: item.nodeTitle,
            slot: item.slot,
            timeToRevealMs: Math.round(revealedAt.current - shownAt.current),
            timeFromRevealToRatingMs: Math.round(at - revealedAt.current),
          },
        }),
      ]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return;
    } finally {
      setBusy(false);
    }
    setIndex((i) => i + 1);
    setRevealed(false);
    shownAt.current = at;
  };

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-4">
      {deckPicker}
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-zinc-400">
          {index + 1} of {session.items.length} · {item.palaceName}
        </p>
        <button
          type="button"
          aria-pressed={multipleChoice}
          onClick={() => setMultipleChoice(!multipleChoice)}
          className="h-9 shrink-0 rounded-md border border-zinc-700 px-3 text-sm text-zinc-300"
        >
          Choices {multipleChoice ? "on" : "off"}
        </button>
      </div>
      {/* Which stop is asked: the one thing an unlabelled stop's card cannot be answered without. */}
      <p className="text-xl font-medium text-zinc-100">
        {item.routeName} · {dueStopName(item.locusLabel, item.slot, item.stopNumber)}
      </p>
      <p className="text-2xl leading-snug text-zinc-100"><MathText text={card.cue || hiddenStopCue(item.locusLabel)} /></p>
      {/* Asked with the label: with the answer when the card asks the other way round. */}
      {item.slot === "reverse" && !revealed ? null : (
        <CueMedia key={`cue:${index}:${item.locusId}:${item.slot}`} html={stop?.cueMedia} />
      )}
      <p className="text-base text-zinc-300">
        <MathText text={card.prompt} />
      </p>
      {picture?.src ? (
        <OccludedPicture
          part={picture}
          src={picture.src}
          askedNodeId={item.nodeId}
          hiddenNodeIds={new Set(snap.loci.filter((locus) => locus.routeId === item.routeId).map((locus) => locus.nodeId))}
          revealed={revealed || asksForLabel(item.slot)}
        />
      ) : null}
      {revealed ? (
        <>
          {picked ? (
            <p className="text-lg">
              <ChoiceResult picked={picked} rightId={item.locusId} />
            </p>
          ) : typed && typedTarget ? (
            <p className="text-lg text-zinc-100">
              <TypedAnswerResult typed={typed} expected={typedTarget} slot={item.slot} />
            </p>
          ) : null}
          <p className="rounded-md border border-zinc-800 bg-zinc-900 p-4 text-xl leading-relaxed text-zinc-100">
            <MathText text={card.answer} />
          </p>
          <NoteSounds html={node?.content} className="w-full shrink-0" />
          <div className="mt-auto grid grid-cols-4 gap-2">
            {RATINGS.map(({ rating, label, tone }) => (
              <button
                key={rating}
                type="button"
                disabled={busy}
                aria-label={`${label}, back in ${gapFor(rating)}`}
                onClick={(event) => void rate(rating, event.timeStamp)}
                className={`flex h-14 flex-col items-center justify-center rounded-md text-base font-medium ${tone}`}
              >
                {label}
                <span className="text-xs font-normal opacity-75">{gapFor(rating)}</span>
              </button>
            ))}
          </div>
        </>
      ) : choices ? (
        <div className="mt-auto">
          <ChoiceButtons
            choices={choices}
            onPick={(choice, at) => {
              setPicked(choice);
              setTyped("");
              reveal(at);
            }}
          />
        </div>
      ) : (
        <form
          // Every card starts with an empty field, also one asked again or after a skip.
          key={`${index}:${item.locusId}:${item.slot}`}
          className="mt-auto flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const text = new FormData(event.currentTarget).get("answer");
            setTyped(typeof text === "string" ? text.trim() : "");
            setPicked(null);
            reveal(event.timeStamp);
          }}
        >
          {typedTarget ? (
            <input
              {...TYPED_ANSWER_FIELD}
              autoFocus={!!typed}
              enterKeyHint="done"
              className="h-12 rounded-md border border-zinc-700 bg-zinc-900 px-3 text-base text-zinc-100 placeholder:text-zinc-500"
            />
          ) : null}
          <button type="submit" className="h-12 rounded-md bg-violet-600 text-base font-medium text-white">
            Show answer
          </button>
        </form>
      )}
      {isLeech(scheduleOf(stop)) ? (
        <p className="text-sm text-amber-300">
          Leech: failed {scheduleOf(stop)!.lapses} times after you knew it. Re-encode it on the desktop, or suspend it.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {undoButton}
        <button
          type="button"
          disabled={busy}
          onClick={() => void hold(item, { buriedUntil: startOfTomorrow() })}
          className="h-11 rounded-md border border-zinc-700 px-4 text-sm text-zinc-300"
        >
          Skip today
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void hold(item, { suspended: true })}
          className="h-11 rounded-md border border-zinc-700 px-4 text-sm text-zinc-300"
        >
          Suspend
        </button>
      </div>
      {error ? <p className="text-sm text-red-300">{error}</p> : null}
    </div>
  );
}
