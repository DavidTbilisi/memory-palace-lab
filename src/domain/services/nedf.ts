import {
  NEDF_SLOTS,
  TIMELINE_CARDS,
  type CardKey,
  type ClozeCard,
  type Locus,
  type MemoryNode,
  type NedfEncoding,
  type NedfSlot,
  type RecallRating,
  type SlotSchedule,
  type TimelineCard,
} from "../entities/types";
import { clozeCards, isClozeCard, withoutClozeMarks } from "./cloze";
import { discriminationChoices } from "./confusion";
import { rateSchedule } from "./fsrs";
import { isStopHeld, learningFields, newCardSchedule, normalizeLocusSchedule, type LocusScheduleState } from "./spacedRepetition";
import { parseTimelineDate } from "./timeline";

export const NEDF_SLOT_LABELS: Record<NedfSlot, string> = {
  nameHook: "Name-hook",
  essence: "Essence",
  distinguisher: "Distinguisher",
  failure: "Failure",
};

/** The memory operation each slot drills when it is reviewed. */
export const NEDF_SLOT_OPERATIONS: Record<NedfSlot, string> = {
  nameHook: "Recognition",
  essence: "Recall",
  distinguisher: "Discrimination",
  failure: "Diagnosis",
};

const CARD_LABELS: Record<Exclude<CardKey, ClozeCard>, string> = {
  ...NEDF_SLOT_LABELS,
  eventToDate: "Event → date",
  dateToEvent: "Date → event",
  reverse: "Reverse",
};

const CARD_OPERATIONS: Record<Exclude<CardKey, ClozeCard>, string> = {
  ...NEDF_SLOT_OPERATIONS,
  eventToDate: "Dating",
  dateToEvent: "Recall",
  reverse: "Answer → cue",
};

export function cardLabel(card: CardKey): string {
  return isClozeCard(card) ? `Cloze ${card.slice("cloze".length)}` : CARD_LABELS[card];
}

/** The memory operation each card drills; a timeline's two directions are both recall. */
export function cardOperation(card: CardKey): string {
  return isClozeCard(card) ? "Cloze" : CARD_OPERATIONS[card];
}

export function isCardKey(value: unknown): value is CardKey {
  return typeof value === "string" && (Object.keys(CARD_LABELS).includes(value) || isClozeCard(value));
}

export function isTimelineCard(card: CardKey | null | undefined): card is TimelineCard {
  return !!card && (TIMELINE_CARDS as readonly string[]).includes(card);
}

/**
 * What decides which cards a node reviews: its NEDF slots, whether it is a dated timeline event,
 * and the cloze blanks in its title. Null for a node that cannot be found, which reviews on its stop's own schedule.
 */
export type CardNode = { nedf?: NedfEncoding | null; timelineEvent?: boolean; cloze?: ClozeCard[] } | null | undefined;

/** A timeline event whose address still reads as a date reviews in both directions. */
export function isDatedTimelineEvent(node: Pick<MemoryNode, "storeRole" | "address">): boolean {
  return node.storeRole === "event" && !!parseTimelineDate(node.address ?? "");
}

export function cardNodeOf(node: Pick<MemoryNode, "title" | "nedf" | "storeRole" | "address"> | null | undefined): CardNode {
  if (!node) return null;
  return { nedf: node.nedf ?? null, timelineEvent: isDatedTimelineEvent(node), cloze: clozeCards(node.title) };
}

/** The cards a node reviews, in order: its filled NEDF slots, a timeline event's two directions, its cloze blanks. */
export function nodeCards(node: CardNode): CardKey[] {
  return [...filledNedfSlots(node?.nedf), ...(node?.timelineEvent ? TIMELINE_CARDS : []), ...(node?.cloze ?? [])];
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

function pair<K extends string>(value: unknown, first: K, second: K): Record<K, string> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const a = typeof raw[first] === "string" ? (raw[first] as string).trim() : "";
  const b = typeof raw[second] === "string" ? (raw[second] as string).trim() : "";
  if (!a && !b) return undefined;
  return { [first]: a, [second]: b } as Record<K, string>;
}

/**
 * Tolerant reader and normalizer: trims every field and drops empty ones. A half-written pair
 * (a prompt with no reason) is kept, so the inspector can show it, but it does not count as filled.
 * Returns `null` when nothing is left.
 */
export function normalizeNedf(value: unknown): NedfEncoding | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const nedf: NedfEncoding = {};
  const nameHook = text(raw.nameHook);
  if (nameHook) nedf.nameHook = nameHook;
  const essence = text(raw.essence);
  if (essence) nedf.essence = essence;
  const distinguisher = pair(raw.distinguisher, "prompt", "reason");
  if (distinguisher) nedf.distinguisher = distinguisher;
  const failure = pair(raw.failure, "scenario", "correction");
  if (failure) nedf.failure = failure;
  return Object.keys(nedf).length > 0 ? nedf : null;
}

