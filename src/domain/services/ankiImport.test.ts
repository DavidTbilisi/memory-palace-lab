import { describe, expect, it } from "vitest";
import { ankiDeckRows, type AnkiCard } from "./ankiImport";
import { applySm2Schedule } from "./spacedRepetition";

const NOW = "2026-12-05T09:00:00.000Z";
const CREATED = Date.parse("2026-12-01T04:00:00.000Z") / 1000;
const card = (changes: Partial<AnkiCard> = {}): AnkiCard => ({ ord: 0, type: 0, queue: 0, due: 1, ivl: 0, factor: 0, reps: 0, lapses: 0, data: "", ...changes });
const known = (changes: Partial<AnkiCard> = {}) => card({ type: 2, queue: 2, due: 14, ivl: 30, factor: 2300, reps: 7, lapses: 1, ...changes });
const stopOf = (fields: string[], cards: AnkiCard[]) => ankiDeckRows({ createdAt: CREATED, notes: [{ fields, cards }] }, NOW).rows[0]!.stop!;

describe("ankiDeckRows", () => {
  it("asks with the question side's pictures and sounds, puts the answer side's after the note, and counts those the file does not hold", () => {
    const deck = {
      createdAt: CREATED,
      media: { "red dot.png": "data:image/png;base64,AA", "a&b.mp3": "data:audio/mpeg;base64,BB" },
      notes: [
        { fields: ['Flag <img src="red dot.png">', "Georgia [sound:a&amp;b.mp3]<br>In the Caucasus"], cards: [card()] },
        { fields: ["Flag", "France <img class=x src='fr.png'> [sound:fr.mp3]"], cards: [card()] },
        { fields: ['<img src="red dot.png">', "Again"], cards: [card()] },
        { fields: ['Only an answer <img src="red dot.png">'], cards: [card()] },
      ],
    };
    const { rows, mediaLeftOut } = ankiDeckRows(deck, NOW);
    expect(rows[0]).toMatchObject({
      cue: "Flag",
      title: "Georgia",
      content: '<p>In the Caucasus</p><p><audio controls src="data:audio/mpeg;base64,BB"></audio></p>',
      stop: { cueMedia: '<p><img src="data:image/png;base64,AA"></p>' },
    });
    expect(rows[1]!.content).toBe("");
    expect(rows[1]!.stop).not.toHaveProperty("cueMedia");
    expect(rows[2]).toMatchObject({ content: "", stop: { cueMedia: '<p><img src="data:image/png;base64,AA"></p>' } });
    // A note of one field is all answer.
    expect(rows[3]).toMatchObject({ content: '<p><img src="data:image/png;base64,AA"></p>' });
    expect(rows[3]!.stop).not.toHaveProperty("cueMedia");
    expect(mediaLeftOut).toBe(2);
  });

  it("reads a note as a cue, an answer and a note", () => {
    const { rows } = ankiDeckRows({ createdAt: CREATED, notes: [{ fields: ["Capital of <b>Georgia</b>", "Tbilisi<br>On the Kura"], cards: [card()] }] }, NOW);
    expect(rows).toEqual([{ cue: "Capital of Georgia", title: "Tbilisi", content: "<p>On the Kura</p>", stop: {} }]);
  });

  it("keeps a known card's due day, interval, ease and lapses, and goes on from them", () => {
    const stop = stopOf(["a", "b"], [known()]);
    expect(stop).toEqual({
      interval: 30,
      easeFactor: 2.3,
      repetitions: 7,
      nextReviewAt: "2026-12-15T04:00:00.000Z",
      lastReviewedAt: "2026-11-15T04:00:00.000Z",
      step: undefined,
      lapses: 1,
    });
    expect(applySm2Schedule({ ...stop, repetitions: stopOf(["a", "b"], [known({ reps: 1 })]).repetitions }, "good", NOW).interval).toBe(69);
  });

  it("keeps the memory of a card that FSRS schedules in Anki", () => {
    expect(stopOf(["a", "b"], [known({ data: '{"s":33.5,"d":6.25,"dr":0.9}' })])).toMatchObject({ interval: 30, stability: 33.5, difficulty: 6.25 });
    expect(stopOf(["a", "b"], [known({ data: "{}" })])).not.toHaveProperty("stability");
    expect(stopOf(["a", "b"], [known({ data: "null" })])).not.toHaveProperty("stability");
  });

  it("starts a card failed in Anki on its last learning step, due now", () => {
    expect(stopOf(["a", "b"], [known({ type: 3, queue: 1, due: 1_796_000_000 })])).toMatchObject({ nextReviewAt: NOW, step: 1, repetitions: 0, interval: 1 });
  });

  it("asks a note with a second card both ways, each on its own schedule", () => {
    const stop = stopOf(["a", "b"], [known(), known({ ord: 1, ivl: 5 })]);
    expect(stop).toMatchObject({ interval: 30, bothWays: true, slotSchedules: { reverse: { interval: 5 } } });
    expect(stopOf(["a", "b"], [known(), known({ ord: 1, queue: -1 })]).bothWays).toBeUndefined();
  });

  it("gives each blank of a cloze note its own schedule, and no reverse", () => {
    const stop = stopOf(["{{c1::Yerevan}} is in {{c2::Armenia}}", "Old"], [card(), known({ ord: 1, ivl: 20 })]);
    expect(stop.bothWays).toBeUndefined();
    expect(Object.keys(stop.slotSchedules!)).toEqual(["cloze2"]);
    expect(stop.slotSchedules!.cloze2).toMatchObject({ interval: 20 });
  });

  it("brings each card's reviews as the stop's history, by slot, oldest first", () => {
    const at = (day: number) => Date.parse(`2026-11-0${day}T08:00:00.000Z`);
    const row = (fields: string[], cards: AnkiCard[]) => ankiDeckRows({ createdAt: CREATED, notes: [{ fields, cards }] }, NOW).rows[0]!;
    const both = row(["a", "b"], [known({ reviews: [[at(1), 3], [at(5), 1]] }), known({ ord: 1, reviews: [[at(2), 4], [at(3), 0]] })]);
    expect(both.history).toEqual([
      { at: "2026-11-01T08:00:00.000Z", rating: "good", slot: null },
      { at: "2026-11-02T08:00:00.000Z", rating: "easy", slot: "reverse" },
      { at: "2026-11-05T08:00:00.000Z", rating: "again", slot: null },
    ]);
    const cloze = row(["{{c1::Yerevan}} is in {{c2::Armenia}}", ""], [card(), known({ ord: 1, reviews: [[at(4), 2]] })]);
    expect(cloze.history).toEqual([{ at: "2026-11-04T08:00:00.000Z", rating: "hard", slot: "cloze2" }]);
    expect(row(["a", "b"], [known()])).not.toHaveProperty("history");
  });

  it("keeps a suspended note suspended", () => {
    expect(stopOf(["a", "b"], [card({ queue: -1 })])).toEqual({ suspended: true });
  });

  it("takes a card with an impossible due day as new, and counts notes without text", () => {
    expect(stopOf(["a", "b"], [known({ due: 1e15 })])).toEqual({});
    expect(ankiDeckRows({ createdAt: CREATED, notes: [{ fields: ["Flag?", '<img src="x.png">'], cards: [card()] }] }, NOW)).toMatchObject({ rows: [], skipped: 1 });
  });
});
