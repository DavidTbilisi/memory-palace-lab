import { describe, expect, it } from "vitest";
import type { CanvasObject, MemoryNode, Palace } from "../entities/types";
import {
  atlasCards,
  backOut,
  buildAtlasNetwork,
  fitCamera,
  layoutAtlasNetwork,
  moveCamera,
  nodeRadius,
  project,
  projectLine,
  rimPoint,
  toCameraSpace,
  type Camera,
} from "./atlasNetwork";

const palace = (id: string, atlasPath: string | null) => ({ id, name: id, atlasPath }) as Palace;
const portal = (targetPalaceId: string) => ({ kind: "portal", portal: { targetPalaceId } }) as MemoryNode;

const network = buildAtlasNetwork([
  { palace: palace("spain", "Earth/Europe"), nodes: [portal("loose"), portal("loose"), portal("gone")] },
  { palace: palace("japan", "Earth / Asia"), nodes: [] },
  { palace: palace("loose", null), nodes: [] },
]);

describe("buildAtlasNetwork", () => {
  it("links palaces through the places in their atlas paths", () => {
    expect(network.nodes.map((n) => [n.id, n.count])).toEqual([
      ["place:Earth", 2],
      ["place:Earth/Europe", 1],
      ["place:Earth/Asia", 1],
      ["spain", 3],
      ["japan", 0],
      ["loose", 0],
    ]);
    expect(network.edges.filter((e) => e.kind === "inside").map((e) => `${e.from} > ${e.to}`)).toEqual([
      "place:Earth > place:Earth/Europe",
      "place:Earth/Europe > spain",
      "place:Earth > place:Earth/Asia",
      "place:Earth/Asia > japan",
    ]);
  });

  it("draws one portal per pair of palaces, and none to a palace that is gone", () => {
    expect(network.edges.filter((e) => e.kind === "portal")).toEqual([{ from: "spain", to: "loose", kind: "portal" }]);
  });
});

describe("atlasCards", () => {
  const node = (id: string) => ({ id, objectId: `o-${id}`, title: id === "c" ? " " : id, content: "" }) as MemoryNode;
  const object = (id: string, x: number, y: number) => ({ id: `o-${id}`, x, y, width: 180, height: 100 }) as CanvasObject;

  it("keeps the canvas layout and fits it inside the palace's circle", () => {
    const cards = atlasCards([node("a"), node("b"), node("c"), node("unplaced")], [object("a", 5000, 0), object("b", 7000, 0), object("c", 5000, 900)]);
    expect(cards.map((card) => card.title)).toEqual(["a", "b", "Untitled node"]);
    const [a, b, c] = cards;
    expect((b.x - a.x) / (c.y - a.y)).toBeCloseTo(2000 / 900);
    expect(a.y).toBeCloseTo(b.y);
    for (const { x, y, w, h } of cards) {
      expect(Math.hypot(Math.abs(x) + w / 2, Math.abs(y) + h / 2)).toBeLessThan(nodeRadius({ kind: "palace" }));
    }
  });

  it("puts a lone node in the middle, smaller than its palace", () => {
    const [card] = atlasCards([node("a")], [object("a", -400, 250)]);
    expect([card.x, card.y]).toEqual([0, 0]);
    expect(card.w).toBeLessThan(nodeRadius({ kind: "palace" }));
    expect(atlasCards([], [])).toEqual([]);
  });
});

describe("rimPoint", () => {
  const box = { x: 100, y: 50, w: 40, h: 20 };

  it("stops a line at the side of the box it comes from", () => {
    expect(rimPoint(box, { x: 0, y: 50 })).toEqual({ x: 80, y: 50 });
    expect(rimPoint(box, { x: 100, y: 150 })).toEqual({ x: 100, y: 60 });
    expect(rimPoint(box, { x: 200, y: 100 })).toEqual({ x: 120, y: 60 });
  });

  it("has no point for a line that starts inside the box", () => {
    expect(rimPoint(box, { x: 100, y: 50 })).toBeNull();
    expect(rimPoint(box, { x: 110, y: 55 })).toBeNull();
  });
});

describe("layoutAtlasNetwork", () => {
  it.each([2, 3] as const)("keeps every node apart in %iD, and gives the same layout each time", (dimensions) => {
    const nodes = layoutAtlasNetwork(network, dimensions);
    expect(layoutAtlasNetwork(network, dimensions)).toEqual(nodes);
    expect(nodes.some((n) => n.z !== 0)).toBe(dimensions === 3);
    for (const a of nodes) {
      for (const b of nodes) {
        if (a === b) continue;
        expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeGreaterThan(nodeRadius(a) + nodeRadius(b));
      }
    }
  });

  it("leaves nodes the learner placed where they are", () => {
    const nodes = layoutAtlasNetwork(network, 2, { spain: { x: 900, y: -40 } });
    expect(nodes.find((n) => n.id === "spain")).toMatchObject({ x: 900, y: -40, z: 0 });
  });
});

describe("camera", () => {
  const turned: Camera = { x: 10, y: -20, z: 30, yaw: 0.7, pitch: -0.4 };

  it("moves along the directions it is facing", () => {
    const offset = { x: 5, y: -6, z: 70 };
    const there = toCameraSpace(turned, moveCamera(turned, offset));
    expect(there.x).toBeCloseTo(offset.x);
    expect(there.y).toBeCloseTo(offset.y);
    expect(there.z).toBeCloseTo(offset.z);
  });

  it("hides points behind it and cuts lines that pass it", () => {
    expect(backOut({ x: 100, y: 0, z: 900 })).toBe(0); // straight ahead: no detour
    expect(backOut({ x: 900, y: 0, z: 100 })).toBe(400); // across the map, however far
    expect(project({ x: 0, y: 0, z: -5 })).toBeNull();
    expect(projectLine({ x: 0, y: 0, z: -5 }, { x: 0, y: 0, z: -9 })).toBeNull();
    const line = projectLine({ x: 0, y: 0, z: -100 }, { x: 60, y: 0, z: 600 })!;
    expect(line[0].scale).toBeGreaterThan(line[1].scale);
    expect(line[1]).toEqual({ x: 60, y: 0, scale: 1 });
  });

  it.each([2, 3] as const)("fits the whole %iD network in view", (dimensions) => {
    const nodes = layoutAtlasNetwork(network, dimensions);
    const camera = fitCamera(nodes, { w: 500, h: 300 });
    for (const node of nodes) {
      const at = project(toCameraSpace(camera, node))!;
      expect(Math.abs(at.x) + nodeRadius(node) * at.scale).toBeLessThanOrEqual(250);
      expect(Math.abs(at.y) + nodeRadius(node) * at.scale).toBeLessThanOrEqual(150);
    }
  });
});
