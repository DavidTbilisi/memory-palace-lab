import type { Locus, RecallRating } from "../domain/entities/types";
import { DEFAULT_REVIEW_LIMITS, type DeckLimits, type ReviewLimits } from "../domain/services/dueQueue";
import { normalizeLocusSchedule } from "../domain/services/spacedRepetition";

export const DRAFT_SAVE_DELAY_MS = 900;
export const DAILY_REVIEW_GOAL_STORAGE_KEY = "mp-daily-review-goal";
export const ATLAS_LEVEL_LABELS_STORAGE_KEY = "mp-atlas-level-labels";
export const ATLAS_GROUPS_STORAGE_KEY = "mp-atlas-groups";
export const PAUSED_DECKS_STORAGE_KEY = "mp-paused-decks";
export const SAVE_STOP_VIEWS_STORAGE_KEY = "mp-route-save-views";
export const DEFAULT_DAILY_REVIEW_GOAL = 10;

export const RECALL_RATING_VALUES: Record<RecallRating, number> = {
  again: 1,
  hard: 2,
  good: 3,
  easy: 4,
};

export type WalkRatingCounts = Record<RecallRating, number>;

export const EMPTY_WALK_RATINGS: WalkRatingCounts = {
  again: 0,
  hard: 0,
  good: 0,
  easy: 0,
};

/** Milliseconds elapsed since an ISO timestamp, or null if absent/invalid. */
export function safeElapsedMs(isoTimestamp: string | null, now: number): number | null {
  if (!isoTimestamp) return null;
  const parsed = Date.parse(isoTimestamp);
  if (Number.isNaN(parsed)) return null;
  return Math.max(0, now - parsed);
}

/** Normalize every locus's spaced-repetition schedule against a single "now". */
export function normalizeLoci(loci: Locus[], nowIso = new Date().toISOString()): Locus[] {
  return loci.map((locus) => normalizeLocusSchedule(locus, nowIso));
}

/** Read the persisted daily review goal, clamped to [1, 200]. */
export function loadDailyReviewGoal(): number {
  if (typeof window === "undefined") return DEFAULT_DAILY_REVIEW_GOAL;
  try {
    const raw = window.localStorage.getItem(DAILY_REVIEW_GOAL_STORAGE_KEY);
    const parsed = raw ? Number(raw) : DEFAULT_DAILY_REVIEW_GOAL;
    if (!Number.isFinite(parsed)) return DEFAULT_DAILY_REVIEW_GOAL;
    return Math.max(1, Math.min(200, Math.round(parsed)));
  } catch {
    return DEFAULT_DAILY_REVIEW_GOAL;
  }
}

export const REVIEW_LIMITS_STORAGE_KEY = "mp-review-limits";

const clampLimit = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(9999, Math.round(value))) : fallback;

/** The day's review limits as given, each clamped to [0, 9999]; anything unreadable is the default. */
export function normalizeReviewLimits(raw: Partial<ReviewLimits> | null | undefined): ReviewLimits {
  return {
    newPerDay: clampLimit(raw?.newPerDay, DEFAULT_REVIEW_LIMITS.newPerDay),
    reviewsPerDay: clampLimit(raw?.reviewsPerDay, DEFAULT_REVIEW_LIMITS.reviewsPerDay),
  };
}

/** Read this device's daily review limits. Kept per device, like the daily goal. */
export function loadReviewLimits(): ReviewLimits {
  if (typeof window === "undefined") return DEFAULT_REVIEW_LIMITS;
  try {
    return normalizeReviewLimits(JSON.parse(window.localStorage.getItem(REVIEW_LIMITS_STORAGE_KEY) ?? "null"));
  } catch {
    return DEFAULT_REVIEW_LIMITS;
  }
}

export const FSRS_STORAGE_KEY = "mp-fsrs";

/** Whether this device schedules reviews with FSRS instead of SM-2. Off unless the user turned it on. */
export function loadFsrs(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(FSRS_STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

/** Read the user's atlas level names, falling back to the defaults. */
export function loadAtlasLevelLabels(defaults: readonly string[]): string[] {
  if (typeof window === "undefined") return [...defaults];
  try {
    const raw = window.localStorage.getItem(ATLAS_LEVEL_LABELS_STORAGE_KEY);
    if (!raw) return [...defaults];
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed) && parsed.every((entry) => typeof entry === "string") && parsed.length > 0) {
      return parsed;
    }
    return [...defaults];
  } catch {
    return [...defaults];
  }
}

export function saveAtlasLevelLabels(labels: readonly string[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ATLAS_LEVEL_LABELS_STORAGE_KEY, JSON.stringify(labels));
  } catch {
    // Storage unavailable; the in-memory value still applies for this session.
  }
}

function loadStringList(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

function saveStringList(key: string, list: readonly string[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Storage unavailable; the in-memory value still applies for this session.
  }
}

/** Read the atlas groups the user created by hand; they stay listed even with no palace in them. */
export function loadAtlasGroups(): string[] {
  return loadStringList(ATLAS_GROUPS_STORAGE_KEY);
}

export function saveAtlasGroups(groups: readonly string[]) {
  saveStringList(ATLAS_GROUPS_STORAGE_KEY, groups);
}

/** Read the review decks the user paused ("" is the Ungrouped deck). */
export function loadPausedDecks(): string[] {
  return loadStringList(PAUSED_DECKS_STORAGE_KEY);
}

export function savePausedDecks(decks: readonly string[]) {
  saveStringList(PAUSED_DECKS_STORAGE_KEY, decks);
}

export const DECK_LIMITS_STORAGE_KEY = "mp-deck-limits";

/** Read the daily limits set on single decks ("" is Ungrouped). Kept per device, like the device's own. */
export function loadDeckLimits(): DeckLimits {
  if (typeof window === "undefined") return {};
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(DECK_LIMITS_STORAGE_KEY) ?? "null");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    return Object.fromEntries(
      Object.entries(raw as Record<string, Partial<ReviewLimits>>).map(([deck, limits]) => [deck, normalizeReviewLimits(limits)]),
    );
  } catch {
    return {};
  }
}

export function saveDeckLimits(limits: DeckLimits) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DECK_LIMITS_STORAGE_KEY, JSON.stringify(limits));
  } catch {
    // Storage unavailable; the in-memory value still applies for this session.
  }
}

/** Whether Route mode saves the current view with each stop. On unless the user turned it off. */
export function loadSaveStopViews(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(SAVE_STOP_VIEWS_STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function persistSaveStopViews(on: boolean) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SAVE_STOP_VIEWS_STORAGE_KEY, on ? "on" : "off");
  } catch {
    // Storage unavailable; the in-memory value still applies for this session.
  }
}
