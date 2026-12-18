import { describe, expect, it } from "vitest";
import type { PalaceSnapshot } from "../entities/types";
import { ankiExportOf } from "./ankiExport";
import { ankiDeckRows } from "./ankiImport";

const NOW = "2026-12-05T09:00:00.000Z";
const known = { interval: 30, easeFactor: 2.3, repetitions: 7, lapses: 1, nextReviewAt: "2026-12-20T09:00:00.000Z", lastReviewedAt: "2026-11-20T09:00:00.000Z" };
const fresh = { interval: 0, easeFactor: 2.5, repetitions: 0, nextReviewAt: NOW, lastReviewedAt: null, step: 0 };

const node = (id: string, title: string, content = "") => ({ id, objectId: `o-${id}`, title, content }) as PalaceSnapshot["nodes"][number];

const snap = {
  palace: { id: "p", name: "Capitals", atlasPath: "World", createdAt: NOW, alias: null, editorSnapshot: null },
  nodes: [
    node("n1", "Tbilisi", '<p>On the Kura</p><p><audio controls src="data:audio/mpeg;base64,SUQz"></audio></p>'),
    node("n2", "{{c1::Yerevan}} is in {{c2::Armenia}}"),
    node("n3", "Lima", '<p><img src="data:image/png;base64,iVBO"></p>'),
    node("n4", "Draft only"),
  ],
  edges: [],
  routes: [
    { id: "r1", palaceId: "p", name: "Caucasus" },
    { id: "r2", palaceId: "p", name: "Ideas", inReview: false },
  ],
  loci: [
    { id: "l1", routeId: "r1", nodeId: "n1", orderIndex: 0, label: "Capital of Georgia", ...known, stability: 33.5, difficulty: 6.25, bothWays: true, slotSchedules: { reverse: fresh } },
    { id: "l2", routeId: "r1", nodeId: "n2", orderIndex: 1, label: "", ...fresh, slotSchedules: { cloze2: { ...known, interval: 5 } } },
    { id: "l3", routeId: "r1", nodeId: "n3", orderIndex: 2, label: "", ...fresh, suspended: true },
    { id: "l4", routeId: "r2", nodeId: "n4", orderIndex: 0, label: "", ...fresh },
  ],
} as unknown as PalaceSnapshot;

describe("ankiExportOf", () => {
  it("writes each reviewed stop as a note in its atlas, palace and route deck, media as files", () => {
    const out = ankiExportOf([snap], NOW);
    expect(out.notes.map((note) => [note.kind, note.deck, note.fields])).toEqual([
      ["reversed", "World::Capitals::Caucasus", ["Capital of Georgia", "Tbilisi<br><p>On the Kura</p>[sound:palace-0.mp3]"]],
      ["cloze", "World::Capitals::Caucasus", ["{{c1::Yerevan}} is in {{c2::Armenia}}", ""]],
      ["basic", "World::Capitals::Caucasus", ["Caucasus · stop 3", 'Lima<br><p><img src="palace-1.png"></p>']],
    ]);
    expect(out.media).toEqual([
      { name: "palace-0.mp3", dataUrl: "data:audio/mpeg;base64,SUQz" },
      { name: "palace-1.png", dataUrl: "data:image/png;base64,iVBO" },
    ]);
    expect(out.notes[2]!.cards[0]).toMatchObject({ type: 0, queue: -1 });
  });

  it("goes on in Anki where it stopped: the importer reads back the same schedules", () => {
    const out = ankiExportOf([snap], NOW);
    const back = ankiDeckRows({ createdAt: out.createdAt, notes: out.notes.map(({ fields, cards }) => ({ fields, cards })) }, NOW).rows;
    expect(back[0]!.stop).toMatchObject({
      interval: 30,
      easeFactor: 2.3,
      repetitions: 7,
      lapses: 1,
      nextReviewAt: "2026-12-20T00:00:00.000Z",
      stability: 33.5,
      difficulty: 6.25,
      bothWays: true,
    });
    expect(back[0]!.stop!.slotSchedules).toBeUndefined();
    expect(back[1]!.stop!.slotSchedules).toEqual({ cloze2: expect.objectContaining({ interval: 5, repetitions: 7 }) });
    expect(back[2]!.stop).toEqual({ suspended: true });
  });
});
