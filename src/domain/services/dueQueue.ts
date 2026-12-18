import type { CardKey, Locus, MemoryEdge, MemoryNode, MemoryRoute, Palace } from "../entities/types";
import { composeAtlasPath, splitAtlasPath } from "./atlasHierarchy";
import { cardNodeOf, dueStopCards, stopCards, type CardNode, type StopCard } from "./nedf";
import { isLearning, startOfToday } from "./spacedRepetition";

/**
 * Looks up what decides a node's cards: its NEDF slots and whether it is a timeline event. Stops
 * on nodes with no cards review on their single schedule.
 */
export type CardLookup = (nodeId: string) => CardNode;

const NO_CARDS: CardLookup = () => null;

/** A lookup over a snapshot's nodes. */
export function cardLookup(nodes: readonly Pick<MemoryNode, "id" | "title" | "nedf" | "storeRole" | "address">[]): CardLookup {
  const byId = new Map(nodes.map((node) => [node.id, cardNodeOf(node)]));
  return (nodeId) => byId.get(nodeId);
}

/**
 * The one definition of "what is due": every consumer (nav badge, Review
 * page, Insights stat cards, Next-up card) derives from `buildDueQueue`.
 */
export type GlobalDueItem = {
  palaceId: string;
  palaceName: string;
  routeId: string;
  routeName: string;
  nodeId: string;
  locusId: string;
  locusLabel: string;
  nodeTitle: string;
  nextReviewAt: string;
  /** The card a review of this stop asks (its most overdue); null for a stop without cards. */
  slot: CardKey | null;
  /** How many of the stop's cards are due; 1 for a stop without slots. */
  dueCards: number;
  /** The stop's place on its route, from 0: names a stop with no label without giving away its node. */
  stopNumber: number;
  /**
   * Where the card asked stands: never rated, being repeated within the day on its learning
   * steps, or known and back for review. The daily limits hold back the first and the last.
   */
  kind: DueKind;
};

export type DueKind = "new" | "learning" | "review";

/** How much a day's queue takes on: cards never rated before, and reviews of known ones. */
export type ReviewLimits = { newPerDay: number; reviewsPerDay: number };

export const DEFAULT_REVIEW_LIMITS: ReviewLimits = { newPerDay: 20, reviewsPerDay: 200 };

/**
 * Limits of single decks, by atlas path ("" is Ungrouped). A deck's limit holds for it and every
 * deck under it together, inside the device's limits.
 */
export type DeckLimits = Readonly<Record<string, ReviewLimits>>;

/** The decks whose limits hold for a palace at this atlas path: its own and those above it. */
function limitingDecks(atlasPath: string | null | undefined, deckLimits: DeckLimits): string[] {
  const path = composeAtlasPath(splitAtlasPath(atlasPath));
  return Object.keys(deckLimits).filter((deck) => (deck === "" ? path === "" : path === deck || path.startsWith(`${deck}/`)));
}

/** What the day's limits left out, in words; null when they held nothing back. */
export function heldBackNote(queue: Pick<DueQueue, "heldNew" | "heldReviews">): string | null {
  const parts = [
    queue.heldNew > 0 ? `${queue.heldNew} new ${queue.heldNew === 1 ? "stop" : "stops"}` : null,
    queue.heldReviews > 0 ? `${queue.heldReviews} ${queue.heldReviews === 1 ? "review" : "reviews"}` : null,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return `${parts.join(" and ")} left for another day: today's limit is reached.`;
}

export type DueQueueSnapshot = {
  palace: Palace;
  routes: MemoryRoute[];
  loci: Locus[];
  nodes: MemoryNode[];
  /** Not needed for due-ness; the Strength tab reads confusion links from them. */
  edges?: Pick<MemoryEdge, "sourceNodeId" | "targetNodeId" | "kind">[];
};

export type DueQueue = {
  items: GlobalDueItem[];
  countByPalace: Map<string, number>;
  countByRoute: Map<string, number>;
  /** Mean scheduled interval (days) across loci that have one; null when none do. */
  averageInterval: number | null;
  /** Due stops left out because the day's limits are used up: new ones, and reviews. */
  heldNew: number;
  heldReviews: number;
};

export function compareDueItems(a: GlobalDueItem, b: GlobalDueItem): number {
  const dueCmp = Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt);
  if (dueCmp !== 0) return dueCmp;
  if (a.palaceName !== b.palaceName) return a.palaceName.localeCompare(b.palaceName);
  if (a.routeName !== b.routeName) return a.routeName.localeCompare(b.routeName);
  // Cards imported together are due together: ask them in the route's order.
  if (a.stopNumber !== b.stopNumber) return a.stopNumber - b.stopNumber;
  return a.nodeTitle.localeCompare(b.nodeTitle);
}

