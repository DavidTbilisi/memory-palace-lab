import type { CanvasObject, MemoryNode, Palace } from "../entities/types";
import { composeAtlasPath, splitAtlasPath } from "./atlasHierarchy";
import { parseStore } from "./generatedStore";
import { pictureOf } from "./multipleChoice";
import { savedPictures } from "./picturePart";

export type Vec3 = { x: number; y: number; z: number };

export type AtlasNetworkNode = Vec3 & {
  id: string;
  label: string;
  /** A place is a level of the atlas path; it links the palaces and places inside it. */
  kind: "palace" | "store" | "place";
  atlasPath: string;
  /** Memory nodes in a palace, or palaces anywhere inside a place. */
  count: number;
  /** A palace's own, when one was picked. */
  emoji?: string | null;
};

export type AtlasNetworkEdge = { from: string; to: string; kind: "inside" | "portal" };

export type AtlasNetwork = { nodes: AtlasNetworkNode[]; edges: AtlasNetworkEdge[] };

export const nodeRadius = (node: Pick<AtlasNetworkNode, "kind">) => (node.kind === "place" ? 16 : 36);

const placeId = (path: string) => `place:${path}`;

/** Palaces, the places their atlas paths name, and the portals between them. Not yet laid out. */
export function buildAtlasNetwork(entries: { palace: Palace; nodes: MemoryNode[] }[]): AtlasNetwork {
  const palaceIds = new Set(entries.map(({ palace }) => palace.id));
  const places = new Map<string, AtlasNetworkNode>();
  const nodes: AtlasNetworkNode[] = [];
  const edges: AtlasNetworkEdge[] = [];
  const at = { x: 0, y: 0, z: 0 };

  for (const { palace, nodes: memoryNodes } of entries) {
    const segments = splitAtlasPath(palace.atlasPath);
    let parent: string | null = null;
    segments.forEach((label, i) => {
      const path = composeAtlasPath(segments.slice(0, i + 1));
      const id = placeId(path);
      const place = places.get(id);
      if (place) place.count += 1;
      else {
        places.set(id, { ...at, id, label, kind: "place", atlasPath: path, count: 1 });
        if (parent) edges.push({ from: parent, to: id, kind: "inside" });
      }
      parent = id;
    });
    if (parent) edges.push({ from: parent, to: palace.id, kind: "inside" });

    nodes.push({
      ...at,
      id: palace.id,
      label: palace.alias || palace.name,
      kind: parseStore(palace.storeJson) ? "store" : "palace",
      atlasPath: composeAtlasPath(segments),
      count: memoryNodes.length,
      emoji: palace.emoji,
    });
    const targets = new Set(
      memoryNodes.flatMap((n) => (n.kind === "portal" && n.portal?.targetPalaceId ? [n.portal.targetPalaceId] : [])),
    );
    for (const to of targets) {
      if (to !== palace.id && palaceIds.has(to)) edges.push({ from: palace.id, to, kind: "portal" });
    }
  }
  return { nodes: [...places.values(), ...nodes], edges };
}

/** A memory node as drawn inside its palace's circle: middle and size, measured from the palace's middle. */
export type AtlasCard = {
  id: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** The node's picture: the one it is, or the first in its note. */
  picture: string | null;
  glyph: string | null;
};

const INSIDE_RADIUS = 32;
const LARGEST_CARD_SCALE = 0.15; // so a palace with one node is not all node

/** The palace's own canvas in miniature, fitted inside its circle. */
export function atlasCards(nodes: MemoryNode[], canvasObjects: CanvasObject[], editorSnapshot?: string | null): AtlasCard[] {
  const objects = new Map(canvasObjects.map((object) => [object.id, object]));
  const placed = nodes.flatMap((node) => {
    const object = objects.get(node.objectId);
    return object ? [{ node, object }] : [];
  });
  if (placed.length === 0) return [];
  const left = Math.min(...placed.map(({ object }) => object.x));
  const top = Math.min(...placed.map(({ object }) => object.y));
  const width = Math.max(...placed.map(({ object }) => object.x + object.width)) - left;
  const height = Math.max(...placed.map(({ object }) => object.y + object.height)) - top;
  const scale = Math.min(LARGEST_CARD_SCALE, INSIDE_RADIUS / Math.max(1, Math.hypot(width, height) / 2));
  const pictures = savedPictures(editorSnapshot);
  return placed.map(({ node, object }) => ({
    id: node.id,
    title: node.title.trim() || "Untitled node",
    x: (object.x + object.width / 2 - left - width / 2) * scale,
    y: (object.y + object.height / 2 - top - height / 2) * scale,
    w: object.width * scale,
    h: object.height * scale,
    picture: pictures.get(node.id) ?? pictureOf(node),
    glyph: node.glyph ?? null,
  }));
}

