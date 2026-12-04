import { describe, expect, it } from "vitest";
import type { Locus } from "../entities/types";
import { clozeAnswer, clozeCards, clozeCardText, withoutClozeMarks } from "./cloze";
import { cardLabel, cardNodeOf, decodeSlotSchedules, nodeCards, rateStopCard, stopCards } from "./nedf";
import { typedAnswerFor } from "./typedAnswer";

const TITLE = "{{c1::Tbilisi}} is the capital of {{c2::Georgia::country}}, on the {{c1::Kura}}";
const NOW = "2026-12-05T10:00:00.000Z";

describe("cloze cards", () => {
  it("reads one card a number, in number order", () => {
    expect(clozeCards("{{c10::a}} {{c2::b}} {{c2::c}}")).toEqual(["cloze2", "cloze10"]);
    expect(clozeCards("no marks, {{c0::zero}}, {{c1::}} and {{plain}}")).toEqual([]);
  });

  it("opens the blanks of its own number and fills in the rest", () => {
    expect(clozeCardText("cloze1", TITLE)).toMatchObject({
      cue: "[…] is the capital of Georgia, on the […]",
      answer: "Tbilisi, Kura — Tbilisi is the capital of Georgia, on the Kura",
    });
    expect(clozeCardText("cloze2", TITLE, "A note").cue).toBe("Tbilisi is the capital of [country], on the Kura");
    expect(clozeCardText("cloze2", TITLE, "A note").answer).toBe("Georgia — Tbilisi is the capital of Georgia, on the Kura — A note");
  });

  it("takes the missing words as the typed answer, and the plain sentence for any other card", () => {
    expect(clozeAnswer(TITLE, "cloze1")).toBe("Tbilisi, Kura");
    expect(typedAnswerFor("cloze2", TITLE)).toBe("Georgia");
    expect(typedAnswerFor("essence", TITLE)).toBe(withoutClozeMarks(TITLE));
  });

  it("gives each blank its own schedule, which survives being saved", () => {
    const node = cardNodeOf({ title: TITLE, nedf: null });
    expect(nodeCards(node)).toEqual(["cloze1", "cloze2"]);
    const stop: Locus = { id: "l", routeId: "r", nodeId: "n", orderIndex: 0, label: "", nextReviewAt: NOW };
    const rated = rateStopCard(stop, "cloze2", "easy", NOW);
    const saved = { ...rated, slotSchedules: decodeSlotSchedules(JSON.parse(JSON.stringify(rated.slotSchedules))) };
    const [first, second] = stopCards(saved, node, NOW);
    expect(first!.schedule.nextReviewAt).toBe(NOW);
    expect(Date.parse(second!.schedule.nextReviewAt)).toBeGreaterThan(Date.parse(NOW));
    expect(decodeSlotSchedules({ cloze0: saved.slotSchedules!.cloze2, clozeX: saved.slotSchedules!.cloze2 })).toBeUndefined();
    expect(cardLabel("cloze2")).toBe("Cloze 2");
  });
});
