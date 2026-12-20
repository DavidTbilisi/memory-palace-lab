import { NEDF_SLOTS, type AnalyticsEvent, type MemoryNode, type NedfSlot } from "../entities/types";
import { parseAnalyticsPayload } from "./analyticsService";
import type { DueQueueSnapshot } from "./dueQueue";
import { NEDF_SLOT_LABELS, isSlotFilled } from "./nedf";
import { pictureOf } from "./multipleChoice";

/**
 * The OSNF check (Once-Seen-Never-Forget, backlog 26): what a node still lacks before it counts as
 * encoded, and the five recall questions asked 24 hours after the learner starts the check.
 *
 * Pure: no React, no store. A check lives in two analytics events, so it syncs like any review.
 */

export const OSNF_WAIT_MS = 24 * 60 * 60 * 1000;

export type OsnfPart = "picture" | NedfSlot;

export const OSNF_PART_LABELS: Record<OsnfPart, string> = { picture: "Picture", ...NEDF_SLOT_LABELS };

/** The parts a node lacks. `isPicture`: the node is itself an image on the canvas. */
export function osnfMissing(node: Pick<MemoryNode, "content" | "imageUrl" | "nedf">, isPicture = false): OsnfPart[] {
  return [
    ...(isPicture || pictureOf(node) ? [] : (["picture"] as const)),
    ...NEDF_SLOTS.filter((slot) => !isSlotFilled(node.nedf, slot)),
  ];
}

export const OSNF_AXES = ["picture", "scene", "distinguisher", "failure", "use"] as const;
export type OsnfAxis = (typeof OSNF_AXES)[number];

/** Each question, answered from the node's title alone, and what to fix when it is missed. */
export const OSNF_QUESTIONS: Record<OsnfAxis, { label: string; ask: string; fix: string }> = {
  picture: {
    label: "Picture",
    ask: "Can you see its picture again? (within 2 seconds)",
    fix: "Give it a new picture before anything else.",
  },
  scene: {
    label: "Scene",
    ask: "What is the scene that carries it? (within 3 seconds)",
    fix: "Rework the Name-hook: exaggerate it, add movement and a sense.",
  },
  distinguisher: {
    label: "Distinguisher",
    ask: "What is it most easily confused with, and how do they differ? (within 5 seconds)",
    fix: "Pick a different nearest neighbour and rewrite the Distinguisher.",
  },
  failure: {
    label: "Failure",
    ask: "Where does it go wrong? Name one case. (within 5 seconds)",
    fix: "Rewrite the Failure as a concrete scenario.",
  },
  use: {
    label: "Use",
    ask: "Use it once now: produce, classify or apply it. (within 3 seconds)",
    fix: "Drill it on its own again, then mixed with others.",
  },
};

export type OsnfState =
  | { status: "waiting" | "due"; startedAt: string; dueAt: string }
  | { status: "checked"; checkedAt: string; missed: OsnfAxis[] };

/** A node id can repeat in a copied palace, so a check belongs to a node in a palace. */
export function osnfKey(palaceId: string | null | undefined, nodeId: string): string {
  return `${palaceId ?? ""}:${nodeId}`;
}

/**
 * Where each started check stands, by `osnfKey`. The latest event decides; events may come in any order.
 * The node id is in the payload: the desktop database refuses an event whose `nodeId` is not saved yet,
 * and clears that column on every save.
 */
export function osnfStates(events: readonly AnalyticsEvent[], nowIso = new Date().toISOString()): Map<string, OsnfState> {
  const latest = new Map<string, AnalyticsEvent>();
  for (const event of events) {
    if (event.eventType !== "osnf_check_started" && event.eventType !== "osnf_checked") continue;
    const { nodeId } = parseAnalyticsPayload(event);
    if (typeof nodeId !== "string") continue;
    const key = osnfKey(event.palaceId, nodeId);
    const known = latest.get(key);
    if (!known || Date.parse(event.createdAt) > Date.parse(known.createdAt)) latest.set(key, event);
  }
  const states = new Map<string, OsnfState>();
  for (const [key, event] of latest) {
    if (event.eventType === "osnf_checked") {
      const { missed } = parseAnalyticsPayload(event);
      states.set(key, {
        status: "checked",
        checkedAt: event.createdAt,
        missed: Array.isArray(missed) ? OSNF_AXES.filter((axis) => missed.includes(axis)) : [],
      });
      continue;
    }
    const dueMs = Date.parse(event.createdAt) + OSNF_WAIT_MS;
    states.set(key, {
      status: dueMs <= Date.parse(nowIso) ? "due" : "waiting",
      startedAt: event.createdAt,
      dueAt: new Date(dueMs).toISOString(),
    });
  }
  return states;
}

export type DueOsnfCheck = { palaceId: string; palaceName: string; dueAt: string; node: MemoryNode };

/** The checks to ask now, longest overdue first. A node deleted since it was started is left out. */
export function dueOsnfChecks(
  snapshots: readonly Pick<DueQueueSnapshot, "palace" | "nodes">[],
  events: readonly AnalyticsEvent[],
  nowIso = new Date().toISOString(),
): DueOsnfCheck[] {
  const states = osnfStates(events, nowIso);
  if (states.size === 0) return [];
  return snapshots
    .flatMap(({ palace, nodes }) =>
      nodes.flatMap((node) => {
        const state = states.get(osnfKey(palace.id, node.id));
        return state?.status === "due" ? [{ palaceId: palace.id, palaceName: palace.name, dueAt: state.dueAt, node }] : [];
      }),
    )
    .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
}