/** A route marked "not in review" is a draft: its stops keep their schedule but are never due. */
export function isRouteInReview(route: Pick<MemoryRoute, "inReview"> | null | undefined): boolean {
  return route?.inReview !== false;
}

/** The loci that count toward review: every stop except those on draft routes. */
export function reviewedLoci<T extends Pick<Locus, "routeId">>(
  loci: readonly T[],
  routes: readonly Pick<MemoryRoute, "id" | "inReview">[],
): T[] {
  const drafts = new Set(routes.filter((route) => !isRouteInReview(route)).map((route) => route.id));
  return drafts.size === 0 ? [...loci] : loci.filter((locus) => !drafts.has(locus.routeId));
}

function meanInterval(cards: readonly StopCard[]): number | null {
  const intervals = cards.map((card) => card.schedule.interval).filter((value) => value > 0);
  if (intervals.length === 0) return null;
  return Math.round(intervals.reduce((total, value) => total + value, 0) / intervals.length);
}

/** Mean scheduled interval over every card (one per NEDF slot, or the stop's own), rounded. */
export function averageLocusInterval(
  loci: readonly Locus[],
  nowIso = new Date().toISOString(),
  cardsOf: CardLookup = NO_CARDS,
): number | null {
  return meanInterval(loci.flatMap((locus) => stopCards(locus, cardsOf(locus.nodeId), nowIso)));
}

/** Number of stops with anything due now (the nav badge and stat cards). */
export function countDueLoci(
  loci: readonly Locus[],
  nowIso = new Date().toISOString(),
  cardsOf: CardLookup = NO_CARDS,
): number {
  return loci.filter((locus) => dueStopCards(locus, cardsOf(locus.nodeId), nowIso).length > 0).length;
}

export function dueKind(card: StopCard): DueKind {
  if (!card.schedule.lastReviewedAt) return "new";
  return isLearning(card.schedule) ? "learning" : "review";
}

/**
 * What today has already taken on, read from the schedules themselves: cards rated since the
 * day began, split into ones met for the first time and reviews.
 * shortcut: a card met yesterday and still on its learning steps today counts as new again;
 * count from the rating log instead if the new-card limit needs to be exact.
 */
function doneToday(cards: readonly StopCard[], nowIso: string): { fresh: number; reviews: number } {
  const dayStart = Date.parse(startOfToday(nowIso));
  let fresh = 0;
  let reviews = 0;
  for (const { schedule } of cards) {
    if (!schedule.lastReviewedAt || Date.parse(schedule.lastReviewedAt) < dayStart) continue;
    if (!schedule.lapses && (isLearning(schedule) || schedule.repetitions <= 1)) fresh += 1;
    else reviews += 1;
  }
  return { fresh, reviews };
}

/**
 * Build the cross-palace queue from already-loaded snapshots. Pure. With `limits`, due stops
 * beyond the day's allowance are left out and counted; a card on its learning steps is never
 * held back, since stopping it half-learned would waste the steps already done.
 */