/** Whether a slot is complete enough to review: text slots need text, pairs need both halves. */
export function isSlotFilled(nedf: NedfEncoding | null | undefined, slot: NedfSlot): boolean {
  if (!nedf) return false;
  switch (slot) {
    case "nameHook":
      return !!text(nedf.nameHook);
    case "essence":
      return !!text(nedf.essence);
    case "distinguisher":
      return !!text(nedf.distinguisher?.prompt) && !!text(nedf.distinguisher?.reason);
    case "failure":
      return !!text(nedf.failure?.scenario) && !!text(nedf.failure?.correction);
  }
}

export function filledNedfSlots(nedf: NedfEncoding | null | undefined): NedfSlot[] {
  return NEDF_SLOTS.filter((slot) => isSlotFilled(nedf, slot));
}

/** The slots a partly encoded node still lacks, reported rather than failed. */
export function unencodedNedfSlots(nedf: NedfEncoding | null | undefined): NedfSlot[] {
  return NEDF_SLOTS.filter((slot) => !isSlotFilled(nedf, slot));
}

/** A node with any slot filled is NEDF-encoded and reviews per slot. */
export function isNedfEncoded(nedf: NedfEncoding | null | undefined): boolean {
  return filledNedfSlots(nedf).length > 0;
}

/**
 * One reviewable card on a stop. `slot` is null for the card of a stop whose node has no cards of
 * its own (no NEDF slots, timeline directions or blanks), which reviews on the stop's own schedule.
 */
export interface StopCard {
  slot: CardKey | null;
  schedule: SlotSchedule;
}

function stopSchedule(stop: LocusScheduleState, nowIso: string): SlotSchedule {
  const normalized = normalizeLocusSchedule(stop, nowIso);
  return {
    interval: normalized.interval!,
    easeFactor: normalized.easeFactor!,
    repetitions: normalized.repetitions!,
    nextReviewAt: normalized.nextReviewAt!,
    lastReviewedAt: normalized.lastReviewedAt ?? null,
    ...learningFields(normalized),
  };
}

/**
 * Where a card's schedule stands. A slot never rated yet starts from the stop's schedule, so a new
 * stop comes due as it always has and an older stop's history carries over to its slots. The
 * reverse card starts as a new one: knowing an answer from its cue says little about the other way.
 */
function cardSchedule(locus: Locus, slot: CardKey, nowIso: string): SlotSchedule {
  return stopSchedule(locus.slotSchedules?.[slot] ?? (slot === "reverse" ? newCardSchedule(nowIso) : locus), nowIso);
}

/**
 * The cards a stop reviews: one per filled slot, or the stop's single schedule when its node has
 * none, with its reverse beside it when the stop is asked both ways and has a cue to ask for.
 */
export function stopCards(
  locus: Locus,
  node: CardNode,
  nowIso = new Date().toISOString(),
): StopCard[] {
  const slots = nodeCards(node);
  const card = (slot: CardKey): StopCard => ({ slot, schedule: cardSchedule(locus, slot, nowIso) });
  if (slots.length > 0) return slots.map(card);
  const forward: StopCard = { slot: null, schedule: stopSchedule(locus, nowIso) };
  return locus.bothWays && locus.label.trim() ? [forward, card("reverse")] : [forward];
}

const dueMs = (card: StopCard) => Date.parse(card.schedule.nextReviewAt);

/** The cards on a stop that are due now, most overdue first. */
export function dueStopCards(
  locus: Locus,
  node: CardNode,
  nowIso = new Date().toISOString(),
): StopCard[] {
  const now = Date.parse(nowIso);
  // A suspended or skipped stop has nothing due, which keeps it out of every queue and count.
  if (isStopHeld(locus, nowIso)) return [];
  return stopCards(locus, node, nowIso)
    .filter((card) => dueMs(card) <= now)
    .sort((a, b) => dueMs(a) - dueMs(b));
}

/**
 * The one card a walk asks at a stop: the most overdue, or when nothing is due the one that
 * comes due soonest. Ties keep the N·E·D·F order.
 */
export function walkCardFor(
  locus: Locus,
  node: CardNode,
  nowIso = new Date().toISOString(),
): StopCard {
  const cards = stopCards(locus, node, nowIso);
  return cards.reduce((best, card) => (dueMs(card) < dueMs(best) ? card : best), cards[0]!);
}

/** When the stop next has something to review: its earliest card. */
export function stopNextReviewAt(
  locus: Locus,
  node: CardNode,
  nowIso = new Date().toISOString(),
): string {
  return walkCardFor(locus, node, nowIso).schedule.nextReviewAt;
}

/**
 * Rate one card. A slot's rating moves only that slot's schedule (siblings are independent);
 * a stop without slots moves its own schedule as before.
 */
export function rateStopCard(
  locus: Locus,
  slot: CardKey | null,
  rating: RecallRating,
  ratedAtIso = new Date().toISOString(),
  fsrs = false,
): Locus {
  if (slot === null) return rateSchedule(locus, rating, ratedAtIso, fsrs);
  const start = cardSchedule(locus, slot, ratedAtIso);
  return {
    ...locus,
    slotSchedules: { ...locus.slotSchedules, [slot]: rateSchedule(start, rating, ratedAtIso, fsrs) },
  };
}

