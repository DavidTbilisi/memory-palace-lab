import { describe, expect, it } from "vitest";
import { scoreRedraw } from "./redraw";

describe("scoreRedraw", () => {
  it("scores right ÷ stops and counts what is still unmarked", () => {
    expect(scoreRedraw(["a", "b", "c", "d"], { a: "right", b: "wrong", c: "right", x: "right" })).toEqual({
      stops: 4,
      right: 2,
      missing: 0,
      wrong: 1,
      unmarked: 1,
      scorePct: 50,
    });
  });

  it("scores an empty route as 0 without dividing by zero", () => {
    expect(scoreRedraw([], {}).scorePct).toBe(0);
  });
});
