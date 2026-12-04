import { describe, expect, it } from "vitest";
import { checkTypedAnswer, typedAnswerFor } from "./typedAnswer";

describe("typedAnswerFor", () => {
  it("expects the title, or the date when the card asks for one", () => {
    expect(typedAnswerFor(null, " Lamp ")).toBe("Lamp");
    expect(typedAnswerFor("essence", "BFS")).toBe("BFS");
    expect(typedAnswerFor("dateToEvent", "Moon landing", "1969-07")).toBe("Moon landing");
    expect(typedAnswerFor("eventToDate", "Moon landing", "1969-07")).toBe("1969-07");
  });

  it("expects nothing when there is nothing to compare with", () => {
    expect(typedAnswerFor(null, "  ")).toBeNull();
    expect(typedAnswerFor("failure", "BFS")).toBeNull();
  });
});

describe("checkTypedAnswer", () => {
  const correct = (typed: string, expected: string) => checkTypedAnswer(typed, expected).correct;

  it("ignores capitals, spacing, curly quotes and how an accent is composed", () => {
    expect(correct("  the   krebs cycle ", "The Krebs cycle")).toBe(true);
    expect(correct("l’eau", "L'eau")).toBe(true);
    expect(correct("café", "café")).toBe(true);
  });

  it("counts accents, punctuation and digits", () => {
    expect(correct("cafe", "café")).toBe(false);
    expect(correct("C", "C++")).toBe(false);
    expect(correct("644", "0644")).toBe(false);
  });

  it("marks what does not belong and what was left out", () => {
    expect(checkTypedAnswer("Hoistng", "Hoisting")).toEqual({
      correct: false,
      typed: [{ text: "Hoistng", same: true }],
      expected: [
        { text: "Hoist", same: true },
        { text: "i", same: false },
        { text: "ng", same: true },
      ],
    });
    expect(checkTypedAnswer("xyz", "ab")).toEqual({
      correct: false,
      typed: [{ text: "xyz", same: false }],
      expected: [{ text: "ab", same: false }],
    });
  });

  it("takes a date however it is written, only on a card that asks for a date", () => {
    expect(checkTypedAnswer("490 bc", "490 BCE", "eventToDate").correct).toBe(true);
    expect(checkTypedAnswer("1910 to 1913", "1910–1913", "eventToDate").correct).toBe(true);
    expect(checkTypedAnswer("1968", "1969", "eventToDate").correct).toBe(false);
    expect(checkTypedAnswer("490 bc", "490 BCE").correct).toBe(false);
  });
});
