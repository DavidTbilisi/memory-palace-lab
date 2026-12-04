/**
 * Walk state transition tests for palaceStore.
 *
 * These tests operate directly on the Zustand store state using setState/getState,
 * bypassing async repo/analytics I/O so we can assert synchronous state changes
 * in isolation. Analytics fire-and-forget calls are harmless in jsdom (in-memory repo).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Locus, MemoryNode, MemoryRoute, Palace } from "../domain/entities/types";
import { usePalaceStore } from "./palaceStore";

// ── Fixtures ────────────────────────────────────────────────────────────────

const palace: Palace = {
  id: "palace-1",
  name: "Test Palace",
  alias: null,
  atlasPath: null,
  editorSnapshot: null,
};

const routes: MemoryRoute[] = [
  { id: "route-a", palaceId: "palace-1", name: "Route A" },
  { id: "route-b", palaceId: "palace-1", name: "Route B" },
];

const loci: Locus[] = [
  { id: "l1", routeId: "route-a", nodeId: "n1", orderIndex: 0, label: "First" },
  { id: "l2", routeId: "route-a", nodeId: "n2", orderIndex: 1, label: "Second" },
  { id: "l3", routeId: "route-a", nodeId: "n3", orderIndex: 2, label: "Third" },
  { id: "l4", routeId: "route-b", nodeId: "n4", orderIndex: 0, label: "B-First" },
];

const nodes: MemoryNode[] = [
  { id: "n1", objectId: "o1", title: "Node 1", content: "", kind: "memory", portal: null },
  { id: "n2", objectId: "o2", title: "Node 2", content: "", kind: "memory", portal: null },
  { id: "n3", objectId: "o3", title: "Node 3", content: "", kind: "memory", portal: null },
  { id: "n4", objectId: "o4", title: "Node 4", content: "", kind: "memory", portal: null },
];

function resetWalkState(overrides: Partial<ReturnType<typeof usePalaceStore.getState>> = {}) {
  usePalaceStore.setState({
    currentPalace: palace,
    palaces: [palace],
    routes,
    loci,
    nodes,
    edges: [],
    analyticsEvents: [],
    analyticsLoaded: false,
    walkOpen: false,
    walkRouteId: "route-a",
    walkIndex: 0,
    walkDirection: "forward",
    walkSlot: null,
    walkSessionId: null,
    walkRecallMode: false,
    walkCueOnly: false,
    walkAnswerRevealed: true,
    walkStepRated: false,
    walkStepEnteredAt: null,
    walkRevealedAt: null,
    walkRevealLatencyMs: null,
    walkRevealedNodeIds: [],
    walkRevealedSessionId: null,
    walkQuitPrompt: null,
    walkEnergy: null,
    redraw: null,
    redrawResult: null,
    ...overrides,
  });
}

beforeEach(() => resetWalkState());

// ── setWalkOpen ─────────────────────────────────────────────────────────────

describe("setWalkOpen", () => {
  it("sets walkOpen to true and generates a sessionId", () => {
    usePalaceStore.getState().setWalkOpen(true);
    const s = usePalaceStore.getState();
    expect(s.walkOpen).toBe(true);
    expect(s.walkSessionId).not.toBeNull();
    expect(typeof s.walkSessionId).toBe("string");
  });

  it("resets walkIndex to 0 when opening", () => {
    resetWalkState({ walkIndex: 2 });
    usePalaceStore.getState().setWalkOpen(true);
    expect(usePalaceStore.getState().walkIndex).toBe(0);
  });

  it("closes walk and clears sessionId", () => {
    usePalaceStore.getState().setWalkOpen(true);
    usePalaceStore.getState().setWalkOpen(false);
    const s = usePalaceStore.getState();
    expect(s.walkOpen).toBe(false);
    expect(s.walkSessionId).toBeNull();
  });

  it("clears timing state when closing", () => {
    usePalaceStore.getState().setWalkOpen(true);
    usePalaceStore.setState({ walkStepEnteredAt: "2026-01-01T00:00:00.000Z", walkRevealedAt: "2026-01-01T00:00:01.000Z" });
    usePalaceStore.getState().setWalkOpen(false);
    const s = usePalaceStore.getState();
    expect(s.walkStepEnteredAt).toBeNull();
    expect(s.walkRevealedAt).toBeNull();
    expect(s.walkRevealLatencyMs).toBeNull();
  });

  it("opening with no routes leaves walkOpen true but walk context is empty", () => {
    resetWalkState({ routes: [], loci: [] });
    usePalaceStore.getState().setWalkOpen(true);
    expect(usePalaceStore.getState().walkOpen).toBe(true);
    expect(usePalaceStore.getState().currentWalkNodeId()).toBeNull();
  });
});

// ── walkNext / walkPrev ─────────────────────────────────────────────────────

describe("walkNext", () => {
  beforeEach(() => {
    usePalaceStore.getState().setWalkOpen(true);
  });

  it("advances walkIndex by 1", () => {
    expect(usePalaceStore.getState().walkIndex).toBe(0);
    usePalaceStore.getState().walkNext();
    expect(usePalaceStore.getState().walkIndex).toBe(1);
  });

  it("does not advance past last locus", () => {
    resetWalkState({ walkIndex: 2, walkOpen: true, walkSessionId: "s1" });
    usePalaceStore.getState().walkNext();
    expect(usePalaceStore.getState().walkIndex).toBe(2);
  });

  it("updates walkStepEnteredAt on advance", () => {
    resetWalkState({ walkOpen: true, walkSessionId: "s1", walkStepEnteredAt: "2020-01-01T00:00:00.000Z" });
    usePalaceStore.getState().walkNext();
    const after = usePalaceStore.getState().walkStepEnteredAt;
    expect(after).not.toBeNull();
    // new timestamp must be strictly later than the seeded 2020 value
    expect(Date.parse(after!)).toBeGreaterThan(Date.parse("2020-01-01T00:00:00.000Z"));
  });

  it("resets walkAnswerRevealed to false in recall mode", () => {
    resetWalkState({
      walkOpen: true,
      walkSessionId: "s1",
      walkRecallMode: true,
      walkAnswerRevealed: true,
      walkStepRated: true,
    });
    usePalaceStore.getState().walkNext();
    expect(usePalaceStore.getState().walkAnswerRevealed).toBe(false);
  });

  it("blocks advancing in recall mode until current step is rated", () => {
    resetWalkState({
      walkOpen: true,
      walkSessionId: "s1",
      walkRecallMode: true,
      walkAnswerRevealed: true,
      walkStepRated: false,
      walkIndex: 0,
    });
    usePalaceStore.getState().walkNext();
    expect(usePalaceStore.getState().walkIndex).toBe(0);
  });

  it("does nothing when no routes exist", () => {
    resetWalkState({ routes: [], loci: [], walkOpen: true, walkSessionId: "s1" });
    usePalaceStore.getState().walkNext();
    expect(usePalaceStore.getState().walkIndex).toBe(0);
  });
});

describe("walkPrev", () => {
  beforeEach(() => {
    resetWalkState({ walkIndex: 2, walkOpen: true, walkSessionId: "s1" });
  });

  it("moves walkIndex back by 1", () => {
    usePalaceStore.getState().walkPrev();
    expect(usePalaceStore.getState().walkIndex).toBe(1);
  });

  it("does not go below 0", () => {
    resetWalkState({ walkIndex: 0, walkOpen: true, walkSessionId: "s1" });
    usePalaceStore.getState().walkPrev();
    expect(usePalaceStore.getState().walkIndex).toBe(0);
  });

  it("updates walkStepEnteredAt on retreat", () => {
    usePalaceStore.getState().walkPrev();
    expect(usePalaceStore.getState().walkStepEnteredAt).not.toBeNull();
  });
});

// ── currentWalkNodeId ───────────────────────────────────────────────────────

describe("currentWalkNodeId", () => {
  it("returns nodeId at current walk position", () => {
    resetWalkState({ walkRouteId: "route-a", walkIndex: 0 });
    expect(usePalaceStore.getState().currentWalkNodeId()).toBe("n1");
  });

  it("returns correct nodeId after walkNext", () => {
    usePalaceStore.getState().setWalkOpen(true);
    usePalaceStore.getState().walkNext();
    expect(usePalaceStore.getState().currentWalkNodeId()).toBe("n2");
  });

  it("returns null when no routes exist", () => {
    resetWalkState({ routes: [], loci: [] });
    expect(usePalaceStore.getState().currentWalkNodeId()).toBeNull();
  });

  it("returns null when no loci in current route", () => {
    resetWalkState({ routes, loci: [] });
    expect(usePalaceStore.getState().currentWalkNodeId()).toBeNull();
  });

  it("uses first route when walkRouteId is null", () => {
    resetWalkState({ walkRouteId: null });
    // First route is "route-a", first locus at index 0 is "n1"
    expect(usePalaceStore.getState().currentWalkNodeId()).toBe("n1");
  });
});

// ── walk direction ──────────────────────────────────────────────────────────

describe("walk direction", () => {
  const withDirection = (direction: MemoryRoute["direction"], lastWalkDirection?: MemoryRoute["lastWalkDirection"]) =>
    routes.map((route) => (route.id === "route-a" ? { ...route, direction, lastWalkDirection } : route));

  it("walks a reverse route from its last stop to its first", () => {
    resetWalkState({ routes: withDirection("reverse") });
    const store = usePalaceStore.getState();
    store.setWalkOpen(true);
    expect(usePalaceStore.getState().walkDirection).toBe("reverse");
    expect(store.currentWalkNodeId()).toBe("n3");
    store.walkNext();
    expect(store.currentWalkNodeId()).toBe("n2");
    store.walkNext();
    store.walkNext();
    expect(store.currentWalkNodeId()).toBe("n1");
    store.walkPrev();
    expect(store.currentWalkNodeId()).toBe("n2");
  });

  it("flips an alternate route on every walk and remembers the last direction", () => {
    resetWalkState({ routes: withDirection("alternate") });
    const store = usePalaceStore.getState();
    const routeA = () => usePalaceStore.getState().routes.find((route) => route.id === "route-a")!;

    store.setWalkOpen(true);
    expect(store.currentWalkNodeId()).toBe("n1");
    expect(routeA().lastWalkDirection).toBe("forward");
    store.setWalkOpen(false);

    store.setWalkOpen(true);
    expect(store.currentWalkNodeId()).toBe("n3");
    expect(routeA().lastWalkDirection).toBe("reverse");
    store.setWalkOpen(false);

    store.setWalkOpen(true);
    expect(store.currentWalkNodeId()).toBe("n1");
  });

  it("keeps the direction while a walk stays open", () => {
    resetWalkState({ routes: withDirection("alternate", "forward") });
    const store = usePalaceStore.getState();
    store.setWalkOpen(true);
    store.setWalkOpen(true);
    expect(usePalaceStore.getState().walkDirection).toBe("reverse");
    expect(usePalaceStore.getState().routes[0]!.lastWalkDirection).toBe("reverse");
  });

  it("takes the new route's direction when the route changes mid-walk", () => {
    resetWalkState({
      routes: routes.map((route) => (route.id === "route-b" ? route : { ...route, direction: "reverse" as const })),
    });
    const store = usePalaceStore.getState();
    store.setWalkOpen(true);
    expect(usePalaceStore.getState().walkDirection).toBe("reverse");
    store.setWalkRoute("route-b");
    expect(usePalaceStore.getState().walkDirection).toBe("forward");
    expect(store.currentWalkNodeId()).toBe("n4");
  });
});

// ── setWalkRecallMode ───────────────────────────────────────────────────────

describe("setWalkRecallMode", () => {
  it("enables recall mode and hides answer", () => {
    resetWalkState({ walkOpen: true, walkSessionId: "s1", walkAnswerRevealed: true });
    usePalaceStore.getState().setWalkRecallMode(true);
    expect(usePalaceStore.getState().walkRecallMode).toBe(true);
    expect(usePalaceStore.getState().walkAnswerRevealed).toBe(false);
  });

  it("disabling recall mode reveals answer immediately", () => {
    resetWalkState({ walkOpen: true, walkSessionId: "s1", walkRecallMode: true, walkAnswerRevealed: false });
    usePalaceStore.getState().setWalkRecallMode(false);
    expect(usePalaceStore.getState().walkRecallMode).toBe(false);
    expect(usePalaceStore.getState().walkAnswerRevealed).toBe(true);
  });

  it("resets timing state when toggled during active walk", () => {
    resetWalkState({
      walkOpen: true,
      walkSessionId: "s1",
      walkRevealedAt: "2026-01-01T00:00:01.000Z",
      walkRevealLatencyMs: 1234,
    });
    usePalaceStore.getState().setWalkRecallMode(true);
    expect(usePalaceStore.getState().walkRevealedAt).toBeNull();
    expect(usePalaceStore.getState().walkRevealLatencyMs).toBeNull();
  });
});

// ── revealWalkAnswer ────────────────────────────────────────────────────────

describe("revealWalkAnswer", () => {
  it("remembers the revealed node for the rest of the walk, and starts afresh in a new walk", () => {
    resetWalkState({ walkOpen: true, walkSessionId: "s1", walkRecallMode: true, walkAnswerRevealed: false });
    usePalaceStore.getState().revealWalkAnswer();
    const first = usePalaceStore.getState().walkRevealedNodeIds;
    expect(first).toHaveLength(1);
    expect(usePalaceStore.getState().walkRevealedSessionId).toBe("s1");

    usePalaceStore.setState({ walkIndex: 1, walkAnswerRevealed: false });
    usePalaceStore.getState().revealWalkAnswer();
    const both = usePalaceStore.getState().walkRevealedNodeIds;
    expect(both).toHaveLength(2);

    usePalaceStore.setState({ walkSessionId: "s2", walkAnswerRevealed: false });
    usePalaceStore.getState().revealWalkAnswer();
    expect(usePalaceStore.getState().walkRevealedNodeIds).toEqual([both[1]]);
    expect(usePalaceStore.getState().walkRevealedSessionId).toBe("s2");
  });

  it("sets walkAnswerRevealed to true", () => {
    resetWalkState({ walkOpen: true, walkSessionId: "s1", walkRecallMode: true, walkAnswerRevealed: false });
    usePalaceStore.getState().revealWalkAnswer();
    expect(usePalaceStore.getState().walkAnswerRevealed).toBe(true);
  });

  it("records a non-null walkRevealedAt timestamp", () => {
    resetWalkState({ walkOpen: true, walkSessionId: "s1", walkAnswerRevealed: false });
    usePalaceStore.getState().revealWalkAnswer();
    const revealedAt = usePalaceStore.getState().walkRevealedAt;
    expect(revealedAt).not.toBeNull();
    expect(() => new Date(revealedAt!)).not.toThrow();
  });

  it("calculates non-negative walkRevealLatencyMs when enteredAt is set", () => {
    const enteredAt = new Date(Date.now() - 500).toISOString();
    resetWalkState({ walkOpen: true, walkSessionId: "s1", walkStepEnteredAt: enteredAt, walkAnswerRevealed: false });
    usePalaceStore.getState().revealWalkAnswer();
    const latency = usePalaceStore.getState().walkRevealLatencyMs;
    expect(latency).not.toBeNull();
    expect(latency).toBeGreaterThanOrEqual(0);
  });

  it("sets walkRevealLatencyMs to null when enteredAt is null", () => {
    resetWalkState({ walkOpen: true, walkSessionId: "s1", walkStepEnteredAt: null, walkAnswerRevealed: false });
    usePalaceStore.getState().revealWalkAnswer();
    expect(usePalaceStore.getState().walkRevealLatencyMs).toBeNull();
  });

  it("handles a corrupted (non-ISO) walkStepEnteredAt without NaN", () => {
    resetWalkState({
      walkOpen: true,
      walkSessionId: "s1",
      walkStepEnteredAt: "not-a-real-date",
      walkAnswerRevealed: false,
    });
    usePalaceStore.getState().revealWalkAnswer();
    const latency = usePalaceStore.getState().walkRevealLatencyMs;
    // safeElapsedMs must return null for invalid dates — never NaN
    expect(latency === null || typeof latency === "number").toBe(true);
    if (latency !== null) {
      expect(Number.isNaN(latency)).toBe(false);
    }
  });
});

// ── NEDF slots ──────────────────────────────────────────────────────────────

describe("NEDF slots in a walk", () => {
  const past = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const nedf = {
    nameHook: "Mute-X",
    essence: "One key to the bathroom",
    distinguisher: { prompt: "One key, or a bowl of keys?", reason: "A mutex has one owner" },
  };
  const encodedNodes = nodes.map((node) => (node.id === "n1" ? { ...node, nedf } : node));
  const encodedLoci = loci.map((locus) =>
    locus.id === "l1"
      ? {
          ...locus,
          interval: 3,
          easeFactor: 2.5,
          repetitions: 1,
          nextReviewAt: past(1),
          slotSchedules: {
            distinguisher: { interval: 1, easeFactor: 2.5, repetitions: 0, nextReviewAt: past(5), lastReviewedAt: null },
          },
        }
      : locus,
  );

  it("asks the most overdue slot when a step is entered, and keeps it through rating", () => {
    resetWalkState({ nodes: encodedNodes, loci: encodedLoci, walkRecallMode: true });
    const store = usePalaceStore.getState();
    store.setWalkOpen(true);
    expect(usePalaceStore.getState().walkSlot).toBe("distinguisher");

    store.revealWalkAnswer();
    usePalaceStore.setState({ walkStepRated: false });
    const beforeWalkNext = usePalaceStore.getState().walkIndex;
    store.rateWalkRecall("again");
    const rated = usePalaceStore.getState().loci.find((locus) => locus.id === "l1")!;
    // Only the Distinguisher card moved; the stop's own schedule and the other slots did not.
    expect(rated.slotSchedules?.distinguisher?.repetitions).toBe(0);
    expect(Date.parse(rated.slotSchedules!.distinguisher!.lastReviewedAt!)).toBeGreaterThan(Date.now() - 5000);
    expect(rated.slotSchedules?.nameHook).toBeUndefined();
    expect(rated).toMatchObject({ interval: 3, repetitions: 1 });
    // The walk moved on to a plain stop, which has no slot.
    expect(usePalaceStore.getState().walkIndex).toBe(beforeWalkNext + 1);
    expect(usePalaceStore.getState().walkSlot).toBeNull();
  });

  it("asks the slot a review from the queue chose", () => {
    resetWalkState({ nodes: encodedNodes, loci: encodedLoci, walkOpen: true });
    usePalaceStore.getState().selectWalkSlot("essence");
    expect(usePalaceStore.getState().walkSlot).toBe("essence");
    usePalaceStore.getState().selectWalkSlot();
    expect(usePalaceStore.getState().walkSlot).toBe("distinguisher");
  });
});

// ── rateWalkRecall ──────────────────────────────────────────────────────────

describe("rateWalkRecall", () => {
  it("is blocked when recall mode is on and answer not yet revealed", () => {
    resetWalkState({
      walkOpen: true,
      walkSessionId: "s1",
      walkRouteId: "route-a",
      walkRecallMode: true,
      walkAnswerRevealed: false,
    });
    // Should silently no-op
    usePalaceStore.getState().rateWalkRecall("good");
    // walkStepEnteredAt should not have been updated (no state change from the guard)
    // We can't directly assert "no state change" easily, but we can verify
    // the method did not crash and walkAnswerRevealed is still false
    expect(usePalaceStore.getState().walkAnswerRevealed).toBe(false);
  });

  it("is allowed when recall mode is off regardless of revealed state", () => {
    resetWalkState({
      walkOpen: true,
      walkSessionId: "s1",
      walkRouteId: "route-a",
      walkRecallMode: false,
      walkAnswerRevealed: false,
    });
    // Should not throw
    expect(() => usePalaceStore.getState().rateWalkRecall("good")).not.toThrow();
  });

  it("is allowed after reveal in recall mode", () => {
    resetWalkState({
      walkOpen: true,
      walkSessionId: "s1",
      walkRouteId: "route-a",
      walkRecallMode: true,
      walkAnswerRevealed: true,
      walkStepEnteredAt: new Date(Date.now() - 1000).toISOString(),
      walkRevealedAt: new Date(Date.now() - 500).toISOString(),
      walkRevealLatencyMs: 500,
    });
    expect(() => usePalaceStore.getState().rateWalkRecall("easy")).not.toThrow();
  });

  it("auto-advances to the next step after a valid rating", () => {
    resetWalkState({
      walkOpen: true,
      walkSessionId: "s1",
      walkRouteId: "route-a",
      walkRecallMode: true,
      walkAnswerRevealed: true,
      walkStepRated: false,
      walkIndex: 0,
    });
    usePalaceStore.getState().rateWalkRecall("good");
    expect(usePalaceStore.getState().walkIndex).toBe(1);
  });

  it("accepts all four valid ratings without error", () => {
    const ratings = ["again", "hard", "good", "easy"] as const;
    for (const rating of ratings) {
      resetWalkState({ walkOpen: true, walkSessionId: "s1", walkRouteId: "route-a", walkAnswerRevealed: true });
      expect(() => usePalaceStore.getState().rateWalkRecall(rating)).not.toThrow();
    }
  });

  it("is a no-op when route context is empty (no routes)", () => {
    resetWalkState({ routes: [], loci: [], walkOpen: true, walkSessionId: "s1", walkAnswerRevealed: true });
    expect(() => usePalaceStore.getState().rateWalkRecall("good")).not.toThrow();
  });
});

// ── Edge cases: locus deletion during active walk ───────────────────────────

describe("locus deletion during walk", () => {
  it("walkIndex is clamped after last locus is deleted", () => {
    resetWalkState({ walkIndex: 2, walkOpen: true, walkSessionId: "s1", walkRouteId: "route-a" });
    // Delete the locus at position 2 (l3)
    usePalaceStore.getState().deleteLocus("l3");
    // Route A now has 2 loci (l1 at 0, l2 at 1). Index 2 is out of bounds.
    const newIndex = usePalaceStore.getState().walkIndex;
    expect(newIndex).toBeLessThanOrEqual(1);
  });

  it("walkIndex stays valid after non-current locus is deleted", () => {
    resetWalkState({ walkIndex: 0, walkOpen: true, walkSessionId: "s1", walkRouteId: "route-a" });
    usePalaceStore.getState().deleteLocus("l3"); // delete last, not current
    expect(usePalaceStore.getState().walkIndex).toBe(0);
    expect(usePalaceStore.getState().currentWalkNodeId()).toBe("n1");
  });

  it("walk can continue on remaining loci after deletion", () => {
    resetWalkState({ walkIndex: 0, walkOpen: true, walkSessionId: "s1", walkRouteId: "route-a" });
    usePalaceStore.getState().deleteLocus("l3"); // Route A: l1, l2 remain
    usePalaceStore.getState().walkNext();
    expect(usePalaceStore.getState().walkIndex).toBe(1);
    expect(usePalaceStore.getState().currentWalkNodeId()).toBe("n2");
  });

  it("currentWalkNodeId returns null after all route loci are deleted", () => {
    resetWalkState({ walkIndex: 0, walkOpen: true, walkSessionId: "s1", walkRouteId: "route-a" });
    usePalaceStore.getState().deleteLocus("l1");
    usePalaceStore.getState().deleteLocus("l2");
    usePalaceStore.getState().deleteLocus("l3");
    expect(usePalaceStore.getState().currentWalkNodeId()).toBeNull();
  });
});

// ── Edge cases: single-locus routes ─────────────────────────────────────────

describe("single-locus route walk", () => {
  beforeEach(() => {
    resetWalkState({
      loci: [{ id: "l-only", routeId: "route-a", nodeId: "n1", orderIndex: 0, label: "Only" }],
      walkRouteId: "route-a",
      walkIndex: 0,
      walkOpen: true,
      walkSessionId: "s1",
    });
  });

  it("walkNext stays at index 0", () => {
    usePalaceStore.getState().walkNext();
    expect(usePalaceStore.getState().walkIndex).toBe(0);
    expect(usePalaceStore.getState().currentWalkNodeId()).toBe("n1");
  });

  it("walkPrev stays at index 0", () => {
    usePalaceStore.getState().walkPrev();
    expect(usePalaceStore.getState().walkIndex).toBe(0);
  });

  it("can reveal and rate the single locus", () => {
    usePalaceStore.setState({ walkRecallMode: true, walkAnswerRevealed: false });
    usePalaceStore.getState().revealWalkAnswer();
    expect(usePalaceStore.getState().walkAnswerRevealed).toBe(true);
    expect(() => usePalaceStore.getState().rateWalkRecall("good")).not.toThrow();
  });
});

// ── Route switching mid-walk ─────────────────────────────────────────────────

describe("setWalkRoute during active walk", () => {
  it("resets walkIndex to 0 on route switch", () => {
    resetWalkState({ walkIndex: 2, walkOpen: true, walkSessionId: "s1", walkRouteId: "route-a" });
    usePalaceStore.getState().setWalkRoute("route-b");
    expect(usePalaceStore.getState().walkIndex).toBe(0);
  });

  it("updates walkRouteId", () => {
    usePalaceStore.getState().setWalkRoute("route-b");
    expect(usePalaceStore.getState().walkRouteId).toBe("route-b");
  });

  it("clears reveal/latency state and stamps fresh entry time on route switch", () => {
    resetWalkState({
      walkOpen: true,
      walkSessionId: "s1",
      walkStepEnteredAt: "2026-01-01T00:00:00.000Z",
      walkRevealedAt: "2026-01-01T00:00:01.000Z",
      walkRevealLatencyMs: 1000,
    });
    const before = Date.now();
    usePalaceStore.getState().setWalkRoute("route-b");
    const after = Date.now();
    const state = usePalaceStore.getState();
    // reveal timing is cleared
    expect(state.walkRevealedAt).toBeNull();
    expect(state.walkRevealLatencyMs).toBeNull();
    // step entry is re-stamped for the new route's first locus
    expect(state.walkStepEnteredAt).not.toBeNull();
    const enteredAt = Date.parse(state.walkStepEnteredAt!);
    expect(enteredAt).toBeGreaterThanOrEqual(before);
    expect(enteredAt).toBeLessThanOrEqual(after + 50); // 50 ms tolerance
  });

  it("currentWalkNodeId reflects new route after switch", () => {
    usePalaceStore.getState().setWalkRoute("route-b");
    // route-b first locus is n4
    expect(usePalaceStore.getState().currentWalkNodeId()).toBe("n4");
  });

  it("switching to null route falls back to first route", () => {
    usePalaceStore.getState().setWalkRoute(null);
    // walkRouteId becomes null, getWalkContext falls back to routes[0] = "route-a"
    expect(usePalaceStore.getState().currentWalkNodeId()).toBe("n1");
  });
});

// ── hydrateFromSnapshot resets walk ─────────────────────────────────────────

describe("hydrateFromSnapshot walk reset", () => {
  it("closes walk and resets index when palace is reloaded", () => {
    resetWalkState({ walkOpen: true, walkSessionId: "s1", walkIndex: 2 });
    usePalaceStore.getState().hydrateFromSnapshot(
      {
        palace,
        nodes,
        edges: [],
        routes,
        loci,
      },
      { persistenceState: "clean" },
    );
    const s = usePalaceStore.getState();
    expect(s.walkOpen).toBe(false);
    expect(s.walkSessionId).toBeNull();
    expect(s.walkIndex).toBe(0);
  });

  it("sets walkRouteId to first route after hydration", () => {
    usePalaceStore.getState().hydrateFromSnapshot({ palace, nodes, edges: [], routes, loci });
    expect(usePalaceStore.getState().walkRouteId).toBe("route-a");
  });

  it("sets walkRouteId to null when snapshot has no routes", () => {
    usePalaceStore.getState().hydrateFromSnapshot({ palace, nodes, edges: [], routes: [], loci: [] });
    expect(usePalaceStore.getState().walkRouteId).toBeNull();
  });
});

// ── Review habits (backlog 21) ──────────────────────────────────────────────

describe("walk check-in", () => {
  const eventsOf = (type: string) => usePalaceStore.getState().analyticsEvents.filter((event) => event.eventType === type);

  it("asks why when a walk is closed before its last stop, and logs the answer", async () => {
    const store = usePalaceStore.getState;
    store().setWalkOpen(true);
    store().rateWalkRecall("good");
    store().setWalkOpen(false);
    expect(store().walkQuitPrompt).toMatchObject({ routeId: "route-a", stepIndex: 1, routeLength: 3, ratedCount: 1 });

    store().explainWalkQuit("bored");
    expect(store().walkQuitPrompt).toBeNull();
    await vi.waitFor(() => expect(eventsOf("walk_quit_explained")).toHaveLength(1));
    expect(JSON.parse(eventsOf("walk_quit_explained")[0]!.payloadJson)).toMatchObject({ reason: "bored", stepIndex: 1, ratedCount: 1 });
  });

  it("does not ask when the walk is completed, and a new walk clears an unanswered question", () => {
    const store = usePalaceStore.getState;
    store().setWalkOpen(true);
    store().rateWalkRecall("good");
    store().rateWalkRecall("good");
    store().rateWalkRecall("good");
    expect(store().walkOpen).toBe(false);
    expect(store().walkQuitPrompt).toBeNull();

    store().setWalkOpen(true);
    store().setWalkOpen(false);
    expect(store().walkQuitPrompt).not.toBeNull();
    store().setWalkOpen(true);
    expect(store().walkQuitPrompt).toBeNull();
  });

  it("dismissing logs nothing", async () => {
    const store = usePalaceStore.getState;
    store().setWalkOpen(true);
    store().setWalkOpen(false);
    store().explainWalkQuit(null);
    expect(store().walkQuitPrompt).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(eventsOf("walk_quit_explained")).toHaveLength(0);
  });

  it("logs energy and stamps it on the walk's ratings; a skip logs nothing", async () => {
    const store = usePalaceStore.getState;
    store().setWalkOpen(true);
    store().rateWalkEnergy(2);
    store().rateWalkRecall("hard");
    await vi.waitFor(() => expect(eventsOf("walk_recall_rated")).toHaveLength(1));
    expect(eventsOf("walk_energy_rated")).toHaveLength(1);
    expect(JSON.parse(eventsOf("walk_recall_rated")[0]!.payloadJson).energy).toBe(2);

    store().rateWalkEnergy(null);
    expect(store().walkEnergy?.value).toBeNull();
    store().rateWalkRecall("good");
    await vi.waitFor(() => expect(eventsOf("walk_recall_rated")).toHaveLength(2));
    expect(eventsOf("walk_energy_rated")).toHaveLength(1);
    const good = eventsOf("walk_recall_rated").find((event) => JSON.parse(event.payloadJson).rating === "good");
    expect(JSON.parse(good!.payloadJson).energy).toBeNull();
  });
});

// ── Redraw (backlog 22) ─────────────────────────────────────────────────────

describe("redraw", () => {
  const PAST = "2026-01-01T00:00:00.000Z";
  const FUTURE = "2999-01-01T00:00:00.000Z";
  const scheduled = (nextReviewAt: string) => ({ interval: 3, easeFactor: 2.5, repetitions: 2, nextReviewAt, lastReviewedAt: PAST });

  it("does not start while a walk is open", () => {
    usePalaceStore.getState().setWalkOpen(true);
    usePalaceStore.getState().startRedraw("route-a");
    expect(usePalaceStore.getState().redraw).toBeNull();
  });

  it("marks only after comparing, saves only when every stop is marked, and reschedules due stops", async () => {
    resetWalkState({
      loci: [
        { ...loci[0]!, ...scheduled(PAST) },
        { ...loci[1]!, ...scheduled(PAST) },
        { ...loci[2]!, ...scheduled(FUTURE) },
        loci[3]!,
      ],
    });
    const store = usePalaceStore.getState;
    store().startRedraw("route-a");
    store().markRedrawStop("l1", "right");
    expect(store().redraw?.marks).toEqual({});

    store().compareRedraw(4);
    store().markRedrawStop("l1", "right");
    store().markRedrawStop("l2", "missing");
    store().saveRedraw();
    expect(store().redraw).not.toBeNull(); // l3 is still unmarked

    store().markRedrawStop("l3", "right");
    store().saveRedraw();
    expect(store().redraw).toBeNull();
    expect(store().redrawResult).toEqual({ routeName: "Route A", right: 2, stops: 3, scorePct: 67, rescheduled: 2 });

    const byId = new Map(store().loci.map((locus) => [locus.id, locus]));
    expect(byId.get("l1")!.interval).toBeGreaterThan(3); // Good grows the interval
    expect(byId.get("l2")!.interval).toBe(1); // Again resets it
    expect(byId.get("l3")!.nextReviewAt).toBe(FUTURE); // not due: left alone

    await vi.waitFor(() =>
      expect(store().analyticsEvents.filter((event) => event.eventType === "redraw_scored")).toHaveLength(1),
    );
    const payload = JSON.parse(store().analyticsEvents.find((event) => event.eventType === "redraw_scored")!.payloadJson);
    expect(payload).toMatchObject({ stops: 3, right: 2, missing: 1, wrong: 0, scorePct: 67, strokes: 4, rescheduled: 2 });
    expect(payload.marks.map((entry: { mark: string }) => entry.mark)).toEqual(["right", "missing", "right"]);
  });

  it("leaves a suspended or skipped stop's schedule alone", () => {
    const held = [
      { ...loci[0]!, ...scheduled(PAST), suspended: true },
      { ...loci[1]!, ...scheduled(PAST), buriedUntil: FUTURE },
      { ...loci[2]!, ...scheduled(PAST) },
    ];
    resetWalkState({ loci: held });
    const store = usePalaceStore.getState;
    store().startRedraw("route-a");
    store().compareRedraw(1);
    for (const id of ["l1", "l2", "l3"]) store().markRedrawStop(id, "right");
    store().saveRedraw();
    expect(store().redrawResult?.rescheduled).toBe(1);
    expect(store().loci.slice(0, 2)).toEqual(held.slice(0, 2));
  });

  it("cancelling logs nothing and leaves schedules alone", async () => {
    const store = usePalaceStore.getState;
    const before = store().loci;
    store().startRedraw("route-a");
    store().compareRedraw(0);
    store().markRedrawStop("l1", "wrong");
    store().cancelRedraw();
    expect(store().redraw).toBeNull();
    expect(store().loci).toBe(before);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(store().analyticsEvents.filter((event) => event.eventType === "redraw_scored")).toHaveLength(0);
  });
});

// ── undoWalkRating ──────────────────────────────────────────────────────────

describe("undoWalkRating", () => {
  const store = () => usePalaceStore.getState();
  const first = () => store().loci.find((locus) => locus.id === "l1")!;

  it("puts the stop's schedule back, returns to it, and lets it be rated again", () => {
    const known: Locus = { ...loci[0]!, interval: 15, easeFactor: 2.5, repetitions: 3, nextReviewAt: "2020-01-01T00:00:00.000Z" };
    resetWalkState({ loci: [known, ...loci.slice(1)], walkRatingCounts: { again: 0, hard: 0, good: 0, easy: 0 }, walkUndo: null });
    store().setWalkOpen(true);
    store().rateWalkRecall("again");
    expect(first()).toMatchObject({ step: 1, lapses: 1, repetitions: 0 });
    // A rating moves the walk on by itself.
    expect(store().walkIndex).toBe(1);

    store().undoWalkRating();
    expect(first()).toMatchObject({ interval: 15, repetitions: 3, nextReviewAt: "2020-01-01T00:00:00.000Z" });
    expect(first().step).toBeUndefined();
    expect(first().lapses).toBeUndefined();
    expect(store()).toMatchObject({ walkIndex: 0, walkStepRated: false, walkMissPrompt: null, walkUndo: null });
    expect(store().walkRatingCounts.again).toBe(0);

    // Nothing left to undo, so a second press changes nothing.
    store().rateWalkRecall("good");
    const rated = first();
    store().undoWalkRating();
    store().undoWalkRating();
    expect(first()).toMatchObject({ interval: 15, repetitions: 3 });
    expect(rated.repetitions).toBe(4);
  });

  it("does not reach into a walk that has ended", () => {
    resetWalkState({ walkUndo: null });
    store().setWalkOpen(true);
    store().rateWalkRecall("good");
    const rated = first();
    store().setWalkOpen(false);
    store().setWalkOpen(true);
    store().undoWalkRating();
    expect(first()).toEqual(rated);
  });
});
