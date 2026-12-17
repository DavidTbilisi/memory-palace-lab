import { describe, expect, it } from "vitest";
import type { Locus, PalaceSnapshot } from "../entities/types";
import { buildDueQueue, heldBackNote } from "./dueQueue";

const NOW = "2026-12-01T10:00:00.000Z";
const EARLIER_TODAY = new Date(Date.parse(NOW) - 60_000).toISOString();
const YESTERDAY = new Date(Date.parse(NOW) - 30 * 3600_000).toISOString();

/** A stop that fell due `n` days ago: the larger `n`, the longer it has waited. */
const stop = (id: string, n: number, over: Partial<Locus> = {}): Locus => ({
  id,
  routeId: "r1",
  nodeId: `n-${id}`,
  orderIndex: 0,
  label: id,
  nextReviewAt: new Date(Date.parse(NOW) - n * 86_400_000).toISOString(),
  ...over,
});
const known = { repetitions: 3, interval: 15, lastReviewedAt: "2026-11-01T00:00:00.000Z" };

const queue = (loci: Locus[], limits?: { newPerDay: number; reviewsPerDay: number }) =>
  buildDueQueue(
    [
      {
        palace: { id: "p1", name: "Palace" },
        nodes: loci.map((locus) => ({ id: locus.nodeId, objectId: `o-${locus.id}`, title: locus.id, content: "" })),
        routes: [{ id: "r1", palaceId: "p1", name: "Route" }],
        loci,
      } as unknown as PalaceSnapshot,
    ],
    NOW,
    limits,
  );
const labels = (loci: Locus[], limits?: { newPerDay: number; reviewsPerDay: number }) =>
  queue(loci, limits).items.map((item) => item.locusLabel);

describe("daily limits", () => {
  it("says where each due card stands", () => {
    const kinds = queue([stop("new", 3), stop("learning", 2, { step: 1, lastReviewedAt: EARLIER_TODAY }), stop("review", 1, known)]);
    expect(kinds.items.map((item) => [item.locusLabel, item.kind])).toEqual([
      ["new", "new"],
      ["learning", "learning"],
      ["review", "review"],
    ]);
  });

  it("holds back new stops and reviews beyond the day's allowance, the least overdue first", () => {
    const loci = [stop("n1", 5), stop("n2", 4), stop("n3", 3), stop("r1", 9, known), stop("r2", 8, known)];
    const limited = queue(loci, { newPerDay: 2, reviewsPerDay: 1 });
    expect(limited.items.map((item) => item.locusLabel)).toEqual(["r1", "n1", "n2"]);
    expect([limited.heldNew, limited.heldReviews]).toEqual([1, 1]);
    expect(limited.countByRoute.get("r1")).toBe(3);
    expect(heldBackNote(limited)).toBe("1 new stop and 1 review left for another day: today's limit is reached.");
    // Without limits, as the Strength tab reads it, everything due is listed.
    expect(labels(loci)).toHaveLength(5);
    expect(heldBackNote(queue(loci))).toBeNull();
  });

  it("counts what was already done today against the allowance", () => {
    const metToday = stop("met", -1, { repetitions: 1, interval: 1, lastReviewedAt: EARLIER_TODAY });
    const reviewedToday = stop("seen", -6, { repetitions: 4, interval: 30, lastReviewedAt: EARLIER_TODAY });
    const reviewedYesterday = stop("old", -6, { repetitions: 4, interval: 30, lastReviewedAt: YESTERDAY });
    const loci = [metToday, reviewedToday, reviewedYesterday, stop("n1", 2), stop("n2", 1), stop("r1", 3, known), stop("r2", 2, known)];
    // One new and one review are used up, so one more of each fits.
    expect(labels(loci, { newPerDay: 2, reviewsPerDay: 2 })).toEqual(["r1", "n1"]);
  });

  it("never holds back a card on its learning steps", () => {
    const learning = stop("mid", 0, { step: 1, lastReviewedAt: EARLIER_TODAY });
    expect(labels([learning, stop("n1", 1)], { newPerDay: 0, reviewsPerDay: 0 })).toEqual(["mid"]);
  });
});

describe("deck limits", () => {
  const palace = (id: string, atlasPath: string | null, loci: Locus[]) =>
    ({
      palace: { id, name: id, atlasPath },
      nodes: loci.map((locus) => ({ id: locus.nodeId, objectId: `o-${locus.id}`, title: locus.id, content: "" })),
      routes: [{ id: `r-${id}`, palaceId: id, name: "Route" }],
      loci: loci.map((locus) => ({ ...locus, routeId: `r-${id}`, id: `${id}-${locus.id}`, nodeId: `${id}-${locus.nodeId}` })),
    }) as unknown as PalaceSnapshot;
  const DEVICE = { newPerDay: 20, reviewsPerDay: 200 };
  const news = (count: number) => Array.from({ length: count }, (_, at) => stop(`n${at}`, count - at));
  const fromEach = (queue: ReturnType<typeof buildDueQueue>) =>
    Object.fromEntries([...queue.countByPalace].sort(([a], [b]) => a.localeCompare(b)));

  it("takes no more from a deck and the decks under it than its own limit, inside the device's", () => {
    const snapshots = [palace("law", "Bible/OT", news(3)), palace("psalms", "Bible", news(3)), palace("capitals", "Geography", news(3))];
    const limited = buildDueQueue(snapshots, NOW, DEVICE, { Bible: { newPerDay: 2, reviewsPerDay: 50 } });
    expect(fromEach(limited)).toEqual({ capitals: 3, law: expect.any(Number), psalms: expect.any(Number) });
    expect(limited.countByPalace.get("law")! + limited.countByPalace.get("psalms")!).toBe(2);
    expect(limited.heldNew).toBe(4);
    // A deck under a limited one is held by both.
    expect(buildDueQueue(snapshots, NOW, DEVICE, { Bible: { newPerDay: 2, reviewsPerDay: 50 }, "Bible/OT": { newPerDay: 3, reviewsPerDay: 50 } }).items).toHaveLength(5);
    // The device's limit still holds over every deck.
    expect(buildDueQueue(snapshots, NOW, { newPerDay: 4, reviewsPerDay: 200 }, { Geography: { newPerDay: 9, reviewsPerDay: 9 } }).items).toHaveLength(4);
  });

  it("limits Ungrouped only for the palaces in no group, and counts today's work in its own deck", () => {
    const metToday = stop("met", -1, { repetitions: 1, interval: 1, lastReviewedAt: EARLIER_TODAY });
    const snapshots = [palace("loose", null, [metToday, ...news(2)]), palace("capitals", "Geography", [metToday, ...news(2)])];
    const limited = buildDueQueue(snapshots, NOW, DEVICE, { "": { newPerDay: 2, reviewsPerDay: 50 } });
    // Ungrouped met one card today, so one more fits; Geography is limited only by the device.
    expect(fromEach(limited)).toEqual({ capitals: 2, loose: 1 });
  });

  it("is not applied without the device's limits, as the Strength tab reads the queue", () => {
    expect(buildDueQueue([palace("law", "Bible", news(3))], NOW, undefined, { Bible: { newPerDay: 0, reviewsPerDay: 0 } }).items).toHaveLength(3);
  });
});
