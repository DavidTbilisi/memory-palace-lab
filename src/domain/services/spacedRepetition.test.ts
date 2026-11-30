import { describe, expect, it } from "vitest";
import type { Locus, PalaceSnapshot, RecallRating } from "../entities/types";
import { buildDueQueue } from "./dueQueue";
import {
  applySm2Schedule,
  defaultLocusSchedule,
  formatGap,
  isLeech,
  isLearning,
  isStopHeld,
  startOfTomorrow,
  newCardSchedule,
  normalizeLocusSchedule,
  type LocusScheduleState,
} from "./spacedRepetition";

const NOW = "2026-12-01T10:00:00.000Z";
const after = (schedule: LocusScheduleState) => formatGap(NOW, schedule.nextReviewAt!);
const rate = (schedule: LocusScheduleState, ...ratings: RecallRating[]) =>
  ratings.reduce((current, rating) => applySm2Schedule(current, rating, NOW), schedule);

describe("learning steps", () => {
  it("asks a new card now, then a minute and ten minutes apart, then in days", () => {
    const fresh = newCardSchedule(NOW);
    expect(fresh.nextReviewAt).toBe(NOW);
    const first = rate(fresh, "good");
    expect([first.step, after(first)]).toEqual([1, "10m"]);
    const learned = rate(first, "good");
    expect(isLearning(learned)).toBe(false);
    expect(learned).not.toHaveProperty("step");
    expect([learned.repetitions, after(learned)]).toEqual([1, "1d"]);
    expect(after(rate(learned, "good"))).toBe("6d");
  });

  it("goes back to the first step on Again, repeats the step on Hard, and is learned at once on Easy", () => {
    const second = rate(newCardSchedule(NOW), "good");
    expect([rate(second, "again").step, after(rate(second, "again"))]).toEqual([0, "1m"]);
    expect([rate(second, "hard").step, after(rate(second, "hard"))]).toEqual([1, "10m"]);
    const easy = rate(newCardSchedule(NOW), "easy");
    expect([isLearning(easy), after(easy)]).toEqual([false, "2d"]);
  });

  it("brings a failed card back in ten minutes, counts the lapse, and returns it to days once passed", () => {
    const known = rate(defaultLocusSchedule(NOW), "good", "good", "good");
    expect(after(known)).toBe("15d");
    const failed = rate(known, "again");
    expect([failed.step, after(failed), failed.lapses, failed.easeFactor]).toEqual([1, "10m", 1, 2.3]);
    const back = rate(failed, "good");
    expect([isLearning(back), after(back), back.lapses]).toEqual([false, "1d", 1]);
  });

  it("does not count a lapse for a card that was never passed", () => {
    expect(rate(defaultLocusSchedule(NOW), "again")).not.toHaveProperty("lapses");
  });

  it("drops a malformed step or lapse count instead of keeping it", () => {
    const read = normalizeLocusSchedule({ ...defaultLocusSchedule(NOW), step: -1, lapses: 1.5 }, NOW);
    expect(read).not.toHaveProperty("step");
    expect(read).not.toHaveProperty("lapses");
    // A step past the last one (the steps were shortened since) reads as the last.
    expect(normalizeLocusSchedule({ step: 9 }, NOW).step).toBe(1);
  });
});

describe("formatGap", () => {
  it("names the gap in the largest unit that fits", () => {
    const at = (ms: number) => formatGap(NOW, new Date(Date.parse(NOW) + ms).toISOString());
    const [m, h, d] = [60_000, 3_600_000, 86_400_000];
    expect([at(0), at(10 * m), at(3 * h), at(6 * d), at(120 * d), at(800 * d)]).toEqual(["1m", "10m", "3h", "6d", "4mo", "2y"]);
  });
});

describe("suspend, skip and leech", () => {
  const due: Locus = { id: "l1", routeId: "r1", nodeId: "n1", orderIndex: 0, label: "Door", nextReviewAt: "2020-01-01T00:00:00.000Z" };
  const queued = (stop: Locus, nowIso = NOW) =>
    buildDueQueue(
      [
        {
          palace: { id: "p1", name: "Palace" },
          nodes: [{ id: "n1", objectId: "o1", title: "Kettle", content: "" }],
          routes: [{ id: "r1", palaceId: "p1", name: "Route" }],
          loci: [stop],
        } as unknown as PalaceSnapshot,
      ],
      nowIso,
    ).items.length;

  it("keeps a suspended stop out of the queue until it is resumed", () => {
    expect(queued(due)).toBe(1);
    expect(queued({ ...due, suspended: true })).toBe(0);
    expect(queued({ ...due, suspended: false })).toBe(1);
  });

  it("keeps a skipped stop out until the next day starts", () => {
    const until = startOfTomorrow(NOW);
    const skipped = { ...due, buriedUntil: until };
    expect(new Date(until).getHours()).toBe(0);
    expect(Date.parse(until)).toBeGreaterThan(Date.parse(NOW));
    expect(Date.parse(until) - Date.parse(NOW)).toBeLessThanOrEqual(24 * 3600_000);
    expect(queued(skipped)).toBe(0);
    expect(queued(skipped, until)).toBe(1);
    expect(isStopHeld({ buriedUntil: "not a date" }, NOW)).toBe(false);
  });

  it("calls a card a leech once it has been failed eight times after being known", () => {
    expect([isLeech({}), isLeech({ lapses: 7 }), isLeech({ lapses: 8 })]).toEqual([false, false, true]);
  });
});
