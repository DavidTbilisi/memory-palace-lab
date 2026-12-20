import { describe, expect, it } from "vitest";
import type { AnalyticsEvent, AnalyticsEventType, MemoryNode } from "../entities/types";
import { createAnalyticsEvent } from "./analyticsService";
import { dueOsnfChecks, osnfKey, osnfMissing, osnfStates } from "./osnfCheck";

const NOW = "2026-12-20T12:00:00.000Z";
const hoursAgo = (hours: number) => new Date(Date.parse(NOW) - hours * 3_600_000).toISOString();

const full: MemoryNode["nedf"] = {
  nameHook: "Mute-X",
  essence: "One at a time",
  distinguisher: { prompt: "One key?", reason: "One owner" },
  failure: { scenario: "Never released", correction: "Use finally" },
};
const node = (id: string, over: Partial<MemoryNode> = {}): MemoryNode => ({
  id, objectId: `o-${id}`, title: id, content: "", kind: "memory", portal: null, ...over,
} as MemoryNode);
const event = (eventType: AnalyticsEventType, nodeId: string, hours: number, payload = {}, palaceId = "p"): AnalyticsEvent =>
  createAnalyticsEvent({ eventType, eventGroup: "review", palaceId, createdAt: hoursAgo(hours), payload: { nodeId, ...payload } });
const palace = (id: string, nodes: MemoryNode[]) => ({ palace: { id, name: id, createdAt: NOW }, nodes });

describe("osnfMissing", () => {
  it("lists the picture and every slot that is not complete", () => {
    expect(osnfMissing(node("a"))).toEqual(["picture", "nameHook", "essence", "distinguisher", "failure"]);
    expect(osnfMissing(node("a", { nedf: { ...full, failure: { scenario: "Half", correction: "" } } }))).toEqual(["picture", "failure"]);
  });

  it("takes a picture from the note, the image address, or the node being an image", () => {
    expect(osnfMissing(node("a", { nedf: full, content: '<p><img src="data:image/png;base64,AA"></p>' }))).toEqual([]);
    expect(osnfMissing(node("a", { nedf: full, imageUrl: "x.png" }))).toEqual([]);
    expect(osnfMissing(node("a", { nedf: full }), true)).toEqual([]);
  });
});

describe("osnfStates", () => {
  it("is due from exactly 24 hours after the start", () => {
    const states = osnfStates([event("osnf_check_started", "early", 23.99), event("osnf_check_started", "due", 24)], NOW);
    expect(states.get(osnfKey("p", "early"))?.status).toBe("waiting");
    expect(states.get(osnfKey("p", "due"))?.status).toBe("due");
  });

  it("follows the latest event whatever order they arrive in, and drops unknown misses", () => {
    const start = event("osnf_check_started", "a", 30);
    const done = event("osnf_checked", "a", 2, { missed: ["scene", "nonsense"] });
    for (const events of [[start, done], [done, start]]) {
      expect(osnfStates(events, NOW).get(osnfKey("p", "a"))).toMatchObject({ status: "checked", missed: ["scene"] });
    }
    expect(osnfStates([event("osnf_check_started", "a", 1), done, start], NOW).get(osnfKey("p", "a"))?.status).toBe("waiting");
  });
});

describe("dueOsnfChecks", () => {
  it("lists due nodes oldest first, per palace, without deleted nodes", () => {
    const events = [
      event("osnf_check_started", "a", 25),
      event("osnf_check_started", "b", 50),
      event("osnf_check_started", "gone", 60),
      event("osnf_check_started", "waiting", 1),
    ];
    const due = dueOsnfChecks([palace("p", [node("a"), node("b"), node("waiting")]), palace("copy", [node("a")])], events, NOW);
    expect(due.map((item) => `${item.palaceId}/${item.node.id}`)).toEqual(["p/b", "p/a"]);
  });
});