/** Where a line from outside meets a box, so an arrowhead is not under it; null when it starts inside the box. */
export function rimPoint(
  box: { x: number; y: number; w: number; h: number },
  from: { x: number; y: number },
): { x: number; y: number } | null {
  const dx = from.x - box.x;
  const dy = from.y - box.y;
  const t = Math.min(box.w / 2 / Math.abs(dx), box.h / 2 / Math.abs(dy));
  return t < 1 ? { x: box.x + dx * t, y: box.y + dy * t } : null;
}

const REPULSION = 24_000;
const SPRING = 0.04;
const SPRING_LENGTH = 110;
const GRAVITY = 0.008;
const DAMPING = 0.82;
const ITERATIONS = 250;
const MAX_STEP = 40;

/**
 * Force-directed layout around the origin, the same every time for the same network.
 * Nodes in `pinned` stay where they are and the rest settle around them.
 * shortcut: every pair repels, so time grows with the square of the node count; use a Barnes-Hut tree past ~1000 nodes.
 */
export function layoutAtlasNetwork(
  { nodes, edges }: AtlasNetwork,
  dimensions: 2 | 3,
  pinned: Record<string, { x: number; y: number }> = {},
): AtlasNetworkNode[] {
  const spread = 60 * Math.cbrt(nodes.length) + 60;
  const bodies = nodes.map((node, i) => {
    const pin = pinned[node.id];
    if (pin) return { ...node, x: pin.x, y: pin.y, z: 0, vx: 0, vy: 0, vz: 0, fixed: true };
    // Golden-angle spiral, over a sphere in 3D and a disc in 2D, so no two nodes start together.
    const angle = i * Math.PI * (3 - Math.sqrt(5));
    const t = (i + 0.5) / nodes.length;
    const z = dimensions === 3 ? 1 - 2 * t : 0;
    const ring = dimensions === 3 ? Math.sqrt(1 - z * z) : Math.sqrt(t);
    return {
      ...node,
      x: spread * ring * Math.cos(angle),
      y: spread * ring * Math.sin(angle),
      z: spread * z,
      vx: 0,
      vy: 0,
      vz: 0,
      fixed: false,
    };
  });
  const byId = new Map(bodies.map((body) => [body.id, body]));
  // New nodes gather around the pinned ones, wherever those were dragged.
  const fixed = bodies.filter((body) => body.fixed);
  const cx = fixed.reduce((sum, body) => sum + body.x, 0) / (fixed.length || 1);
  const cy = fixed.reduce((sum, body) => sum + body.y, 0) / (fixed.length || 1);
  for (const body of bodies) {
    if (body.fixed) continue;
    body.x += cx;
    body.y += cy;
  }

  const push = (a: (typeof bodies)[number], b: (typeof bodies)[number], force: (distance: number) => number) => {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dz = a.z - b.z;
    // Not Math.hypot: it is many times slower, and this runs for every pair on every pass.
    const distance = Math.max(Math.sqrt(dx * dx + dy * dy + dz * dz), 1);
    const f = force(distance) / distance;
    a.vx += dx * f;
    a.vy += dy * f;
    a.vz += dz * f;
    b.vx -= dx * f;
    b.vy -= dy * f;
    b.vz -= dz * f;
  };

  if (fixed.length === bodies.length) return bodies.map(toNode);
  for (let iteration = 0; iteration < ITERATIONS; iteration++) {
    for (let a = 0; a < bodies.length; a++) {
      for (let b = a + 1; b < bodies.length; b++) push(bodies[a], bodies[b], (d) => REPULSION / (d * d));
    }
    for (const edge of edges) {
      const from = byId.get(edge.from);
      const to = byId.get(edge.to);
      if (from && to) push(from, to, (d) => (SPRING_LENGTH - d) * SPRING);
    }
    for (const body of bodies) {
      if (body.fixed) continue;
      body.vx += (cx - body.x) * GRAVITY;
      body.vy += (cy - body.y) * GRAVITY;
      body.vz -= body.z * GRAVITY;
      const speed = Math.hypot(body.vx, body.vy, body.vz);
      const step = speed > MAX_STEP ? MAX_STEP / speed : 1;
      body.x += body.vx * step;
      body.y += body.vy * step;
      body.z += body.vz * step;
      body.vx *= DAMPING * step;
      body.vy *= DAMPING * step;
      body.vz *= DAMPING * step;
    }
  }
  return bodies.map(toNode);
}