export function buildDueQueue(
  snapshots: readonly DueQueueSnapshot[],
  nowIso = new Date().toISOString(),
  limits?: ReviewLimits,
  deckLimits: DeckLimits = {},
): DueQueue {
  const all: GlobalDueItem[] = [];
  const countByPalace = new Map<string, number>();
  const countByRoute = new Map<string, number>();
  const cards: StopCard[] = [];
  // What is left today of each limit an item must fit: the device's, then its decks'.
  type Allowance = { newLeft: number; reviewsLeft: number };
  const decksLeft = new Map<string, Allowance>();
  const allowancesByPalace = new Map<string, Allowance[]>();

  for (const snapshot of snapshots) {
    const routeById = new Map(snapshot.routes.map((route) => [route.id, route]));
    const nodeById = new Map(snapshot.nodes.map((node) => [node.id, node]));
    const cardsOf = cardLookup(snapshot.nodes);
    const loci = reviewedLoci(snapshot.loci, snapshot.routes);
    const stopNumberById = new Map<string, number>();
    for (const route of snapshot.routes) {
      snapshot.loci
        .filter((locus) => locus.routeId === route.id)
        .sort((a, b) => a.orderIndex - b.orderIndex)
        .forEach((locus, index) => stopNumberById.set(locus.id, index));
    }
    const palaceCards = loci.flatMap((locus) => stopCards(locus, cardsOf(locus.nodeId), nowIso));
    cards.push(...palaceCards);
    if (limits) {
      const decks = limitingDecks(snapshot.palace.atlasPath, deckLimits);
      const palaceDone = doneToday(palaceCards, nowIso);
      allowancesByPalace.set(
        snapshot.palace.id,
        decks.map((deck) => {
          const limit = deckLimits[deck]!;
          const left = decksLeft.get(deck) ?? { newLeft: limit.newPerDay, reviewsLeft: limit.reviewsPerDay };
          left.newLeft -= palaceDone.fresh;
          left.reviewsLeft -= palaceDone.reviews;
          decksLeft.set(deck, left);
          return left;
        }),
      );
    }
    for (const locus of loci) {
      const due = dueStopCards(locus, cardsOf(locus.nodeId), nowIso);
      if (due.length === 0) continue;
      const route = routeById.get(locus.routeId);
      if (!route) continue;
      const node = nodeById.get(locus.nodeId);
      all.push({
        palaceId: snapshot.palace.id,
        palaceName: snapshot.palace.name,
        routeId: route.id,
        routeName: route.name,
        nodeId: locus.nodeId,
        locusId: locus.id,
        locusLabel: locus.label,
        nodeTitle: node?.title?.trim() || "Untitled node",
        nextReviewAt: due[0]!.schedule.nextReviewAt,
        slot: due[0]!.slot,
        dueCards: due.length,
        stopNumber: stopNumberById.get(locus.id) ?? locus.orderIndex,
        kind: dueKind(due[0]!),
      });
    }
  }

  all.sort(compareDueItems);
  const done = limits ? doneToday(cards, nowIso) : { fresh: 0, reviews: 0 };
  const device: Allowance = limits
    ? { newLeft: limits.newPerDay - done.fresh, reviewsLeft: limits.reviewsPerDay - done.reviews }
    : { newLeft: Infinity, reviewsLeft: Infinity };
  let heldNew = 0;
  let heldReviews = 0;
  // Most overdue first, so what a limit holds back is what has waited least.
  const items = all.filter((item) => {
    if (item.kind === "learning") return true;
    const key = item.kind === "new" ? "newLeft" : "reviewsLeft";
    const allowances = [device, ...(allowancesByPalace.get(item.palaceId) ?? [])];
    if (allowances.every((allowance) => allowance[key] > 0)) {
      for (const allowance of allowances) allowance[key] -= 1;
      return true;
    }
    if (item.kind === "new") heldNew += 1;
    else heldReviews += 1;
    return false;
  });
  for (const item of items) {
    countByPalace.set(item.palaceId, (countByPalace.get(item.palaceId) ?? 0) + 1);
    countByRoute.set(item.routeId, (countByRoute.get(item.routeId) ?? 0) + 1);
  }
  return { items, countByPalace, countByRoute, averageInterval: meanInterval(cards), heldNew, heldReviews };
}

export const EMPTY_DUE_QUEUE: DueQueue = {
  items: [],
  countByPalace: new Map(),
  countByRoute: new Map(),
  averageInterval: null,
  heldNew: 0,
  heldReviews: 0,
};
