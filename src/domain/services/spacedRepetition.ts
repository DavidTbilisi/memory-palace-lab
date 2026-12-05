import type { Locus, RecallRating } from "../entities/types";

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const DEFAULT_INTERVAL = 1;
const DEFAULT_EASE_FACTOR = 2.5;
const MIN_EASE_FACTOR = 1.3;

/**
 * Minutes between repeats of a card being learned: a new card, or one just failed, comes back
 * within the day before its interval is counted in days again.
 */
export const LEARNING_STEPS_MIN: readonly number[] = [1, 10];
const LAST_STEP = LEARNING_STEPS_MIN.length - 1;

function addDays(iso: string, days: number) {
  return new Date(Date.parse(iso) + Math.max(1, days) * DAY_MS).toISOString();
}

export type LocusScheduleState = Pick<
  Locus,
  "interval" | "easeFactor" | "repetitions" | "nextReviewAt" | "lastReviewedAt" | "step" | "lapses" | "stability" | "difficulty"
>;

export function defaultLocusSchedule(nowIso = new Date().toISOString()): LocusScheduleState {
  return {
    interval: DEFAULT_INTERVAL,
    easeFactor: DEFAULT_EASE_FACTOR,
    repetitions: 0,
    nextReviewAt: addDays(nowIso, DEFAULT_INTERVAL),
    lastReviewedAt: null,
  };
}

/** A card not yet learned: due now, on the first learning step. */
export function newCardSchedule(nowIso = new Date().toISOString()): LocusScheduleState {
  return { ...defaultLocusSchedule(nowIso), nextReviewAt: nowIso, step: 0 };
}

/** A card failed this often after being known is a leech: it costs more reviews than it is worth as it stands. */
export const LEECH_LAPSES = 8;

export function isLeech(schedule: Pick<LocusScheduleState, "lapses"> | null | undefined): boolean {
  return (schedule?.lapses ?? 0) >= LEECH_LAPSES;
}

/** A stop taken out of review for now: suspended, or skipped until a time that has not come. */
export function isStopHeld(
  locus: Pick<Locus, "suspended" | "buriedUntil">,
  nowIso = new Date().toISOString(),
): boolean {
  if (locus.suspended === true) return true;
  const until = locus.buriedUntil ? Date.parse(locus.buriedUntil) : Number.NaN;
  return until > Date.parse(nowIso);
}

/** The start of the day on this device's clock: what "today" counts from. */
export function startOfToday(nowIso = new Date().toISOString()): string {
  const day = new Date(nowIso);
  day.setHours(0, 0, 0, 0);
  return day.toISOString();
}

/** The start of the next day on this device's clock: when a stop skipped today is due again. */
export function startOfTomorrow(nowIso = new Date().toISOString()): string {
  const day = new Date(nowIso);
  day.setHours(24, 0, 0, 0);
  return day.toISOString();
}

/** Whether a card is on its learning steps, repeated within the day. */
export function isLearning(schedule: Pick<LocusScheduleState, "step"> | null | undefined): boolean {
  return validStep(schedule?.step) !== undefined;
}

function validStep(step: unknown): number | undefined {
  return typeof step === "number" && Number.isInteger(step) && step >= 0 ? Math.min(step, LAST_STEP) : undefined;
}

function validLapses(lapses: unknown): number | undefined {
  return typeof lapses === "number" && Number.isInteger(lapses) && lapses > 0 ? lapses : undefined;
}

/**
 * A schedule's learning step, lapse count and FSRS memory, read tolerantly. Each is present only
 * when set, never as an `undefined` key: most cards have none, and they are stored as JSON.
 */
export function learningFields(
  raw: { step?: unknown; lapses?: unknown; stability?: unknown; difficulty?: unknown },
): Pick<LocusScheduleState, "step" | "lapses" | "stability" | "difficulty"> {
  const step = validStep(raw.step);
  const lapses = validLapses(raw.lapses);
  const { stability, difficulty } = raw;
  const memory =
    typeof stability === "number" && stability > 0 && Number.isFinite(stability) &&
    typeof difficulty === "number" && difficulty >= 1 && difficulty <= 10
      ? { stability, difficulty }
      : {};
  return { ...(step !== undefined ? { step } : {}), ...(lapses !== undefined ? { lapses } : {}), ...memory };
}

