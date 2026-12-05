import type { RecallRating } from "../entities/types";
import { applySm2Schedule, normalizeLocusSchedule, type LocusScheduleState } from "./spacedRepetition";

/**
 * FSRS-6, Anki's newer scheduler. Each card has a memory state: its stability, the days until it
 * is recalled 9 times in 10, and its difficulty, from 1 to 10. Both move with every rating and
 * with how long the card had really been left, so a card recalled long after it was due grows more.
 *
 * It sits on the SM-2 schedule: learning steps, lapses and ease stay as they are, and only the
 * days between reviews come from the memory state. Turning it off goes on from the same interval.
 *
 * Pure: no React, no store.
 */

// shortcut: Anki's default weights, fit them to the learner's own history once it holds a few hundred reviews.
const W = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014,
  1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
] as const;
/** At this chance of recall the next interval is the stability itself. */
const RETENTION = 0.9;
const FACTOR = RETENTION ** (-1 / W[20]) - 1;
const MAX_DAYS = 36_500;
const DAY_MS = 24 * 60 * 60 * 1000;

type Memory = { stability: number; difficulty: number };

const GRADES: Record<RecallRating, 1 | 2 | 3 | 4> = { again: 1, hard: 2, good: 3, easy: 4 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const rounded = (value: number) => Math.round(value * 10_000) / 10_000;
const firstDifficulty = (grade: number) => W[4] - Math.exp(W[5] * (grade - 1)) + 1;
/** How much a recall at this chance of recall grows a stability, before difficulty and the rating count. */
const growth = (stability: number, recall: number) =>
  Math.exp(W[8]) * stability ** -W[9] * (Math.exp((1 - recall) * W[10]) - 1);

/** The memory state an SM-2 card stands for, so that Good on its due day grows it by its ease. */
function memoryFromSm2(interval: number, ease: number): Memory {
  return { stability: interval, difficulty: clamp(11 - (ease - 1) / growth(interval, RETENTION), 1, 10) };
}

/** A card's memory state after a rating; `memory` is null for a card that has not been learned. */
export function nextMemory(memory: Memory | null, grade: 1 | 2 | 3 | 4, elapsedDays: number): Memory {
  if (!memory) return { stability: W[grade - 1]!, difficulty: clamp(firstDifficulty(grade), 1, 10) };
  const { stability: s, difficulty: d } = memory;

  const moved = d - (W[6] * (grade - 3) * (10 - d)) / 9;
  const difficulty = clamp(W[7] * firstDifficulty(4) + (1 - W[7]) * moved, 1, 10);

  let stability: number;
  if (elapsedDays < 1) {
    const change = Math.exp(W[17] * (grade - 3 + W[18])) * s ** -W[19];
    stability = s * (grade === 1 ? change : Math.max(1, change));
  } else {
    const recall = (1 + (FACTOR * elapsedDays) / s) ** -W[20];
    if (grade === 1) {
      const left = W[11] * d ** -W[12] * ((s + 1) ** W[13] - 1) * Math.exp((1 - recall) * W[14]);
      stability = Math.min(left, s / Math.exp(W[17] * W[18]));
    } else {
      const bonus = grade === 2 ? W[15] : grade === 4 ? W[16] : 1;
      stability = s * (1 + growth(s, recall) * (11 - d) * bonus);
    }
  }
  return { stability: clamp(stability, 0.001, MAX_DAYS), difficulty };
}

/** Rate a card with FSRS, or with SM-2, which drops the memory state: the next FSRS rating works it out again. */
export function rateSchedule<T extends LocusScheduleState>(schedule: T, rating: RecallRating, ratedAtIso: string, fsrs: boolean): T {
  const next = applySm2Schedule(schedule, rating, ratedAtIso);
  delete next.stability;
  delete next.difficulty;
  if (!fsrs) return next;

  const before = normalizeLocusSchedule(schedule, ratedAtIso);
  const { stability, difficulty, interval = 1, easeFactor = 2.5 } = before;
  const memory =
    stability !== undefined && difficulty !== undefined
      ? { stability, difficulty }
      : (before.repetitions ?? 0) > 0
        ? memoryFromSm2(interval, easeFactor)
        : null;
  const elapsed = before.lastReviewedAt
    ? Math.max(0, Math.floor((Date.parse(ratedAtIso) - Date.parse(before.lastReviewedAt)) / DAY_MS))
    : interval;
  const after = (grade: 1 | 2 | 3 | 4) => nextMemory(memory, grade, elapsed);
  const state = after(GRADES[rating]);
  Object.assign(next, { stability: rounded(state.stability), difficulty: rounded(state.difficulty) });
  // On a learning step: minutes, not days.
  if (next.step !== undefined) return next;

  // A better rating always means a longer wait, if only by a day.
  const days = (grade: 1 | 2 | 3 | 4) => clamp(Math.round(after(grade).stability), 1, MAX_DAYS);
  const hard = days(2);
  const good = Math.max(days(3), before.step === undefined ? hard + 1 : 1);
  next.interval = rating === "hard" ? hard : rating === "good" ? good : Math.max(days(4), good + 1);
  next.nextReviewAt = new Date(Date.parse(ratedAtIso) + next.interval * DAY_MS).toISOString();
  return next;
}
