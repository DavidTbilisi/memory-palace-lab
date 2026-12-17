/** Cards imported with their reviews from Anki: the palace is saved, then the reviews are kept as ratings. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Editor } from "@tldraw/editor";

const { mirror } = vi.hoisted(() => ({ mirror: vi.fn(async (_events: unknown[]) => ({})) }));
vi.mock("../infrastructure/meterBridge", () => ({ meterBridge: { mirror } }));

import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";
import { parseAnalyticsPayload } from "../domain/services/analyticsService";
import { usePalaceStore } from "./palaceStore";

type Shape = { id: string; x: number; y: number; type: string; meta: Record<string, unknown>; props: { w: number; h: number } };

function fakeEditor(shapes: Shape[]): Editor {
  return {
    options: { maxShapesPerPage: 4000 },
    getSnapshot: () => ({ store: {}, schema: {} }),
    getCurrentPageShapeIds: () => new Set(shapes.map((shape) => shape.id)),
    getCurrentPageShapesSorted: () => shapes,
    getShape: (id: string) => shapes.find((shape) => shape.id === id),
    getShapePageBounds: () => null,
    createShapes: (made: Shape[]) => shapes.push(...made),
    select: () => {},
    markHistoryStoppingPoint: () => {},
  } as unknown as Editor;
}

describe("importing cards with their Anki history", () => {
  beforeEach(async () => {
    const palace = await getPalaceRepository().createPalace("History");
    usePalaceStore.setState({
      currentPalace: palace,
      editorRef: fakeEditor([]),
      routes: [{ id: "r-1", palaceId: palace.id, name: "Capitals" }],
      loci: [],
      analyticsEvents: [],
      persistenceState: "clean",
      lastError: null,
    });
    mirror.mockClear();
  });

  it("saves the palace and keeps each review as a dated rating of the new stop, off the METER bridge", async () => {
    const ok = usePalaceStore.getState().importCards("r-1", [
      {
        cue: "Capital of Georgia",
        title: "Tbilisi",
        content: "",
        history: [
          { at: "2026-11-01T08:00:00.000Z", rating: "good", slot: null },
          { at: "2026-11-09T08:00:00.000Z", rating: "again", slot: null },
        ],
      },
      { cue: "Capital of Peru", title: "Lima", content: "", history: [{ at: "2026-11-02T08:00:00.000Z", rating: "easy", slot: "reverse" }] },
      { cue: "Capital of Japan", title: "Tokyo", content: "" },
    ]);
    expect(ok).toBe(true);

    const palaceId = usePalaceStore.getState().currentPalace!.id;
    await vi.waitFor(async () =>
      expect((await getPalaceRepository().listAnalyticsEvents()).filter((e) => e.eventType === "walk_recall_rated" && e.palaceId === palaceId)).toHaveLength(3),
    );
    expect(usePalaceStore.getState().persistenceState).toBe("clean");

    const { loci } = usePalaceStore.getState();
    const stopOf = (label: string) => loci.find((locus) => locus.label === label)!;
    const ratings = (await getPalaceRepository().listAnalyticsEvents())
      .filter((e) => e.eventType === "walk_recall_rated" && e.palaceId === palaceId)
      .map((e) => ({ at: e.createdAt, node: e.nodeId, route: e.routeId, day: e.sessionId?.slice(-10), ...parseAnalyticsPayload(e) }))
      .sort((a, b) => a.at.localeCompare(b.at));
    expect(ratings).toEqual([
      expect.objectContaining({ at: "2026-11-01T08:00:00.000Z", node: stopOf("Capital of Georgia").nodeId, route: "r-1", day: "2026-11-01", rating: "good", locusId: stopOf("Capital of Georgia").id, slot: null, source: "anki" }),
      expect.objectContaining({ at: "2026-11-02T08:00:00.000Z", rating: "easy", locusId: stopOf("Capital of Peru").id, slot: "reverse" }),
      expect.objectContaining({ at: "2026-11-09T08:00:00.000Z", day: "2026-11-09", rating: "again", locusId: stopOf("Capital of Georgia").id }),
    ]);
    // The rest of the import still reaches METER; only the old reviews stay off it.
    const mirrored = mirror.mock.calls.flatMap(([events]) => events as { eventType: string }[]);
    expect(mirrored.some((event) => event.eventType === "walk_recall_rated")).toBe(false);
  });

  it("leaves a palace unsaved when no card brings a history", async () => {
    usePalaceStore.getState().importCards("r-1", [{ cue: "a", title: "A", content: "" }]);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(usePalaceStore.getState().persistenceState).toBe("dirty");
  });
});
