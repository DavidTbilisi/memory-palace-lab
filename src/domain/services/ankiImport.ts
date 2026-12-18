import type { CardKey, Locus, RecallRating, SlotSchedule } from "../entities/types";
import { clozeCards } from "./cloze";
import { cardDraft, type ImportedNodeDraft, type ImportParseResult } from "./nodeImport";
import { withSound } from "./noteSounds";
import { LEARNING_STEPS_MIN, learningFields } from "./spacedRepetition";

/**
 * An Anki deck file as stops: each note is one, with the schedule its cards had in Anki.
 *
 * Pure: the file itself is read by `src-tauri/src/anki.rs`.
 */

/** A card's columns, named and valued as Anki has them. */
export type AnkiCard = {
  ord: number;
  /** 0 new, 1 learning, 2 review, 3 relearning. */
  type: number;
  /** -1 is suspended. */
  queue: number;
  /** For a review card, the day it is due, counted from the collection's creation. */
  due: number;
  /** Days between reviews. */
  ivl: number;
  /** Ease in thousandths. */
  factor: number;
  reps: number;
  lapses: number;
  /** JSON; a card scheduled by FSRS has its stability in `s` and its difficulty in `d`. */
  data: string;
  /** Its reviews, oldest first, as [time in ms, ease 1–4]. */
  reviews?: [number, number][];
};

export type AnkiDeck = {
  createdAt: number;
  notes: { fields: string[]; cards: AnkiCard[] }[];
  /** Pictures and sounds by the file name the fields use, as `data:` URLs. */
  media?: Record<string, string>;
};

/** The pictures and sounds a note's fields use, by file name, each once, in order. */
function mediaNames(fields: readonly string[]): string[] {
  const found = fields.flatMap((field) =>
    [...field.matchAll(/<img\b[^>]*?\ssrc=(?:"([^"]+)"|'([^']+)'|([^\s>]+))|\[sound:([^\]]+)\]/gi)].map((match) =>
      (match[1] ?? match[2] ?? match[3] ?? match[4]!).replace(/&amp;/g, "&"),
    ),
  );
  return [...new Set(found)];
}

/**
 * The note with the answer side's pictures and sounds after its text, the question side's apart,
 * to be asked with the cue, and the names of those the deck file does not hold. A note of one
 * field is all answer.
 */
function withMedia(content: string, fields: readonly string[], media: Record<string, string>) {
  const missing: string[] = [];
  const add = (html: string, names: readonly string[]) =>
    names.reduce((out, name) => {
      const url = media[name];
      if (!url) {
        if (!missing.includes(name)) missing.push(name);
        return out;
      }
      return url.startsWith("data:audio/") ? withSound(out, url) : `${out}<p><img src="${url}"></p>`;
    }, html);
  const [question, ...answer] = fields.length > 1 ? fields : ["", ...fields];
  return { note: add(content, mediaNames(answer)), cueMedia: add("", mediaNames([question!])), missing };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function ankiMemory(data: string): Pick<SlotSchedule, "stability" | "difficulty"> {
  try {
    const { s, d } = JSON.parse(data) as { s?: unknown; d?: unknown };
    return learningFields({ stability: s, difficulty: d });
  } catch {
    return {};
  }
}

/** The schedule a card had in Anki, or null for one not learned yet, which starts here as new. */
function ankiSchedule(card: AnkiCard, createdAt: number, nowIso: string): SlotSchedule | null {
  if (card.type !== 2 && card.type !== 3) return null;
  const now = Date.parse(nowIso);
  const interval = Math.max(1, card.ivl);
  const dueAt = createdAt * 1000 + card.due * DAY_MS;
  const relearning = card.type === 3;
  const next = new Date(relearning ? now : dueAt);
  const last = new Date(Math.min(now, next.getTime() - interval * DAY_MS));
  if (Number.isNaN(next.getTime()) || Number.isNaN(last.getTime())) return null;
  return {
    interval: relearning ? 1 : interval,
    easeFactor: card.factor > 0 ? Math.max(1.3, card.factor / 1000) : 2.5,
    // Past its first two reviews, whose intervals here are fixed: the next one grows from Anki's.
    repetitions: relearning ? 0 : Math.max(2, card.reps),
    nextReviewAt: next.toISOString(),
    lastReviewedAt: last.toISOString(),
    step: relearning ? LEARNING_STEPS_MIN.length - 1 : undefined,
    lapses: card.lapses > 0 ? card.lapses : undefined,
    ...ankiMemory(card.data),
  };
}

// shortcut: Anki before 2.1.45 had three buttons on learning cards, whose ease 2 was Good; read as 4 buttons.
const RATING_OF_EASE: Record<number, RecallRating> = { 1: "again", 2: "hard", 3: "good", 4: "easy" };

/**
 * What a note's cards set on its stop: their schedules, the reverse card, and suspension; and
 * the reviews they had, for its history.
 */
function ankiStop(
  draft: ImportedNodeDraft,
  cards: readonly AnkiCard[],
  createdAt: number,
  nowIso: string,
): Pick<ImportedNodeDraft, "stop" | "history"> {
  const cloze = clozeCards(draft.title).length > 0;
  const slotSchedules: Partial<Record<CardKey, SlotSchedule>> = {};
  let stop: Partial<Locus> = {};
  const history: NonNullable<ImportedNodeDraft["history"]> = [];
  for (const card of cards) {
    // shortcut: a second card is taken for the reverse, read the note type's templates if a deck's is not.
    const slot: CardKey | null = cloze ? `cloze${card.ord + 1}` : card.ord === 1 ? "reverse" : null;
    if (slot === null && card.ord !== 0) continue;
    for (const [at, ease] of card.reviews ?? []) {
      const rating = RATING_OF_EASE[ease];
      const iso = new Date(at);
      if (rating && !Number.isNaN(iso.getTime())) history.push({ at: iso.toISOString(), rating, slot });
    }
    const schedule = ankiSchedule(card, createdAt, nowIso);
    if (slot === "reverse" && card.queue !== -1) stop.bothWays = true;
    if (!schedule) continue;
    if (slot) slotSchedules[slot] = schedule;
    else stop = { ...stop, ...schedule };
  }
  if (Object.keys(slotSchedules).length > 0) stop.slotSchedules = slotSchedules;
  if (cards.length > 0 && cards.every((card) => card.queue === -1)) stop.suspended = true;
  history.sort((a, b) => a.at.localeCompare(b.at));
  return history.length > 0 ? { stop, history } : { stop };
}

/** Notes as card rows: first field the cue, second the answer, the rest the note, as in a text export. */
export function ankiDeckRows(deck: AnkiDeck, nowIso = new Date().toISOString()): ImportParseResult {
  const missing = new Set<string>();
  const rows = deck.notes.flatMap(({ fields, cards }) => {
    const draft = cardDraft(fields);
    if (!draft) return [];
    const { note, cueMedia, missing: notHeld } = withMedia(draft.content, fields, deck.media ?? {});
    notHeld.forEach((name) => missing.add(name));
    const { stop, ...reviewed } = ankiStop(draft, cards, deck.createdAt, nowIso);
    return [{ ...draft, content: note, ...reviewed, stop: cueMedia ? { ...stop, cueMedia } : stop }];
  });
  return {
    rows,
    error: rows.length === 0 ? "No cards with text were found in this deck." : null,
    skipped: deck.notes.length - rows.length,
    mediaLeftOut: missing.size,
  };
}