function toNode({ id, label, kind, atlasPath, count, emoji, x, y, z }: AtlasNetworkNode): AtlasNetworkNode {
  return { id, label, kind, atlasPath, count, emoji, x, y, z };
}

/**
 * A camera at a point, turned by yaw and pitch (radians); with both 0 it looks along +z.
 * The 2D map is the same camera facing a flat network, where moving it pans and zooms.
 */
export type Camera = Vec3 & { yaw: number; pitch: number };

/** Pixels per world unit at a depth of 1; a node this far away is drawn at its own size. */
export const FOCAL = 600;
const NEAR = 1;

/** World point → camera space: x right, y down, z forward. */
export function toCameraSpace(camera: Camera, p: Vec3): Vec3 {
  const dx = p.x - camera.x;
  const dy = p.y - camera.y;
  const dz = p.z - camera.z;
  const forward = Math.sin(camera.yaw) * dx + Math.cos(camera.yaw) * dz;
  return {
    x: Math.cos(camera.yaw) * dx - Math.sin(camera.yaw) * dz,
    y: Math.cos(camera.pitch) * dy - Math.sin(camera.pitch) * forward,
    z: Math.sin(camera.pitch) * dy + Math.cos(camera.pitch) * forward,
  };
}

/** Moves the camera by an offset given in its own right/down/forward directions. */
export function moveCamera(camera: Camera, { x, y, z }: Vec3): Camera {
  const forward = Math.cos(camera.pitch) * z - Math.sin(camera.pitch) * y;
  return {
    ...camera,
    x: camera.x + Math.cos(camera.yaw) * x + Math.sin(camera.yaw) * forward,
    y: camera.y + Math.cos(camera.pitch) * y + Math.sin(camera.pitch) * z,
    z: camera.z - Math.sin(camera.yaw) * x + Math.cos(camera.yaw) * forward,
  };
}

/** How far to back out halfway to a camera-space point, so a flight sideways shows what it crosses. */
export function backOut({ x, y, z }: Vec3): number {
  return Math.max(0, Math.hypot(x, y) - z) / 2;
}

export type ScreenPoint = { x: number; y: number; scale: number };

/** Where a camera-space point lands, measured from the middle of the view; null behind the camera. */
export function project(p: Vec3): ScreenPoint | null {
  if (p.z < NEAR) return null;
  const scale = FOCAL / p.z;
  return { x: p.x * scale, y: p.y * scale, scale };
}

/** Projects a line, cut where it passes behind the camera. */
export function projectLine(a: Vec3, b: Vec3): [ScreenPoint, ScreenPoint] | null {
  if (a.z < NEAR && b.z < NEAR) return null;
  const cut = (behind: Vec3, ahead: Vec3): Vec3 => {
    const t = (NEAR - behind.z) / (ahead.z - behind.z);
    return { x: behind.x + (ahead.x - behind.x) * t, y: behind.y + (ahead.y - behind.y) * t, z: NEAR };
  };
  const from = project(a.z < NEAR ? cut(a, b) : a);
  const to = project(b.z < NEAR ? cut(b, a) : b);
  return from && to ? [from, to] : null;
}

/** The closest head-on camera that has every node in a view of this size. */
export function fitCamera(nodes: AtlasNetworkNode[], view: { w: number; h: number }): Camera {
  const middle = (axis: "x" | "y") => {
    const values = nodes.map((node) => node[axis]);
    return values.length ? (Math.min(...values) + Math.max(...values)) / 2 : 0;
  };
  const x = middle("x");
  const y = middle("y");
  const z = nodes.reduce((nearest, node) => {
    const pad = nodeRadius(node) + 30;
    const back = Math.max((Math.abs(node.x - x) + pad) / (view.w / 2), (Math.abs(node.y - y) + pad) / (view.h / 2));
    return Math.min(nearest, node.z - back * FOCAL);
  }, -FOCAL);
  return { x, y, z, yaw: 0, pitch: 0 };
}
