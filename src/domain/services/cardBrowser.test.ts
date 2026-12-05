import { describe, expect, it } from "vitest";
import type { Locus, MemoryNode } from "../entities/types";
import { browserRows, filterBrowserRows, type BrowserState } from "./cardBrowser";
import type { DueQueueSnapshot } from "./dueQueue";

const NOW = "2026-12-05T12:00:00.000Z";
const PAST = "2026-12-01T00:00:00.000Z";
const LATER = "2026-12-20T00:00:00.000Z";

const node = (id: string, title: string, more: Partial<MemoryNode> = {}) =>
  ({ id, objectId: id, title, content: "", kind: "memory", portal: null, ...more }) as MemoryNode;
const stop = (id: string, orderIndex: number, more: Partial<Locus> = {}) =>
  ({ id, routeId: "r1", nodeId: `n-${id}`, orderIndex, label: "", interval: 5, easeFactor: 2.5, repetitions: 2, lastReviewedAt: PAST, nextReviewAt: LATER, ...more }) as Locus;

const snapshot = {
  palace: { id: "p1", name: "Georgia", createdAt: PAST },
  routes: [
    { id: "r1", palaceId: "p1", name: "Cities" },
    { id: "r2", palaceId: "p1", name: "Draft", inReview: false },
  ],
  nodes: [
    node("n-known", "Tbilisi", { content: "<p>on the Kura</p>", tags: ["capital"] }),
    node("n-due", "Batumi"),
    node("n-new", "{{c1::Kutaisi}} is in {{c2::Imereti}}"),
    node("n-leech", "Gori"),
    node("n-held", "Telavi"),
    node("n-skip", "Poti"),
    node("n-draft", "Mtskheta"),
  ],
  loci: [
    stop("due", 1, { nextReviewAt: PAST }),
    stop("known", 0, { label: "Capital" }),
    stop("new", 2, { lastReviewedAt: null, repetitions: 0, nextReviewAt: PAST, step: 0 }),
    stop("leech", 3, { lapses: 8, step: 0, nextReviewAt: LATER }),
    stop("held", 4, { suspended: true, nextReviewAt: PAST }),
    stop("skip", 5, { buriedUntil: LATER, nextReviewAt: PAST }),
    stop("draft", 0, { routeId: "r2", nextReviewAt: PAST }),
  ],
} as unknown as DueQueueSnapshot;

const rows = browserRows([snapshot], NOW);
const found = (text: string, state: BrowserState = "all", palaceId: string | null = null) =>
  filterBrowserRows(rows, { text, state, palaceId }).map((row) => row.locusId);

describe("card browser", () => {
  it("lists every stop in its route's order, with its cards counted and its blanks filled in", () => {
    expect(rows.map((row) => row.locusId)).toEqual(["known", "due", "new", "leech", "held", "skip", "draft"]);
    expect(rows[0]).toMatchObject({ cue: "Capital", answer: "Tbilisi", routeName: "Cities", stopNumber: 0, cards: 1, nextReviewAt: LATER });
    expect(rows[2]).toMatchObject({ answer: "Kutaisi is in Imereti", cards: 2, kinds: ["new"] });
    expect(rows.slice(4).map((row) => [row.held, row.draft, row.due])).toEqual([["suspended", false, false], ["skipped", false, false], [null, true, false]]);
  });

  it("finds a stop by its cue, answer, note, tag or route, with every word in any order", () => {
    expect(found("kura capital")).toEqual(["known"]);
    expect(found("KUTAISI imereti")).toEqual(["new"]);
    expect(found("draft")).toEqual(["draft"]);
    expect(found("kura batumi")).toEqual([]);
    expect(found("<p>")).toEqual([]);
    expect(found("", "all", "p2")).toEqual([]);
  });

  it("filters by where a stop stands", () => {
    expect(found("", "due")).toEqual(["due", "new"]);
    expect(found("", "new")).toEqual(["new"]);
    expect(found("", "learning")).toEqual(["leech"]);
    expect(found("", "leech")).toEqual(["leech"]);
    expect(found("", "held")).toEqual(["held", "skip"]);
    expect(found("", "review")).toEqual(["known", "due", "held", "skip", "draft"]);
  });
});
