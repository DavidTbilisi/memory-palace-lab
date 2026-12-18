import { describe, expect, it } from "vitest";
import type { Locus, MemoryNode } from "../entities/types";
import { choicesFor } from "./multipleChoice";

const node = (id: string, title: string, content = "", imageUrl: string | null = null) =>
  ({ id, objectId: id, title, content, kind: "memory", portal: null, imageUrl }) as MemoryNode;
const stop = (id: string, routeId: string, nodeId: string, label = "") =>
  ({ id, routeId, nodeId, label, orderIndex: 0 }) as Locus;

const nodes = [
  node("a", "Tbilisi", '<p>On the Kura</p><p><img src="data:image/png;base64,AAA"></p>'),
  node("b", "Paris"),
  node("c", "Rome", "", "https://example.test/rome.png"),
  node("d", "Oslo"),
  node("e", "Lima"),
  node("f", "tbilisi"),
];
const loci = [
  stop("s1", "r1", "a", "Georgia"),
  stop("s2", "r1", "b", "France"),
  stop("s3", "r1", "c", "Italy"),
  stop("s4", "r2", "d", "Norway"),
  stop("s5", "r2", "e", "Peru"),
  stop("s6", "r1", "f", "Georgia again"),
];

describe("multiple choice", () => {
  it("offers the right node and 3 others, from its own route first, each once, with its picture", () => {
    const choices = choicesFor({ locusId: "s1", routeId: "r1", slot: null }, loci, nodes, "seed")!;
    expect(choices).toHaveLength(4);
    // Paris and Rome share the route; "tbilisi" would be the same answer twice.
    expect(choices.map((choice) => choice.text)).toEqual(expect.arrayContaining(["Tbilisi", "Paris", "Rome"]));
    expect(choices.map((choice) => choice.text)).not.toContain("tbilisi");
    expect(choices.find((choice) => choice.text === "Tbilisi")!.image).toBe("data:image/png;base64,AAA");
    expect(choices.find((choice) => choice.text === "Rome")!.image).toBe("https://example.test/rome.png");
    // Same seed, same order: the buttons hold still while the card is asked.
    expect(choicesFor({ locusId: "s1", routeId: "r1", slot: null }, loci, nodes, "seed")).toEqual(choices);
  });

  it("offers cues on a reverse card, and nothing on cards it cannot answer", () => {
    const reverse = choicesFor({ locusId: "s2", routeId: "r1", slot: "reverse" }, loci, nodes, "x")!;
    expect(reverse.map((choice) => choice.text)).toContain("France");
    expect(reverse.every((choice) => choice.image === null)).toBe(true);
    expect(choicesFor({ locusId: "s2", routeId: "r1", slot: "cloze1" }, loci, nodes, "x")).toBeNull();
    expect(choicesFor({ locusId: "s1", routeId: "r1", slot: null }, [loci[0]!], nodes, "x")).toBeNull();
  });

  it("shows a number stop's image, the note's first phrase, not the number the cue gives away", () => {
    const numbers = [
      node("n8", "48", "<p>Velvet · first consonant V = 8</p><p>🔗 onto velvet</p>"),
      node("n7", "47", "<p>Vacuum &amp; dust — V = 7</p>"),
      node("n6", "46", "Pig<br>more"),
      node("n0", "40"),
    ];
    const stops = numbers.map((n) => stop(`s${n.id}`, "r", n.id));
    const choices = choicesFor({ locusId: "sn8", routeId: "r", slot: null }, stops, numbers, "x")!;
    // "40" has no note, so it has nothing to show and is left out.
    expect(choices.map((choice) => choice.text).sort()).toEqual(["Pig", "Vacuum & dust", "Velvet"]);
  });

  it("offers meanings when the stop is labelled with its own node's title, so the cue is not an answer", () => {
    const words = [
      node("w1", "être", "<p>to be</p><p>Context: Je suis au musée.</p>"),
      node("w2", "avoir", "<p>to have</p>"),
      node("w3", "pas", "<p>not (ne … pas)</p>"),
    ];
    const stops = words.map((w) => stop(`s${w.id}`, "r", w.id, w.title));
    const choices = choicesFor({ locusId: "sw1", routeId: "r", slot: null }, stops, words, "x")!;
    expect(choices.map((choice) => choice.text).sort()).toEqual(["not (ne … pas)", "to be", "to have"]);
  });
});
