import { describe, expect, it } from "vitest";
import type { AnalyticsEvent, Locus, MemoryRoute, Palace } from "../entities/types";
import type { DueQueueSnapshot, GlobalDueItem } from "./dueQueue";
import { currentEnergy, energyIsFresh, hasQueueSnapshotOn, localDayKey, queueSnapshotPayload } from "./reviewHabits";

const NOW = "2026-11-30T12:00:00.000Z";
const palace: Palace = { id: "p1", name: "P", alias: null, atlasPath: null, editorSnapshot: null };
const routes: MemoryRoute[] = [
  { id: "r1", palaceId: "p1", name: "Live" },
  { id: "r2", palaceId: "p1", name: "Draft", inReview: false },
];

function locus(id: string, routeId: string, extra: Partial<Locus> = {}): Locus {
  return { id, routeId, nodeId: `n-${id}`, orderIndex: 0, label: "", ...extra };
}

function due(locusId: string, nextReviewAt: string): GlobalDueItem {
  return {
    palaceId: "p1",
    palaceName: "P",
    routeId: "r1",
    routeName: "Live",
    nodeId: `n-${locusId}`,
    locusId,
    locusLabel: "",
    nodeTitle: locusId,
    nextReviewAt,
    slot: null,
    dueCards: 1,
    stopNumber: 1,
  };
}

describe("queueSnapshotPayload", () => {
  const snapshot: DueQueueSnapshot = {
    palace,
    routes,
    nodes: [],
    loci: [
      locus("a", "r1", { lastReviewedAt: "2026-11-01T00:00:00.000Z" }),
      locus("b", "r1"),
      locus("c", "r1", {
        slotSchedules: {
          essence: { interval: 1, easeFactor: 2.5, repetitions: 1, nextReviewAt: NOW, lastReviewedAt: "2026-11-29T00:00:00.000Z" },
        },
      }),
      locus("d", "r2"),
    ],
  };

  it("counts stops in review, never-reviewed stops, and how late the due ones run", () => {
    const payload = queueSnapshotPayload({
      items: [due("a", "2026-11-27T12:00:00.000Z"), due("b", "2026-11-30T06:00:00.000Z")],
      pausedItems: [due("x", NOW)],
      snapshots: [snapshot],
      nowIso: NOW,
    });
    expect(payload).toMatchObject({
      totalStops: 3, // the draft route's stop is left out
      neverReviewedStops: 1, // c was reviewed through a card
      dueStops: 2,
      dueOverOneDay: 1,
      meanDaysLate: 1.6, // (3 + 0.25) / 2, to one decimal
      pausedDueStops: 1,
      palaces: 1,
    });
  });

  it("reports no lateness for an empty queue", () => {
    expect(queueSnapshotPayload({ items: [], pausedItems: [], snapshots: [], nowIso: NOW }).meanDaysLate).toBe(0);
  });
});

describe("hasQueueSnapshotOn", () => {
  const event = (eventType: AnalyticsEvent["eventType"], createdAt: string): AnalyticsEvent => ({
    id: createdAt,
    eventType,
    eventGroup: "review",
    createdAt,
    payloadJson: "{}",
  });

  it("finds only a snapshot made on the same local day", () => {
    const events = [event("review_queue_snapshot", NOW), event("walk_started", "2026-12-01T12:00:00.000Z")];
    expect(hasQueueSnapshotOn(events, localDayKey(NOW))).toBe(true);
    expect(hasQueueSnapshotOn(events, localDayKey("2026-12-01T12:00:00.000Z"))).toBe(false);
  });
});

describe("energy freshness", () => {
  it("keeps an answer for 30 minutes, including a skip", () => {
    const at = "2026-11-30T11:40:00.000Z";
    expect(currentEnergy({ value: 4, at }, NOW)).toBe(4);
    expect(energyIsFresh({ value: null, at }, NOW)).toBe(true);
    expect(currentEnergy({ value: null, at }, NOW)).toBeNull();
    expect(currentEnergy({ value: 4, at: "2026-11-30T11:29:00.000Z" }, NOW)).toBeNull();
    expect(energyIsFresh(null, NOW)).toBe(false);
  });
});