function isSlotSchedule(value: unknown): value is SlotSchedule {
  if (!value || typeof value !== "object") return false;
  const raw = value as Record<string, unknown>;
  const finite = (key: string) => typeof raw[key] === "number" && Number.isFinite(raw[key]);
  return (
    finite("interval") &&
    finite("easeFactor") &&
    finite("repetitions") &&
    typeof raw.nextReviewAt === "string" &&
    !Number.isNaN(Date.parse(raw.nextReviewAt)) &&
    (raw.lastReviewedAt === null || typeof raw.lastReviewedAt === "string")
  );
}

/** Tolerant reader for stored slot schedules: unknown slots and malformed entries are dropped. */
export function decodeSlotSchedules(value: unknown): Locus["slotSchedules"] {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const schedules: Partial<Record<CardKey, SlotSchedule>> = {};
  for (const [slot, entry] of Object.entries(raw)) {
    if (isCardKey(slot) && isSlotSchedule(entry)) {
      const { interval, easeFactor, repetitions, nextReviewAt, lastReviewedAt } = entry;
      schedules[slot] = { interval, easeFactor, repetitions, nextReviewAt, lastReviewedAt, ...learningFields(entry) };
    }
  }
  return Object.keys(schedules).length > 0 ? schedules : undefined;
}

export interface NedfCardText {
  /** What the walk shows first. */
  cue: string;
  /** The question asked before the answer is revealed. */
  prompt: string;
  answer: string;
}

/**
 * What one slot's card asks and answers, following the four card types of encoded spaced
 * repetition. Every answer names the concept, since naming it is what the card drills.
 *
 * `neighbour` is the title of a node linked to this one as a confusion. When it is given, the
 * Distinguisher card becomes a true discrimination card that names both candidates; without it
 * the card cannot say what the concept is being told apart from.
 */
export function nedfCardText(slot: NedfSlot, nedf: NedfEncoding, title: string, neighbour?: string): NedfCardText {
  const name = withoutClozeMarks(title).trim() || "Untitled node";
  const other = neighbour && withoutClozeMarks(neighbour).trim();
  switch (slot) {
    case "nameHook": {
      const details = [
        nedf.essence,
        isSlotFilled(nedf, "distinguisher") ? `Not to confuse: ${nedf.distinguisher!.reason}` : null,
        isSlotFilled(nedf, "failure") ? `Watch for: ${nedf.failure!.correction}` : null,
      ].filter(Boolean);
      return {
        cue: nedf.nameHook ?? "",
        prompt: "Recognition: which concept does this hook call up, and what do you know about it?",
        answer: [name, ...details].join(" · "),
      };
    }
    case "essence":
      return {
        cue: nedf.essence ?? "",
        prompt: "Recall: name the concept that does this.",
        answer: nedf.nameHook ? `${name} · ${nedf.nameHook}` : name,
      };
    case "distinguisher": {
      if (other) {
        const [first, second] = discriminationChoices(name, other);
        return {
          cue: nedf.distinguisher?.prompt ?? "",
          prompt: `Which is it: ${first} or ${second}? Say why.`,
          answer: `${name}, because ${nedf.distinguisher?.reason ?? ""}`,
        };
      }
      return {
        cue: nedf.distinguisher?.prompt ?? "",
        prompt: "Discrimination: which concept is this, and not its neighbour? Say why.",
        answer: `${name}, because ${nedf.distinguisher?.reason ?? ""}`,
      };
    }
    case "failure":
      return {
        cue: nedf.failure?.scenario ?? "",
        prompt: "Diagnosis: what is going wrong here, and how do you fix it?",
        answer: `${name}: ${nedf.failure?.correction ?? ""}`,
      };
  }
}

/** A timeline event as its cards read it. `dateImage` is null while it is still a placeholder. */
export type TimelineCardEvent = { title: string; date: string; dateImage: string | null };

/**
 * What a timeline event's card asks and answers. Event → date shows the event and asks when it
 * happened; Date → event shows the date, with the learner's image for it, and asks what happened.
 */
export function timelineCardText(card: TimelineCard, event: TimelineCardEvent): NedfCardText {
  const name = withoutClozeMarks(event.title).trim() || "Untitled event";
  const date = event.dateImage ? `${event.date} · ${event.dateImage}` : event.date;
  if (card === "eventToDate") {
    return {
      cue: name,
      prompt: event.dateImage
        ? "Dating: when did this happen? Say the date and your image for it."
        : "Dating: when did this happen?",
      answer: date,
    };
  }
  return { cue: date, prompt: "Recall: what happened then?", answer: name };
}

/** A stop asked the other way round: from its node to its cue. The note could name the cue, so it waits for the answer. */
export function reverseCardText(title: string, label: string, note = ""): NedfCardText {
  return {
    cue: title,
    prompt: "The other way round: which cue does this answer?",
    answer: [label.trim(), note].filter(Boolean).join(" — "),
  };
}
