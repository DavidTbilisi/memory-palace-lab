import { ChevronLeft, ChevronRight, Eye, Footprints, PencilLine, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { ChoiceButtons, ChoiceResult, useMultipleChoice } from "./MultipleChoice";
import { CueMedia } from "./CueMedia";
import { NoteSoundButton } from "./NoteSounds";
import { MathText } from "./MathText";
import { TYPED_ANSWER_FIELD, TypedAnswerResult } from "./TypedAnswerResult";
import { usePalaceStore } from "../store/palaceStore";
import { routeColorHex } from "../domain/services/routeBuilder";
import { sectionNameAt } from "../domain/services/routeSections";
import { routeIndexOfWalkStep, walkOrderedLoci } from "../domain/services/walkService";
import { resolveMemoryNodeTitle } from "../canvas/readShapeText";
import type { NedfEncoding, RecallRating } from "../domain/entities/types";
import {
  cardLabel,
  cardOperation,
  isSlotFilled,
  isTimelineCard,
  nedfCardText,
  normalizeNedf,
  reverseCardText,
  timelineCardText,
} from "../domain/services/nedf";
import type { MemoryPalaceMeta } from "../canvas/memoryMeta";
import { isMemoryNodeShape } from "../canvas/memoryNodeShape";
import { canvasConfusionEdges } from "../canvas/confusionLinks";
import { clozeCardText, isClozeCard } from "../domain/services/cloze";
import { confusionNeighbours } from "../domain/services/confusion";
import { choicesFor, type Choice } from "../domain/services/multipleChoice";
import { typedAnswerFor } from "../domain/services/typedAnswer";
import { asksForLabel, hiddenStopCue } from "../domain/services/walkReveal";

type Props = {
  onHoverHintChange?: (hint: string | null) => void;
};

type NodeReviewState = {
  title: string;
  content: string;
  /** The note as saved, for the sounds in it. */
  noteHtml: string | undefined;
  nedf: NedfEncoding | null;
  /** Set on a timeline event: its date, and the learner's image for it once renamed. */
  timeline: { date: string; dateImage: string | null } | null;
};

function stripHtml(value: string) {
  return value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function resolveCurrentNodeReviewState(
  nodeId: string | null,
  editorRef: ReturnType<typeof usePalaceStore.getState>["editorRef"],
  snapshotNodes: ReturnType<typeof usePalaceStore.getState>["nodes"],
): NodeReviewState {
  if (!nodeId) return { title: "No node", content: "", noteHtml: undefined, nedf: null, timeline: null };
  if (editorRef) {
    let found: NodeReviewState | null = null;
    let dateImage: string | null = null;
    for (const id of editorRef.getCurrentPageShapeIds()) {
      const shape = editorRef.getShape(id);
      if (!isMemoryNodeShape(shape)) continue;
      const meta = shape.meta as MemoryPalaceMeta;
      if (meta.mpPairNodeId === nodeId && meta.mpStoreRole === "date-image") {
        const title = resolveMemoryNodeTitle(shape).trim();
        // A placeholder is not the learner's image, so a card does not show or ask for it.
        if (title && title !== meta.mpPlaceholder?.trim()) dateImage = title;
      }
      if (meta.mpNodeId !== nodeId) continue;
      found = {
        title: resolveMemoryNodeTitle(shape),
        content: stripHtml(meta.mpContent?.trim() || ""),
        noteHtml: meta.mpContent,
        nedf: normalizeNedf(meta.mpNedf),
        timeline: meta.mpStoreRole === "event" && meta.mpAddress ? { date: meta.mpAddress, dateImage: null } : null,
      };
    }
    if (found) return found.timeline ? { ...found, timeline: { ...found.timeline, dateImage } } : found;
  }
  const snapshotNode = snapshotNodes.find((node) => node.id === nodeId);
  return {
    title: snapshotNode?.title || nodeId.slice(0, 8),
    content: stripHtml(snapshotNode?.content?.trim() || ""),
    noteHtml: snapshotNode?.content,
    nedf: normalizeNedf(snapshotNode?.nedf),
    timeline:
      snapshotNode?.storeRole === "event" && snapshotNode.address ? { date: snapshotNode.address, dateImage: null } : null,
  };
}

function RecallRatingButtons({
  onHoverHintChange,
}: {
  onHoverHintChange?: (hint: string | null) => void;
}) {
  const rateWalkRecall = usePalaceStore((s) => s.rateWalkRecall);

  return (
    <div className="flex items-center justify-end gap-1">
      <Button
        size="sm"
        variant="outline"
        type="button"
        className="border-rose-800/70 bg-rose-950/30 text-rose-100 hover:bg-rose-900/40"
        onClick={() => rateWalkRecall("again")}
        onMouseEnter={() => onHoverHintChange?.("Rate recall as Again. This marks a miss; the stop is due again in 10 minutes.")}
        onMouseLeave={() => onHoverHintChange?.(null)}
      >
        1 Again
      </Button>
      <Button
        size="sm"
        variant="outline"
        type="button"
        className="border-amber-800/70 bg-amber-950/30 text-amber-100 hover:bg-amber-900/40"
        onClick={() => rateWalkRecall("hard")}
        onMouseEnter={() => onHoverHintChange?.("Rate recall as Hard. You got there, but with friction.")}
        onMouseLeave={() => onHoverHintChange?.(null)}
      >
        2 Hard
      </Button>
      <Button
        size="sm"
        variant="outline"
        type="button"
        className="border-emerald-800/70 bg-emerald-950/30 text-emerald-100 hover:bg-emerald-900/40"
        onClick={() => rateWalkRecall("good")}
        onMouseEnter={() => onHoverHintChange?.("Rate recall as Good. Stable retrieval with acceptable effort.")}
        onMouseLeave={() => onHoverHintChange?.(null)}
      >
        3 Good
      </Button>
      <Button
        size="sm"
        variant="outline"
        type="button"
        className="border-cyan-800/70 bg-cyan-950/30 text-cyan-100 hover:bg-cyan-900/40"
        onClick={() => rateWalkRecall("easy")}
        onMouseEnter={() => onHoverHintChange?.("Rate recall as Easy. Fast, clean retrieval with low effort.")}
        onMouseLeave={() => onHoverHintChange?.(null)}
      >
        4 Easy
      </Button>
    </div>
  );
}

export function WalkModeBar({ onHoverHintChange }: Props) {
  const walkOpen = usePalaceStore((s) => s.walkOpen);
  const setWalkOpen = usePalaceStore((s) => s.setWalkOpen);
  const walkRecallMode = usePalaceStore((s) => s.walkRecallMode);
  const setWalkRecallMode = usePalaceStore((s) => s.setWalkRecallMode);
  const walkCueOnly = usePalaceStore((s) => s.walkCueOnly);
  const setWalkCueOnly = usePalaceStore((s) => s.setWalkCueOnly);
  const walkAnswerRevealed = usePalaceStore((s) => s.walkAnswerRevealed);
  const walkStepRated = usePalaceStore((s) => s.walkStepRated);
  const walkStepEnteredAt = usePalaceStore((s) => s.walkStepEnteredAt);
  const revealWalkAnswer = usePalaceStore((s) => s.revealWalkAnswer);
  const rateWalkRecall = usePalaceStore((s) => s.rateWalkRecall);
  const undoWalkRating = usePalaceStore((s) => s.undoWalkRating);
  const canUndoRating = usePalaceStore((s) => !!s.walkUndo && s.walkUndo.sessionId === s.walkSessionId);
  const walkNext = usePalaceStore((s) => s.walkNext);
  const walkPrev = usePalaceStore((s) => s.walkPrev);
  const setWalkIndex = usePalaceStore((s) => s.setWalkIndex);
  const routes = usePalaceStore((s) => s.routes);
  const walkRouteId = usePalaceStore((s) => s.walkRouteId);
  const setWalkRoute = usePalaceStore((s) => s.setWalkRoute);
  const loci = usePalaceStore((s) => s.loci);
  const walkIndex = usePalaceStore((s) => s.walkIndex);
  const walkDirection = usePalaceStore((s) => s.walkDirection);
  const walkSlot = usePalaceStore((s) => s.walkSlot);
  const editorRef = usePalaceStore((s) => s.editorRef);
  const snapshotNodes = usePalaceStore((s) => s.nodes);
  const snapshotEdges = usePalaceStore((s) => s.edges);
  const startRedraw = usePalaceStore((s) => s.startRedraw);
  const redrawing = usePalaceStore((s) => s.redraw !== null);

  const effectiveRouteId = walkRouteId ?? routes[0]?.id ?? null;
  const currentRouteLoci = useMemo(
    () =>
      walkOrderedLoci(
        effectiveRouteId ? loci.filter((locus) => locus.routeId === effectiveRouteId) : [],
        walkDirection,
      ),
    [effectiveRouteId, loci, walkDirection],
  );
  const count = currentRouteLoci.length;
  const currentLocus = currentRouteLoci[walkIndex] ?? null;
  const sectionName = useMemo(() => {
    const routeOrder = walkDirection === "reverse" ? [...currentRouteLoci].reverse() : currentRouteLoci;
    return sectionNameAt(routeOrder, routeIndexOfWalkStep(walkIndex, routeOrder.length, walkDirection));
  }, [currentRouteLoci, walkDirection, walkIndex]);
  const routeIndex = routes.findIndex((route) => route.id === effectiveRouteId);
  const route = routeIndex >= 0 ? routes[routeIndex]! : null;
  const routeColor = route ? routeColorHex(route, routeIndex) : undefined;

  const nodeState = useMemo(
    () => resolveCurrentNodeReviewState(currentLocus?.nodeId ?? null, editorRef, snapshotNodes),
    [currentLocus?.nodeId, editorRef, snapshotNodes],
  );

  // The node's confusion neighbour, named on its Distinguisher card. With several, the first by title.
  const neighbourTitle = useMemo(() => {
    const nodeId = currentLocus?.nodeId;
    if (!nodeId) return undefined;
    const edges = editorRef ? canvasConfusionEdges(editorRef) : snapshotEdges;
    const titles = confusionNeighbours(edges, nodeId)
      .map((id) => resolveCurrentNodeReviewState(id, editorRef, snapshotNodes).title)
      .sort((a, b) => a.localeCompare(b));
    return titles[0];
  }, [currentLocus?.nodeId, editorRef, snapshotNodes, snapshotEdges]);

  // A card asks its own question (an NEDF slot, a timeline direction, a cloze blank, a reverse); a stop
  // without cards keeps the classic cue.
  const card = isClozeCard(walkSlot)
    ? clozeCardText(walkSlot, nodeState.title, nodeState.content)
    : walkSlot === "reverse"
      ? reverseCardText(nodeState.title, currentLocus?.label ?? "", nodeState.content)
      : isTimelineCard(walkSlot)
        ? nodeState.timeline
          ? timelineCardText(walkSlot, { title: nodeState.title, ...nodeState.timeline })
          : null
        : walkSlot && isSlotFilled(nodeState.nedf, walkSlot)
          ? nedfCardText(walkSlot, nodeState.nedf!, nodeState.title, neighbourTitle)
          : null;
  // Until the answer is revealed, the stop names only its place, never the node stored there.
  const hiding = walkRecallMode && !walkAnswerRevealed;
  const labelHidden = hiding && asksForLabel(walkSlot);
  const cueText = card
    ? card.cue
    : hiding
      ? hiddenStopCue(currentLocus?.label)
      : walkCueOnly
        ? nodeState.title
        : currentLocus?.label?.trim() || nodeState.title;
  const answerText = card
    ? card.answer
    : walkCueOnly
      ? nodeState.content || nodeState.title
      : [nodeState.title, nodeState.content].filter(Boolean).join(" - ");
  const promptText = card
    ? card.prompt
    : walkCueOnly
      ? "Recall what is stored here and what it means, then reveal."
      : "Use the locus cue first, then reveal the full answer.";
  const progressPct = count > 0 ? Math.round(((walkIndex + 1) / count) * 100) : 0;
  const waitingForRating = walkRecallMode && !walkStepRated;

  // The last answer typed and the visit to a stop it was typed on, so it shows only there. While
  // answers are being typed, the next stop's field takes the cursor.
  const [typed, setTyped] = useState<{ step: string | null; text: string } | null>(null);
  const revealForm = useRef<HTMLFormElement>(null);
  const typedTarget = currentLocus ? typedAnswerFor(walkSlot, nodeState.title, nodeState.timeline?.date, currentLocus.label) : null;
  const typedHere = typed?.text && typed.step === walkStepEnteredAt ? typed.text : null;
  // With choices on, a hidden stop is answered by picking one of up to 4; the pick shows on the reveal.
  const [multipleChoice, setMultipleChoice] = useMultipleChoice();
  const [picked, setPicked] = useState<{ step: string | null; choice: Choice } | null>(null);
  const pickedHere = picked && picked.step === walkStepEnteredAt ? picked.choice : null;
  const choices = useMemo(
    () =>
      hiding && multipleChoice && currentLocus
        ? choicesFor(
            { locusId: currentLocus.id, routeId: currentLocus.routeId, slot: walkSlot },
            loci,
            snapshotNodes,
            walkStepEnteredAt ?? currentLocus.id,
          )
        : null,
    [hiding, multipleChoice, currentLocus, walkSlot, loci, snapshotNodes, walkStepEnteredAt],
  );
  const pick = (choice: Choice) => {
    setPicked({ step: walkStepEnteredAt, choice });
    revealWalkAnswer();
  };

  useEffect(() => {
    if (!walkOpen) return;
    const ratingByKey: Record<string, RecallRating> = {
      "1": "again",
      "2": "hard",
      "3": "good",
      "4": "easy",
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.isContentEditable) return;
      const tagName = target?.tagName;
      if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") return;

      if (event.key === "Escape") {
        event.preventDefault();
        setWalkOpen(false);
        return;
      }
      if (event.key === "ArrowRight") {
        event.preventDefault();
        walkNext();
        return;
      }
      if (event.key === "ArrowLeft") {
        event.preventDefault();
        walkPrev();
        return;
      }
      if (event.key === " ") {
        if (walkRecallMode && !walkAnswerRevealed) {
          event.preventDefault();
          // Through the form, so an answer typed before the click away from its field is checked.
          revealForm.current?.requestSubmit();
        }
        return;
      }

      if (event.key === "u" || event.key === "U") {
        event.preventDefault();
        undoWalkRating();
        return;
      }

      if (walkRecallMode && !walkAnswerRevealed) {
        const choice = choices?.[Number(event.key) - 1];
        if (choice) {
          event.preventDefault();
          setPicked({ step: walkStepEnteredAt, choice });
          revealWalkAnswer();
        }
        return;
      }
      const rating = ratingByKey[event.key];
      if (!rating) return;
      event.preventDefault();
      rateWalkRecall(rating);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    choices,
    revealWalkAnswer,
    walkStepEnteredAt,
    rateWalkRecall,
    undoWalkRating,
    setWalkOpen,
    walkAnswerRevealed,
    walkNext,
    walkOpen,
    walkPrev,
    walkRecallMode,
  ]);

  return (
    <div
      className={`flex items-center gap-2 overflow-hidden border-b px-2 py-1.5 transition-colors ${
        // During a walk the bar wraps rather than squeeze the cue away, as it did beside open side panels.
        walkOpen ? "flex-wrap border-violet-700 bg-violet-950/40" : "border-zinc-800 bg-zinc-900/90"
      }`}
    >
      <Button
        size="sm"
        variant={walkOpen ? "default" : "secondary"}
        type="button"
        aria-label="Toggle walk mode"
        onClick={() => setWalkOpen(!walkOpen)}
        onMouseEnter={() =>
          onHoverHintChange?.("Walk mode: step through loci in the selected route for recall practice.")
        }
        onMouseLeave={() => onHoverHintChange?.(null)}
      >
        <Footprints className="h-4 w-4" />
        Walk {walkOpen ? "on" : "off"}
      </Button>
      {/* Picked before a walk; during one the bar needs its width for the cue. */}
      {routes.length > 0 && !walkOpen ? (
        <div className="flex min-w-0 shrink-0 items-center gap-1.5">
          <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: routeColor }} />
          <select
            aria-label="Walk route"
            value={effectiveRouteId ?? ""}
            onChange={(event) => setWalkRoute(event.target.value || null)}
            onMouseEnter={() => onHoverHintChange?.("Route to walk: Walk on starts at its first stop.")}
            onMouseLeave={() => onHoverHintChange?.(null)}
            className="h-8 max-w-44 truncate rounded-md border border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-100"
          >
            {routes.map((route) => (
              <option key={route.id} value={route.id}>
                {route.name}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="secondary"
            type="button"
            disabled={count === 0 || redrawing}
            onClick={() => effectiveRouteId && startRedraw(effectiveRouteId)}
            onMouseEnter={() =>
              onHoverHintChange?.("Redraw: cover the palace, draw this route's stops from memory, then compare and mark each one.")
            }
            onMouseLeave={() => onHoverHintChange?.(null)}
          >
            <PencilLine className="h-4 w-4" />
            Redraw
          </Button>
        </div>
      ) : null}
      {walkOpen ? (
        <>
          <Button
            size="sm"
            type="button"
            variant={walkRecallMode ? "default" : "secondary"}
            aria-pressed={walkRecallMode}
            onClick={() => setWalkRecallMode(!walkRecallMode)}
            onMouseEnter={() => onHoverHintChange?.("Recall-first: hide the answer until you explicitly reveal it.")}
            onMouseLeave={() => onHoverHintChange?.(null)}
          >
            Recall-first
          </Button>
          <Button
            size="sm"
            type="button"
            variant={walkCueOnly ? "secondary" : "ghost"}
            disabled={!walkRecallMode}
            onClick={() => setWalkCueOnly(!walkCueOnly)}
            onMouseEnter={() =>
              onHoverHintChange?.("Cue-only: use the node title as the prompt and keep the fuller explanation hidden.")
            }
            onMouseLeave={() => onHoverHintChange?.(null)}
          >
            Cue only
          </Button>
          <Button
            size="sm"
            type="button"
            variant={multipleChoice ? "secondary" : "ghost"}
            aria-pressed={multipleChoice}
            disabled={!walkRecallMode}
            onClick={() => setMultipleChoice(!multipleChoice)}
            onMouseEnter={() =>
              onHoverHintChange?.("Choices: pick the answer from 4 stops of this palace instead of recalling it. Keys 1-4 pick.")
            }
            onMouseLeave={() => onHoverHintChange?.(null)}
          >
            Choices
          </Button>

          <div className="flex min-w-72 flex-1 flex-col gap-1 overflow-hidden">
            <div className="flex min-w-0 items-center gap-2 overflow-hidden">
              <span className="rounded bg-violet-700/70 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-violet-100">
                {walkRecallMode ? "Recall-first" : "Walk active"}
              </span>
              <span className="hidden min-w-0 max-w-48 items-center gap-1.5 rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300 sm:inline-flex">
                <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: routeColor }} />
                <span className="truncate">{route?.name ?? "No route"}</span>
              </span>
              <span className="rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300">
                Step {count ? walkIndex + 1 : 0}/{count}
              </span>
              {card && walkSlot ? (
                <span
                  data-testid="walk-slot"
                  className="rounded bg-emerald-900/60 px-2 py-0.5 text-[11px] font-medium text-emerald-200"
                  title={`${isTimelineCard(walkSlot) ? "Timeline " : isClozeCard(walkSlot) || walkSlot === "reverse" ? "" : "NEDF "}${cardLabel(walkSlot)} card`}
                >
                  {cardOperation(walkSlot)}
                </span>
              ) : null}
              {sectionName ? (
                <span
                  data-testid="walk-section"
                  className="min-w-0 max-w-40 truncate rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300"
                  title={`Section: ${sectionName}`}
                >
                  {sectionName}
                </span>
              ) : null}
              {walkDirection === "reverse" ? (
                <span
                  data-testid="walk-direction-reverse"
                  className="rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300"
                  title="This walk visits the stops from last to first"
                >
                  Reverse
                </span>
              ) : null}
              {currentLocus?.label?.trim() && !labelHidden ? (
                <span className="hidden min-w-0 max-w-52 truncate rounded bg-zinc-900/70 px-2 py-0.5 text-[11px] text-zinc-400 md:inline-flex">
                  Locus: {currentLocus.label}
                </span>
              ) : null}
              {count > 0 ? (
                <div className="ml-1 flex items-center gap-1" aria-label="Walk progress">
                  {currentRouteLoci.map((locus, idx) => {
                    const active = idx === walkIndex;
                    const visited = idx < walkIndex;
                    const name = `${idx + 1}${locus.label && !(active && labelHidden) ? `: ${locus.label}` : ""}`;
                    return (
                      <button
                        key={locus.id}
                        type="button"
                        data-testid={`walk-progress-dot-${idx}`}
                        data-active={active}
                        aria-label={`Jump to step ${name}`}
                        title={`Step ${name}`}
                        disabled={waitingForRating}
                        onClick={() => setWalkIndex(idx)}
                        className={`h-2 w-2 rounded-full transition-all ${
                          active
                            ? "bg-violet-300 ring-2 ring-violet-400/60 scale-125"
                            : visited
                              ? "bg-violet-600"
                              : "bg-zinc-700 hover:bg-zinc-600"
                        } ${waitingForRating ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}
                      />
                    );
                  })}
                </div>
              ) : null}
            </div>

            <div className="flex min-w-0 items-start gap-2 overflow-hidden">
              {/* Asked with the label: with the answer when the card asks the other way round. */}
              {walkSlot === "reverse" && hiding ? null : (
                <CueMedia compact key={`cue:${walkStepEnteredAt}`} html={currentLocus?.cueMedia} />
              )}
              <div className="min-w-0 flex-1">
                <div id="walk-cue" title={cueText} className="truncate text-sm font-semibold text-violet-100">
                  <MathText text={cueText || "No cue"} />
                </div>
                <div
                  id="walk-answer"
                  title={walkRecallMode && !walkAnswerRevealed ? promptText : answerText}
                  className="h-5 min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-xs leading-5 text-zinc-300"
                >
                  {!hiding && pickedHere && currentLocus ? (
                    <>
                      <ChoiceResult picked={pickedHere} rightId={currentLocus.id} />
                      {" · "}
                    </>
                  ) : !hiding && typedHere && typedTarget ? (
                    <>
                      <TypedAnswerResult typed={typedHere} expected={typedTarget} slot={walkSlot} />
                      {" · "}
                    </>
                  ) : null}
                  <MathText text={hiding ? promptText : answerText || "No saved answer on this node yet."} />
                </div>
              </div>
              {hiding ? null : <NoteSoundButton key={walkStepEnteredAt} html={nodeState.noteHtml} />}
              <div className="hidden h-1.5 w-28 shrink-0 overflow-hidden rounded-full bg-zinc-800 2xl:block">
                <div className="h-full bg-violet-400 transition-all" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-2 border-l border-zinc-800/80 pl-2">
            <div className="flex min-w-[12rem] justify-end md:min-w-[16rem] lg:min-w-[20rem]">
              {choices ? (
                <ChoiceButtons compact choices={choices} onPick={(choice) => pick(choice)} />
              ) : walkRecallMode && !walkAnswerRevealed ? (
                <form
                  // A new visit to a stop starts with an empty field.
                  key={walkStepEnteredAt}
                  ref={revealForm}
                  className="flex min-w-0 flex-1 items-center justify-end gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const text = new FormData(event.currentTarget).get("answer");
                    setTyped({ step: walkStepEnteredAt, text: typeof text === "string" ? text.trim() : "" });
                    revealWalkAnswer();
                  }}
                >
                  {typedTarget ? (
                    <Input
                      {...TYPED_ANSWER_FIELD}
                      autoFocus={!!typed?.text}
                      className="h-8 min-w-0 flex-1 text-xs"
                      // Back to the walk's own keys; a second Esc closes the walk.
                      onKeyDown={(event) => {
                        if (event.key === "Escape") event.currentTarget.blur();
                      }}
                      onMouseEnter={() =>
                        onHoverHintChange?.("Type what is stored here, then Enter: the reveal shows how it differs. You still rate it.")
                      }
                      onMouseLeave={() => onHoverHintChange?.(null)}
                    />
                  ) : null}
                  <Button
                    size="sm"
                    type="submit"
                    aria-label="Reveal answer"
                    className="shrink-0"
                    onMouseEnter={() => onHoverHintChange?.("Reveal the hidden answer for this step and unlock grading.")}
                    onMouseLeave={() => onHoverHintChange?.(null)}
                  >
                    <Eye className="h-4 w-4" />
                    Reveal
                  </Button>
                </form>
              ) : (
                <RecallRatingButtons onHoverHintChange={onHoverHintChange} />
              )}
            </div>

            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                type="button"
                aria-label="Undo the last rating"
                className="shrink-0"
                onClick={() => undoWalkRating()}
                disabled={!canUndoRating}
                onMouseEnter={() => onHoverHintChange?.("Take back the last rating and rate that stop again. (U)")}
                onMouseLeave={() => onHoverHintChange?.(null)}
              >
                <Undo2 className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                type="button"
                aria-label="Previous step"
                className="shrink-0"
                onClick={() => walkPrev()}
                disabled={walkIndex <= 0}
                onMouseEnter={() => onHoverHintChange?.("Previous locus in current route. (←)")}
                onMouseLeave={() => onHoverHintChange?.(null)}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                size="sm"
                variant="ghost"
                type="button"
                aria-label="Next step"
                className="shrink-0"
                onClick={() => walkNext()}
                disabled={count === 0 || walkIndex >= count - 1 || waitingForRating}
                onMouseEnter={() => onHoverHintChange?.("Next locus in current route. (→)")}
                onMouseLeave={() => onHoverHintChange?.(null)}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <div
            data-testid="walk-shortcut-hint"
            className="ml-1 hidden shrink-0 items-center gap-2 border-l border-zinc-800/60 pl-2 text-[10px] text-zinc-500 2xl:flex"
            aria-label="Walk mode keyboard shortcuts"
          >
            <span><kbd className="rounded bg-zinc-800 px-1 text-zinc-300">Space</kbd> Reveal</span>
            <span><kbd className="rounded bg-zinc-800 px-1 text-zinc-300">1-4</kbd> Rate</span>
            <span><kbd className="rounded bg-zinc-800 px-1 text-zinc-300">U</kbd> Undo</span>
            <span><kbd className="rounded bg-zinc-800 px-1 text-zinc-300">←/→</kbd> Nav</span>
            <span><kbd className="rounded bg-zinc-800 px-1 text-zinc-300">Esc</kbd> Close</span>
          </div>
        </>
      ) : null}
    </div>
  );
}
