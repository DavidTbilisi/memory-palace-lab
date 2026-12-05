import { describe, expect, it } from "vitest";
import type { RecallRating } from "../entities/types";
import { nextMemory, rateSchedule } from "./fsrs";
import { newCardSchedule, normalizeLocusSchedule, reviewStateOf, type LocusScheduleState } from "./spacedRepetition";

const NOW = "2026-12-05T09:00:00.000Z";
const RATINGS: RecallRating[] = ["again", "hard", "good", "easy"];
const daysAgo = (days: number) => new Date(Date.parse(NOW) - days * 86_400_000).toISOString();
const known = (interval: number, easeFactor: number, changes: Partial<LocusScheduleState> = {}): LocusScheduleState => ({
  interval,
  easeFactor,
  repetitions: 7,
  nextReviewAt: NOW,
  lastReviewedAt: daysAgo(interval),
  ...changes,
});
const memories = (schedule: LocusScheduleState) =>
  RATINGS.map((rating) => {
    const { stability, difficulty } = rateSchedule(schedule, rating, NOW, true);
    return [stability, difficulty];
  });

/** Every expected pair below is what Anki 26.09.5 itself gives for the same card, with its default weights. */
describe("FSRS, against Anki", () => {
  const cases: [string, LocusScheduleState, number[][]][] = [
    ["a new card", newCardSchedule(NOW), [[0.212, 6.4133], [1.2931, 5.1122], [2.3065, 2.1181], [8.2956, 1]]],
    ["an SM-2 card, 30 days at ease 2.3", known(30, 2.3), [[2.2816, 8.9162], [53.4546, 7.8261], [69, 6.7361], [103.0431, 5.646]]],
    ["an SM-2 card at the lowest ease", known(10, 1.3), [[1.334, 9.9852], [12.2078, 9.9852], [13.6711, 9.9852], [16.8757, 9.9852]]],
    ["a card on its due day", known(20, 2.5, { stability: 20, difficulty: 5 }), [[1.9436, 8.3418], [43.6044, 6.666], [59.249, 4.9902], [93.5095, 3.3145]]],
    ["the same card, 20 days late", known(20, 2.5, { stability: 20, difficulty: 5, lastReviewedAt: daysAgo(40) }), [[2.1249, 8.3418], [57.1834, 6.666], [81.8281, 4.9902], [135.7978, 3.3145]]],
    ["the same card, the same day", known(20, 2.5, { stability: 20, difficulty: 5, lastReviewedAt: NOW }), [[5.8304, 8.3418], [20, 6.666], [20, 4.9902], [29.6834, 3.3145]]],
    ["a hard card", known(2, 2.5, { stability: 2, difficulty: 9 }), [[0.5119, 9.6565], [3.1547, 9.3214], [3.92, 8.9862], [5.596, 8.6511]]],
  ];
  it.each(cases)("moves the memory of %s as Anki does", (_, schedule, expected) => {
    memories(schedule).forEach(([stability, difficulty], index) => {
      expect(stability).toBeCloseTo(expected[index]![0]!, 2);
      expect(difficulty).toBeCloseTo(expected[index]![1]!, 2);
    });
  });
});

describe("rateSchedule", () => {
  it("takes the days from the memory, and keeps a better rating further away", () => {
    const days = (schedule: LocusScheduleState) => RATINGS.slice(1).map((rating) => rateSchedule(schedule, rating, NOW, true).interval);
    expect(days(known(30, 2.3))).toEqual([53, 69, 103]);
    expect(days(known(20, 2.5, { stability: 20, difficulty: 5, lastReviewedAt: NOW }))).toEqual([20, 21, 30]);
    expect(rateSchedule(known(30, 2.3), "good", NOW, true).nextReviewAt).toBe("2027-02-12T09:00:00.000Z");
  });

  it("keeps the learning steps, then leaves them for the days the memory has earned", () => {
    const first = rateSchedule(newCardSchedule(NOW), "good", NOW, true);
    expect([first.step, first.nextReviewAt]).toEqual([1, "2026-12-05T09:10:00.000Z"]);
    const learned = rateSchedule(first, "good", NOW, true);
    expect([learned.step, learned.interval]).toEqual([undefined, 2]);
    expect(rateSchedule(newCardSchedule(NOW), "easy", NOW, true).interval).toBe(8);
  });

  it("counts a lapse and brings the failed card back with less memory", () => {
    const failed = rateSchedule(known(30, 2.3), "again", NOW, true);
    expect(failed).toMatchObject({ step: 1, lapses: 1 });
    expect(rateSchedule(failed, "good", "2026-12-05T09:10:00.000Z", true).interval).toBe(2);
  });

  it("goes on with SM-2 from the same interval when it is off, and drops the memory it would not move", () => {
    const back = rateSchedule(known(20, 2.5, { stability: 20, difficulty: 5 }), "good", NOW, false);
    expect(back.interval).toBe(50);
    expect(back).not.toHaveProperty("stability");
    expect(back).not.toHaveProperty("difficulty");
  });

  it("is undone whole: a card gets back the memory it had, or none", () => {
    const before = { id: "l", routeId: "r", nodeId: "n", orderIndex: 0, label: "", ...known(30, 2.3) };
    expect({ ...rateSchedule(before, "good", NOW, true), ...reviewStateOf(before) }.stability).toBeUndefined();
  });

  it("reads half a memory state, or an impossible one, as none", () => {
    for (const memory of [{ stability: 20 }, { stability: -1, difficulty: 5 }, { stability: 20, difficulty: 11 }]) {
      const read = normalizeLocusSchedule(known(20, 2.5, memory), NOW);
      expect(read).not.toHaveProperty("stability");
      expect(read).not.toHaveProperty("difficulty");
    }
  });

  it("never lets a memory run away", () => {
    let memory = nextMemory(null, 4, 0);
    for (let i = 0; i < 60; i += 1) memory = nextMemory(memory, 4, 36_500);
    expect(memory).toEqual({ stability: 36_500, difficulty: 1 });
  });
});
