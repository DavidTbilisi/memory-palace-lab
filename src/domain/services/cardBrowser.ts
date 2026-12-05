import { withoutClozeMarks } from "./cloze";
import { cardLookup, dueKind, isRouteInReview, type DueKind, type DueQueueSnapshot } from "./dueQueue";
import { dueStopCards, stopCards } from "./nedf";
import { isLeech, isStopHeld } from "./spacedRepetition";
import { walkOrderedLoci } from "./walkService";

/** Every stop of every palace as one list to search and manage: the card browser. Pure. */

export type BrowserRow = {
  palaceId: string;
  palaceName: string;
  routeName: string;
  locusId: string;
  stopNumber: number;
  cue: string;
  answer: string;
  /** Where its cards stand; a stop with several cards can be in more than one place. */
  kinds: DueKind[];
  cards: number;
  due: boolean;
  leech: boolean;
  /** Out of review until it is resumed, or until tomorrow. */
  held: "suspended" | "skipped" | null;
  /** Its route is not in review, so it is never due. */
  draft: boolean;
  /** When its first card comes back. */
  nextReviewAt: string;
  /** What the search looks in, lower case. */
  text: string;
};

export const BROWSER_STATES = {
  all: "Every stop",
  due: "Due now",
  new: "New",
  learning: "Being learned",
  review: "Known",
  leech: "Leeches",
  held: "Suspended or skipped",
} as const;
export type BrowserState = keyof typeof BROWSER_STATES;

export type BrowserFilter = { text: string; palaceId: string | null; state: BrowserState };

/** Palace by palace and route by route, in the order of the stops. */
export function browserRows(snapshots: readonly DueQueueSnapshot[], nowIso = new Date().toISOString()): BrowserRow[] {
  return snapshots.flatMap(({ palace, routes, loci, nodes }) => {
    const nodeById = new Map(nodes.map((node) => [node.id, node]));
    const cardsOf = cardLookup(nodes);
    return routes.flatMap((route) =>
      walkOrderedLoci(
        loci.filter((locus) => locus.routeId === route.id),
        "forward",
      ).map((locus, stopNumber): BrowserRow => {
        const node = nodeById.get(locus.nodeId);
        const cards = stopCards(locus, cardsOf(locus.nodeId), nowIso);
        const answer = withoutClozeMarks(node?.title?.trim() || "Untitled node");
        const draft = !isRouteInReview(route);
        return {
          palaceId: palace.id,
          palaceName: palace.name,
          routeName: route.name,
          locusId: locus.id,
          stopNumber,
          cue: locus.label.trim(),
          answer,
          kinds: [...new Set(cards.map(dueKind))],
          cards: cards.length,
          due: !draft && dueStopCards(locus, cardsOf(locus.nodeId), nowIso).length > 0,
          leech: cards.some((card) => isLeech(card.schedule)),
          held: locus.suspended ? "suspended" : isStopHeld(locus, nowIso) ? "skipped" : null,
          draft,
          nextReviewAt: cards.map((card) => card.schedule.nextReviewAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0]!,
          // shortcut: a note's markup is searched with its words, strip it if a tag name ever gets in the way.
          text: [locus.label, answer, node?.alias, node?.content, ...(node?.tags ?? []), route.name, palace.name]
            .join("\n")
            .toLowerCase(),
        };
      }),
    );
  });
}

/** The rows that hold every word searched for, in the palace and the state picked. */
export function filterBrowserRows(rows: readonly BrowserRow[], { text, palaceId, state }: BrowserFilter): BrowserRow[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    if (palaceId && row.palaceId !== palaceId) return false;
    if (!words.every((word) => row.text.includes(word))) return false;
    if (state === "all") return true;
    if (state === "held") return row.held !== null;
    if (state === "due") return row.due;
    if (state === "leech") return row.leech;
    return row.kinds.includes(state);
  });
}
