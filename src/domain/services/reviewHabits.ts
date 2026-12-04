import type { AnalyticsEvent, Locus } from "../entities/types";
import { buildDueQueue, reviewedLoci, type DueQueueSnapshot, type GlobalDueItem } from "./dueQueue";

/** Why a walk ended before its last stop (backlog 21). */
export const QUIT_REASONS = ["bored", "tired", "interrupted", "done"] as const;
export type QuitReason = (typeof QUIT_REASONS)[number];

export const QUIT_REASON_LABELS: Record<QuitReason, string> = {
  bored: "Bored",
  tired: "Tired",
  interrupted: "Interrupted",
  done: "Done for now",
};

/** An energy rating speaks for this long; a walk started later asks again. */
export const ENERGY_FRESH_MS = 30 * 60 * 1000;

/** The last energy answer; `value` null means the learner skipped the question. */
export type WalkEnergy = { value: number | null; at: string };

const DAY_MS = 24 * 60 * 60 * 1000;

/** The learner's local calendar day, "YYYY-MM-DD". */
export function localDayKey(iso: string): string {
  const date = new Date(iso);
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Whether the last energy answer (or skip) is recent enough not to ask again. */
export function energyIsFresh(energy: WalkEnergy | null, nowIso = new Date().toISOString()): boolean {
  return energy !== null && Date.parse(nowIso) - Date.parse(energy.at) < ENERGY_FRESH_MS;
}

/** The energy that applies now, or null when none was given in the last 30 minutes. */
export function currentEnergy(energy: WalkEnergy | null, nowIso = new Date().toISOString()): number | null {
  return energyIsFresh(energy, nowIso) ? (energy?.value ?? null) : null;
}

/** A stop counts as reviewed once it, or any of its cards, has a review. */
function wasReviewed(locus: Locus): boolean {
  return Boolean(locus.lastReviewedAt) || Object.values(locus.slotSchedules ?? {}).some((card) => Boolean(card?.lastReviewedAt));
}

export function hasQueueSnapshotOn(events: readonly AnalyticsEvent[], dayKey: string): boolean {
  return events.some((event) => event.eventType === "review_queue_snapshot" && localDayKey(event.createdAt) === dayKey);
}

/**
 * The day's queue in numbers. Due stops leave out paused decks (they are counted on their own);
 * total and never-reviewed count every stop in review, paused or not. The queue is built afresh
 * without the daily limits: a backlog cut to the day's share would never show as growing.
 */
export function queueSnapshotPayload(input: {
  pausedItems: readonly GlobalDueItem[];
  snapshots: readonly DueQueueSnapshot[];
  nowIso?: string;
}) {
  const nowMs = Date.parse(input.nowIso ?? new Date().toISOString());
  const pausedPalaces = new Set(input.pausedItems.map((item) => item.palaceId));
  const items = buildDueQueue(input.snapshots, new Date(nowMs).toISOString()).items.filter((item) => !pausedPalaces.has(item.palaceId));
  const daysLate = items.map((item) => Math.max(0, (nowMs - Date.parse(item.nextReviewAt)) / DAY_MS));
  const stops: Locus[] = input.snapshots.flatMap((snapshot) => reviewedLoci(snapshot.loci, snapshot.routes));
  return {
    day: localDayKey(new Date(nowMs).toISOString()),
    totalStops: stops.length,
    neverReviewedStops: stops.filter((locus) => !wasReviewed(locus)).length,
    dueStops: items.length,
    dueOverOneDay: daysLate.filter((days) => days >= 1).length,
    meanDaysLate: daysLate.length ? Math.round((daysLate.reduce((a, b) => a + b, 0) / daysLate.length) * 10) / 10 : 0,
    pausedDueStops: input.pausedItems.length,
    palaces: input.snapshots.length,
  };
}