export function normalizeLocusSchedule<T extends LocusScheduleState>(locus: T, nowIso = new Date().toISOString()): T {
  const normalized = defaultLocusSchedule(nowIso);
  const next: T = {
    ...locus,
    interval: Number.isFinite(locus.interval) && (locus.interval ?? 0) > 0 ? locus.interval : normalized.interval,
    easeFactor:
      Number.isFinite(locus.easeFactor) && (locus.easeFactor ?? 0) >= MIN_EASE_FACTOR
        ? locus.easeFactor
        : normalized.easeFactor,
    repetitions:
      Number.isFinite(locus.repetitions) && (locus.repetitions ?? -1) >= 0 ? Math.floor(locus.repetitions!) : normalized.repetitions,
    nextReviewAt:
      typeof locus.nextReviewAt === "string" && !Number.isNaN(Date.parse(locus.nextReviewAt))
        ? locus.nextReviewAt
        : normalized.nextReviewAt,
    lastReviewedAt:
      typeof locus.lastReviewedAt === "string" && !Number.isNaN(Date.parse(locus.lastReviewedAt))
        ? locus.lastReviewedAt
        : null,
  };
  delete next.step;
  delete next.lapses;
  delete next.stability;
  delete next.difficulty;
  return Object.assign(next, learningFields(locus));
}

export function applySm2Schedule<T extends LocusScheduleState>(
  locus: T,
  rating: RecallRating,
  reviewedAtIso = new Date().toISOString(),
): T {
  const current = normalizeLocusSchedule(locus, reviewedAtIso);
  let interval = current.interval ?? DEFAULT_INTERVAL;
  let easeFactor = current.easeFactor ?? DEFAULT_EASE_FACTOR;
  let repetitions = current.repetitions ?? 0;

  /** Ask it again today, `LEARNING_STEPS_MIN[step]` minutes from now. */
  const learn = (step: number, changes: Partial<LocusScheduleState> = {}): T => ({
    ...current,
    ...changes,
    step,
    lastReviewedAt: reviewedAtIso,
    nextReviewAt: new Date(Date.parse(reviewedAtIso) + LEARNING_STEPS_MIN[step]! * MINUTE_MS).toISOString(),
  });

  if (current.step !== undefined) {
    if (rating === "again") return learn(0);
    if (rating === "hard") return learn(current.step);
    if (rating === "good" && current.step < LAST_STEP) return learn(current.step + 1);
    // Good on the last step, or Easy: learned. It is scheduled below as a first success.
    repetitions = 0;
  } else if (rating === "again") {
    // Failed: relearn it today on the last step before it goes back to days.
    return learn(LAST_STEP, {
      interval: 1,
      repetitions: 0,
      easeFactor: Math.max(MIN_EASE_FACTOR, easeFactor - 0.2),
      // Only a card that had been known lapses; one never passed is still being learned.
      ...(repetitions > 0 ? { lapses: (current.lapses ?? 0) + 1 } : {}),
    });
  }

  if (rating === "hard") {
    repetitions += 1;
    interval = repetitions <= 1 ? 1 : Math.max(2, Math.round(interval * 1.2));
    easeFactor = Math.max(MIN_EASE_FACTOR, easeFactor - 0.15);
  } else if (rating === "good") {
    repetitions += 1;
    if (repetitions === 1) {
      interval = 1;
    } else if (repetitions === 2) {
      interval = 6;
    } else {
      interval = Math.max(1, Math.round(interval * easeFactor));
    }
  } else {
    repetitions += 1;
    if (repetitions === 1) {
      interval = 2;
    } else if (repetitions === 2) {
      interval = 8;
    } else {
      interval = Math.max(1, Math.round(interval * easeFactor * 1.3));
    }
    easeFactor = Math.max(MIN_EASE_FACTOR, easeFactor + 0.15);
  }

  const next: T = {
    ...current,
    interval,
    easeFactor,
    repetitions,
    lastReviewedAt: reviewedAtIso,
    nextReviewAt: addDays(reviewedAtIso, interval),
  };
  delete next.step;
  return next;
}

/**
 * Everything a rating changes on a stop. Unset fields are explicit `undefined`, so spreading
 * this over a later version of the stop puts its review state back exactly: an undo.
 */
export function reviewStateOf(
  locus: Locus,
): Pick<Locus, keyof LocusScheduleState | "slotSchedules"> {
  const { interval, easeFactor, repetitions, nextReviewAt, lastReviewedAt, step, lapses, stability, difficulty, slotSchedules } = locus;
  return { interval, easeFactor, repetitions, nextReviewAt, lastReviewedAt, step, lapses, stability, difficulty, slotSchedules };
}

/** How long until a review, as the short label a rating button carries: 10m, 3h, 6d, 4mo, 2y. */
export function formatGap(fromIso: string, toIso: string): string {
  const minutes = Math.max(1, Math.round((Date.parse(toIso) - Date.parse(fromIso)) / MINUTE_MS));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)}h`;
  const days = Math.round(minutes / (24 * 60));
  if (days < 30) return `${days}d`;
  return days < 365 ? `${Math.round(days / 30)}mo` : `${Math.round(days / 365)}y`;
}
