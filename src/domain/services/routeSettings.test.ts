import { describe, expect, it } from "vitest";
import {
  decodeRouteSettings,
  decodeStopSettings,
  encodeRouteSettings,
  encodeStopSettings,
} from "./routeSettings";

describe("route settings codec", () => {
  it("round-trips color and visibility", () => {
    const json = encodeRouteSettings({ color: "emerald", hidden: true });
    expect(JSON.parse(json)).toEqual({ color: "emerald", hidden: true });
    expect(decodeRouteSettings(json)).toEqual({ color: "emerald", hidden: true });
  });

  it("encodes a plain route as an empty object", () => {
    expect(encodeRouteSettings({})).toBe("{}");
    expect(encodeRouteSettings({ color: null, hidden: false })).toBe("{}");
  });

  it("falls back to defaults for missing, malformed, or unknown values", () => {
    expect(decodeRouteSettings(null)).toEqual({});
    expect(decodeRouteSettings("")).toEqual({});
    expect(decodeRouteSettings("not json")).toEqual({});
    expect(decodeRouteSettings("[1,2]")).toEqual({});
    expect(decodeRouteSettings('{"color":"plaid","hidden":"yes"}')).toEqual({});
  });

  it("round-trips route metadata in order, including empty values", () => {
    const metadata = [
      { key: "difficulty", value: "advanced" },
      { key: "prereq", value: "Gate of SOLID" },
      { key: "mode", value: null },
    ];
    const json = encodeRouteSettings({ color: "sky", metadata });
    expect(JSON.parse(json)).toEqual({ color: "sky", metadata });
    expect(decodeRouteSettings(json)).toEqual({ color: "sky", metadata });
    expect(encodeRouteSettings({ metadata: [] })).toBe("{}");
  });

  it("keeps only well-formed metadata tags", () => {
    const json = JSON.stringify({
      metadata: [{ key: "prereq", value: "Gate" }, { key: "", value: "x" }, { key: "n", value: 3 }, "bad", null],
    });
    expect(decodeRouteSettings(json)).toEqual({ metadata: [{ key: "prereq", value: "Gate" }] });
    expect(decodeRouteSettings('{"metadata":"#prereq:Gate"}')).toEqual({});
  });

  it("round-trips walk direction, review, and notes", () => {
    const settings = {
      direction: "alternate" as const,
      lastWalkDirection: "reverse" as const,
      inReview: false,
      notes: "Enter by the east gate.\nSlow down in the library.",
    };
    const json = encodeRouteSettings(settings);
    expect(JSON.parse(json)).toEqual(settings);
    expect(decodeRouteSettings(json)).toEqual(settings);
  });

  it("leaves the default walk, review, and notes values out", () => {
    expect(
      encodeRouteSettings({ direction: "forward", inReview: true, notes: "  " }),
    ).toBe("{}");
    expect(
      decodeRouteSettings('{"direction":"sideways","lastWalkDirection":"up","inReview":"no","notes":3}'),
    ).toEqual({});
    expect(decodeRouteSettings('{"direction":"forward","inReview":true}')).toEqual({});
  });

  it("keeps a forward last walk, which an alternate route needs to flip from", () => {
    const json = encodeRouteSettings({ direction: "alternate", lastWalkDirection: "forward" });
    expect(decodeRouteSettings(json)).toEqual({ direction: "alternate", lastWalkDirection: "forward" });
  });
});

describe("stop settings codec", () => {
  const view = { x: -412.5, y: -230, w: 825, h: 460.25 };

  it("round-trips a saved view", () => {
    const json = encodeStopSettings({ view });
    expect(JSON.parse(json)).toEqual({ view });
    expect(decodeStopSettings(json)).toEqual({ view });
  });

  it("encodes a stop without a view as an empty object", () => {
    expect(encodeStopSettings({})).toBe("{}");
    expect(encodeStopSettings({ view: null })).toBe("{}");
  });

  it("keeps only the view's own numbers", () => {
    const extra = { ...view, zoom: 2 } as typeof view;
    expect(JSON.parse(encodeStopSettings({ view: extra }))).toEqual({ view });
  });

  it("reads missing, malformed, or impossible views as no view", () => {
    expect(decodeStopSettings(null)).toEqual({});
    expect(decodeStopSettings("{}")).toEqual({});
    expect(decodeStopSettings("not json")).toEqual({});
    expect(decodeStopSettings('{"view":{"x":0,"y":0,"w":0,"h":10}}')).toEqual({});
    expect(decodeStopSettings('{"view":{"x":"1","y":0,"w":10,"h":10}}')).toEqual({});
    expect(decodeStopSettings('{"view":{"x":0,"y":0,"w":10}}')).toEqual({});
    expect(encodeStopSettings({ view: { x: Number.NaN, y: 0, w: 10, h: 10 } })).toBe("{}");
  });

  it("round-trips a section name, alone or with a view", () => {
    expect(decodeStopSettings(encodeStopSettings({ section: "Kitchen" }))).toEqual({ section: "Kitchen" });
    const json = encodeStopSettings({ view, section: " Attic " });
    expect(JSON.parse(json)).toEqual({ view, section: "Attic" });
    expect(decodeStopSettings(json)).toEqual({ view, section: "Attic" });
  });

  it("drops a blank or non-text section and keeps the view", () => {
    expect(encodeStopSettings({ section: "   " })).toBe("{}");
    expect(encodeStopSettings({ section: null })).toBe("{}");
    expect(decodeStopSettings(JSON.stringify({ view, section: 7 }))).toEqual({ view });
  });

  it("round-trips a learning step and lapse count, alone or inside a card's schedule", () => {
    const card = { interval: 1, easeFactor: 2.3, repetitions: 0, nextReviewAt: "2026-12-01T10:10:00.000Z", lastReviewedAt: null };
    const stop = { step: 1, lapses: 2, slotSchedules: { essence: { ...card, step: 0, lapses: 1 } } };
    expect(decodeStopSettings(encodeStopSettings(stop))).toEqual(stop);
    // A stop that is not being learned and never lapsed stores neither.
    expect(encodeStopSettings({ step: undefined, lapses: 0 })).toBe("{}");
    expect(decodeStopSettings('{"step":"1","lapses":-3}')).toEqual({});
  });

  it("round-trips the pictures and sounds asked with the cue, and stores none when blank", () => {
    const stop = { cueMedia: '<p><img src="data:image/png;base64,AA"></p>' };
    expect(decodeStopSettings(encodeStopSettings(stop))).toEqual(stop);
    expect(encodeStopSettings({ cueMedia: "  " })).toBe("{}");
    expect(decodeStopSettings('{"cueMedia":7}')).toEqual({});
  });

  it("round-trips a suspended stop and a skip, and stores neither when unset", () => {
    const held = { suspended: true, buriedUntil: "2026-12-02T00:00:00.000Z" };
    expect(decodeStopSettings(encodeStopSettings(held))).toEqual(held);
    expect(encodeStopSettings({ suspended: false, buriedUntil: null })).toBe("{}");
    expect(decodeStopSettings('{"suspended":"yes","buriedUntil":"soon"}')).toEqual({});
  });
});
