import type { RecallRating } from "../entities/types";

/** How a stop fared in a redraw from memory (backlog 22). */
export const REDRAW_MARKS = ["right", "missing", "wrong"] as const;
export type RedrawMark = (typeof REDRAW_MARKS)[number];

export const REDRAW_MARK_LABELS: Record<RedrawMark, string> = { right: "Right", missing: "Missing", wrong: "Wrong" };

/** The rating a redraw gives a due stop: drawn right is Good; left out or drawn wrong is Again. */
export const REDRAW_RATING: Record<RedrawMark, RecallRating> = { right: "good", missing: "again", wrong: "again" };

/** Counts for a redraw, over the route's stops in order; `scorePct` is right ÷ stops. */
export function scoreRedraw(stopIds: readonly string[], marks: Readonly<Record<string, RedrawMark>>) {
  const count = (mark: RedrawMark) => stopIds.filter((id) => marks[id] === mark).length;
  const right = count("right");
  return {
    stops: stopIds.length,
    right,
    missing: count("missing"),
    wrong: count("wrong"),
    unmarked: stopIds.filter((id) => !marks[id]).length,
    scorePct: stopIds.length ? Math.round((right / stopIds.length) * 100) : 0,
  };
}
