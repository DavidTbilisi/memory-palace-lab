import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Maximize, Plane } from "lucide-react";
import { startReviewAt } from "../app/reviewNavigation";
import type { MemoryEdge, Palace } from "../domain/entities/types";
import { splitAtlasPath } from "../domain/services/atlasHierarchy";
import {
  FOCAL,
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
  type AtlasCard,
  type AtlasNetwork,
  type AtlasNetworkNode,
  type Camera,
  type ScreenPoint,
  type Vec3,
} from "../domain/services/atlasNetwork";
import { isConfusionEdge } from "../domain/services/confusion";
import { buildMemoryStrengthDashboard, formatDashboardUrgency, urgencyFromScore } from "../domain/services/memoryStrengthService";
import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";
import { usePalaceStore } from "../store/palaceStore";
import { openOnNode } from "../system/interventions";
import { ReviewFlightPanel, flightHiddenNodeIds, type ReviewFlight } from "./AtlasReviewFlight";
import { useDueQueue } from "./hooks/useDueQueue";
import { Button } from "./ui/button";

type Props = {
  /** 2 draws a flat map to pan and zoom; 3 a space to fly through. */
  dimensions: 2 | 3;
  palaces: Palace[];
  currentPalaceId: string | null;
  onOpenPalace: (palaceId: string) => void;
  flight: ReviewFlight;
};

const repo = getPalaceRepository();

const POSITIONS_KEY = "mp-atlas-graph-positions";

/** Where the learner dragged nodes on the 2D map. */
function loadSavedPositions(): Record<string, { x: number; y: number }> {
  try {
    const raw = window.localStorage.getItem(POSITIONS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, { x: number; y: number }>) : {};
  } catch {
    return {};
  }
}

function savePositions(nodes: AtlasNetworkNode[]) {
  const out: Record<string, { x: number; y: number }> = {};
  for (const n of nodes) out[n.id] = { x: n.x, y: n.y };
  window.localStorage.setItem(POSITIONS_KEY, JSON.stringify(out));
}

function nodeColor(atlasPath: string): string {
  const depth = splitAtlasPath(atlasPath).length;
  if (depth === 0) return "#a1a1aa"; // zinc-400
  if (depth === 1) return "#8b5cf6"; // violet-500
  if (depth === 2) return "#3b82f6"; // blue-500
  return "#0ea5e9"; // sky-500
}

const CONFUSION_COLOR = "#fb923c"; // orange-400, as confusion links are orange on the canvas
const CHOSEN_COLOR = "#f4f4f5";

const isWeak = (strength: number) => ["weak", "critical"].includes(urgencyFromScore(strength));

const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Right/down/forward per key, by position on the keyboard so every layout works. */
const FLY_KEYS: Record<string, Vec3> = {
  KeyW: { x: 0, y: 0, z: 1 },
  KeyS: { x: 0, y: 0, z: -1 },
  KeyA: { x: -1, y: 0, z: 0 },
  KeyD: { x: 1, y: 0, z: 0 },
  KeyQ: { x: 0, y: 1, z: 0 },
  KeyE: { x: 0, y: -1, z: 0 },
};
const PAN_KEYS: Record<string, Vec3> = {
  KeyW: { x: 0, y: -1, z: 0 },
  KeyS: { x: 0, y: 1, z: 0 },
  KeyA: { x: -1, y: 0, z: 0 },
  KeyD: { x: 1, y: 0, z: 0 },
  KeyQ: { x: 0, y: 0, z: -1 },
  KeyE: { x: 0, y: 0, z: 1 },
};
const ARROWS: Record<string, string> = { ArrowUp: "KeyW", ArrowDown: "KeyS", ArrowLeft: "KeyA", ArrowRight: "KeyD" };

const FLY_SPEED = 500; // world units a second; Shift triples it
const FLIGHT_MS = 700;
const ARRIVE_AT = 380; // how far in front of a chosen node the camera stops
const CLICK_SLOP = 4; // px a press may wander and still be a click
const MAP_NEAREST = 2;
const MAP_FARTHEST = 12_000;
const OPEN_SCALE = 2.5; // how large a palace must be drawn for its memory nodes to show
const READABLE_PX = 54; // narrower memory nodes show no name, and an arrowhead would fill the gap between them
const GLYPH_PX = 14; // the narrowest memory node whose concept glyph can be made out
const CARD_PX = 220; // how wide a chosen memory node is drawn

/** What is inside a palace: its memory nodes, and which of them are linked. */
type Inside = { cards: AtlasCard[]; links: Pick<MemoryEdge, "sourceNodeId" | "targetNodeId" | "kind">[] };

/** Flying slows down near a palace, or it would be crossed before its nodes could be seen. */
function pace(camera: Camera, nodes: AtlasNetworkNode[]): number {
  let nearest = Infinity;
  for (const { kind, x, y, z } of nodes) {
    if (kind !== "place") nearest = Math.min(nearest, Math.hypot(x - camera.x, y - camera.y, z - camera.z));
  }
  return Math.min(1, Math.max(0.02, nearest / 300));
}

/** Everything in view, clear of the controls along the top and the hint along the bottom. */
const showAll = (nodes: AtlasNetworkNode[], view: { w: number; h: number }) =>
  fitCamera(nodes, { w: view.w, h: Math.max(100, view.h - 100) });

export function AtlasGraphView({ dimensions, palaces, currentPalaceId, onOpenPalace, flight }: Props) {
  const flat = dimensions === 2;
  const currentNodes = usePalaceStore((s) => s.nodes);
  const analyticsEvents = usePalaceStore((s) => s.analyticsEvents);
  const { queue, snapshots } = useDueQueue();
  /** Recall strength per palace, 0 to 100. A palace with no rating yet has none: it is unknown, not weak. */
  const strengths = useMemo(() => {
    const { palaceHealth } = buildMemoryStrengthDashboard({ snapshots, analyticsEvents });
    return new Map(
      palaceHealth.flatMap((p) => (p.healthScore !== null && p.reviewCount > 0 ? [[p.palaceId, p.healthScore]] : [])),
    );
  }, [snapshots, analyticsEvents]);
  const [network, setNetwork] = useState<AtlasNetwork | null>(null);
  const [insides, setInsides] = useState(new Map<string, Inside>());
  const [selectedId, setSelectedId] = useState("");
  const [selectedCardId, setSelectedCardId] = useState("");
  const [camera, setCameraState] = useState<Camera>({ x: 0, y: 0, z: -FOCAL, yaw: 0, pitch: 0 });
  const [view, setView] = useState({ w: 800, h: 600 });
  const [dragging, setDragging] = useState(false);

  const viewportRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef(camera);
  const nodesRef = useRef<AtlasNetworkNode[]>([]);
  const fittedRef = useRef(false);
  const keysRef = useRef(new Set<string>());
  const flightRef = useRef<{ from: Camera; to: Camera; start: number; lift: number } | null>(null);
  const frameRef = useRef(0);
  const pressRef = useRef<{ x: number; y: number; nodeId: string | null; moved: boolean } | null>(null);

  const setCamera = useCallback(
    (next: Camera) => {
      const z = flat ? Math.min(-MAP_NEAREST, Math.max(-MAP_FARTHEST, next.z)) : next.z;
      cameraRef.current = { ...next, z };
      setCameraState(cameraRef.current);
    },
    [flat],
  );

  /** Runs frames while keys are held or a flight is under way, then stops. */
  const animate = useCallback(() => {
    if (frameRef.current) return;
    let last = performance.now();
    const frame = (now: number) => {
      const seconds = Math.min(0.1, Math.max(0, now - last) / 1000);
      last = now;
      const flight = flightRef.current;
      const keys = keysRef.current;
      if (flight) {
        const t = Math.min(1, Math.max(0, now - flight.start) / (flight.lift ? 2 * FLIGHT_MS : FLIGHT_MS));
        const ease = t * t * (3 - 2 * t);
        const mix = (key: keyof Camera) => flight.from[key] + (flight.to[key] - flight.from[key]) * ease;
        const on = { x: mix("x"), y: mix("y"), z: mix("z"), yaw: mix("yaw"), pitch: mix("pitch") };
        setCamera(moveCamera(on, { x: 0, y: 0, z: -flight.lift * Math.sin(Math.PI * ease) }));
        if (t === 1) flightRef.current = null;
      } else if (keys.size > 0) {
        // The farther out the map is zoomed, the faster it pans, so it moves evenly on screen.
        const speed =
          FLY_SPEED *
          seconds *
          (keys.has("Shift") ? 3 : 1) *
          (flat ? -cameraRef.current.z / FOCAL : pace(cameraRef.current, nodesRef.current));
        const offset = { x: 0, y: 0, z: 0 };
        for (const key of keys) {
          const move = (flat ? PAN_KEYS : FLY_KEYS)[key];
          if (!move) continue;
          offset.x += move.x * speed;
          offset.y += move.y * speed;
          offset.z += move.z * speed;
        }
        setCamera(moveCamera(cameraRef.current, offset));
      } else {
        frameRef.current = 0;
        return;
      }
      frameRef.current = requestAnimationFrame(frame);
    };
    frameRef.current = requestAnimationFrame(frame);
  }, [flat, setCamera]);

  useEffect(
    () => () => {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    },
    [],
  );

  /** `lift` is how far to back out halfway, so a flight between palaces shows the map it crosses. */
  const flyTo = useCallback(
    (to: Camera, lift = 0) => {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        flightRef.current = null;
        setCamera(to);
        return;
      }
      flightRef.current = { from: cameraRef.current, to, start: performance.now(), lift };
      animate();
    },
    [animate, setCamera],
  );

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const observer = new ResizeObserver(() => {
      const { width, height } = viewport.getBoundingClientRect();
      if (width > 0 && height > 0) setView({ w: width, h: height });
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  // Portals live in the palaces' own nodes, so every palace is read.
  useEffect(() => {
    let stale = false;
    void Promise.all(
      palaces.map(async (palace) => {
        // A palace that cannot be read still belongs on the map, without its portals.
        const snapshot = await repo.loadPalace(palace.id).catch(() => null);
        return {
          palace,
          nodes: snapshot?.nodes ?? [],
          canvasObjects: snapshot?.canvasObjects ?? [],
          links: snapshot?.edges ?? [],
          editorSnapshot: snapshot?.palace?.editorSnapshot,
        };
      }),
    ).then((entries) => {
      if (stale) return;
      const built = buildAtlasNetwork(entries);
      const nodes = layoutAtlasNetwork(built, dimensions, flat ? loadSavedPositions() : {});
      setNetwork({ nodes, edges: built.edges });
      setInsides(
        new Map(
          entries.map(({ palace, nodes: inside, canvasObjects, links, editorSnapshot }) => [
            palace.id,
            { cards: atlasCards(inside, canvasObjects, editorSnapshot), links },
          ]),
        ),
      );
      if (fittedRef.current || nodes.length === 0) return;
      fittedRef.current = true;
      const box = viewportRef.current?.getBoundingClientRect();
      setCamera(showAll(nodes, box?.width && box.height ? { w: box.width, h: box.height } : { w: 800, h: 600 }));
    });
    return () => {
      stale = true;
    };
  }, [palaces, currentNodes, dimensions, flat, setCamera]);

  useEffect(() => {
    nodesRef.current = network?.nodes ?? [];
  }, [network]);

  /** Flies to a spot on a node, measured from its middle, and stops `distance` in front of it. */
  const flyInFrontOf = (node: AtlasNetworkNode, distance: number, spot = { x: 0, y: 0 }, lift = 0) => {
    const { yaw, pitch } = cameraRef.current;
    flyTo(moveCamera({ x: node.x, y: node.y, z: node.z, yaw, pitch }, { ...spot, z: -distance }), lift);
  };

  const choose = (id: string) => {
    setSelectedId(id);
    setSelectedCardId("");
    const node = network?.nodes.find((n) => n.id === id);
    if (node) flyInFrontOf(node, ARRIVE_AT);
  };

  /** Close enough for the palace to fill the view. */
  const goInside = (node: AtlasNetworkNode) => {
    const room = Math.max(100, Math.min(view.w, view.h - 100)) / 2;
    flyInFrontOf(node, FOCAL / Math.max(OPEN_SCALE * 1.2, room / nodeRadius(node)));
  };

  const chooseCard = (node: AtlasNetworkNode, card: AtlasCard) => {
    setSelectedId(node.id);
    setSelectedCardId(card.id);
    flyInFrontOf(node, Math.max(MAP_NEAREST, (FOCAL * card.w) / CARD_PX), card);
  };

  const { stop, revealed, finished } = flight;
  const hidden = useMemo(() => flightHiddenNodeIds(flight, snapshots), [flight, snapshots]);
  // Each stop is flown to once, and again on Reveal, in case the learner looked around meanwhile.
  const flownRef = useRef("");
  useEffect(() => {
    const leg = finished ? "finished" : stop ? `${flight.step}:${revealed}` : "";
    if (!network || leg === flownRef.current) return;
    flownRef.current = leg;
    if (finished) flyTo(showAll(network.nodes, view));
    const node = stop && network.nodes.find((n) => n.id === stop.palaceId);
    if (!node) return;
    const ahead = toCameraSpace(cameraRef.current, node);
    // Between two cards of one palace the camera stays inside it.
    const lift = Math.hypot(ahead.x, ahead.y, ahead.z) < nodeRadius(node) * 3 ? 0 : backOut(ahead);
    const card = insides.get(node.id)?.cards.find(({ id }) => id === stop.nodeId);
    if (card) flyInFrontOf(node, Math.max(MAP_NEAREST, (FOCAL * card.w) / CARD_PX), card, lift);
    else goInside(node);
  });

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = (e.target as Element).closest("[data-atlas-node]");
    pressRef.current = {
      x: e.clientX,
      y: e.clientY,
      // Inside a palace a drag moves the view, not the palace.
      nodeId: -cameraRef.current.z * OPEN_SCALE > FOCAL ? (target?.getAttribute("data-atlas-node") ?? null) : null,
      moved: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const press = pressRef.current;
    if (!press) return;
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    if (!press.moved) {
      if (Math.hypot(dx, dy) < CLICK_SLOP) return;
      press.moved = true;
      flightRef.current = null;
      setDragging(true);
      // Only once it is a drag: capturing sooner would send a plain click to the viewport, not the node.
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    press.x = e.clientX;
    press.y = e.clientY;
    const now = cameraRef.current;
    if (!flat) {
      const pitch = Math.min(1.5, Math.max(-1.5, now.pitch - dy / FOCAL));
      setCamera({ ...now, yaw: now.yaw - dx / FOCAL, pitch });
      return;
    }
    const perPixel = -now.z / FOCAL;
    const { nodeId } = press;
    if (nodeId) {
      setNetwork(
        (prev) =>
          prev && {
            ...prev,
            nodes: prev.nodes.map((n) =>
              n.id === nodeId ? { ...n, x: n.x + dx * perPixel, y: n.y + dy * perPixel } : n,
            ),
          },
      );
    } else setCamera(moveCamera(now, { x: -dx * perPixel, y: -dy * perPixel, z: 0 }));
  };

  const onPointerEnd = () => {
    const press = pressRef.current;
    pressRef.current = null;
    setDragging(false);
    if (flat && press?.moved && press.nodeId && network) savePositions(network.nodes);
  };

  const onWheel = (e: React.WheelEvent) => {
    flightRef.current = null;
    const box = e.currentTarget.getBoundingClientRect();
    const delta = -e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    const now = cameraRef.current;
    // Towards the pointer, so what is under it stays there.
    const ray = {
      x: (e.clientX - box.left - box.width / 2) / FOCAL,
      y: (e.clientY - box.top - box.height / 2) / FOCAL,
      z: 1,
    };
    let distance = delta * pace(now, nodesRef.current);
    if (flat) {
      const z = Math.min(-MAP_NEAREST, Math.max(-MAP_FARTHEST, now.z * Math.exp(-delta / 600)));
      distance = z - now.z;
    }
    setCamera(moveCamera(now, { x: ray.x * distance, y: ray.y * distance, z: distance }));
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Shift") {
      keysRef.current.add("Shift");
      return;
    }
    const key = ARROWS[e.code] ?? e.code;
    if (!FLY_KEYS[key]) return;
    e.preventDefault();
    flightRef.current = null;
    keysRef.current.add(key);
    animate();
  };

  const onKeyUp = (e: React.KeyboardEvent) => {
    keysRef.current.delete(e.key === "Shift" ? "Shift" : (ARROWS[e.code] ?? e.code));
  };

  /** Nodes and lines on screen. */
  const scene = useMemo(() => {
    const placed = new Map(
      (network?.nodes ?? []).map((node) => [node.id, { node, at: toCameraSpace(camera, node) }]),
    );
    const lines = (network?.edges ?? []).flatMap((edge) => {
      const from = placed.get(edge.from);
      const to = placed.get(edge.to);
      const line = from && to && projectLine(from.at, to.at);
      if (!line) return [];
      const [a, b] = line;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      // Stop at the rim of the target, so an arrowhead is not under it.
      const rim = to.at.z > 0 ? (nodeRadius(to.node) + 3) * b.scale : 0;
      if (length <= rim) return [];
      const keep = 1 - rim / length;
      const x2 = a.x + (b.x - a.x) * keep;
      const y2 = a.y + (b.y - a.y) * keep;
      return [{ edge, x1: a.x, y1: a.y, x2, y2 }];
    });
    const shapes = [...placed.values()]
      .flatMap(({ node, at }) => {
        const spot = project(at);
        const reach = spot && nodeRadius(node) * spot.scale + 60;
        if (!spot || !reach || Math.abs(spot.x) > view.w / 2 + reach || Math.abs(spot.y) > view.h / 2 + reach) {
          return [];
        }
        return [{ node, spot }];
      })
      .sort((a, b) => a.spot.scale - b.spot.scale);
    return { lines, shapes };
  }, [network, camera, view]);

  const selected = network?.nodes.find((n) => n.id === selectedId);
  const selectedInside = insides.get(selectedId);
  const selectedCard = selectedInside?.cards.find((card) => card.id === selectedCardId);
  const selectedOpen = scene.shapes.some(({ node, spot }) => node.id === selectedId && spot.scale >= OPEN_SCALE);
  const selectedStrength = strengths.get(selectedId);
  // The queue runs most overdue first.
  const nextDue = queue.items.find((item) => item.palaceId === selectedId);
  const legend = [
    queue.items.length > 0 && "Glowing: reviews due",
    [...strengths.values()].some(isWeak) && "Faded: weak recall",
    selectedOpen && selectedInside?.links.some(isConfusionEdge) && "Orange dashes: nodes you mix up",
  ].filter(Boolean);
  const options = useMemo(
    () => [...(network?.nodes ?? [])].sort((a, b) => a.label.localeCompare(b.label)),
    [network],
  );
  const empty = !network ? "Loading atlas…" : network.nodes.length === 0 ? "No palaces yet. Create one to build your atlas." : null;
  const hint = flight.active
    ? "Space reveals · 1 2 3 4 rate · U takes a rating back · Esc ends the flight"
    : flat
    ? "Drag to move · scroll to zoom · drag a node to place it · zoom into a palace to see inside"
    : "Drag to look around · scroll or W A S D to fly · Q E down and up · fly up to a palace to see inside";

  return (
    <div className="relative min-h-0 min-w-0 flex-1">
      <div
        ref={viewportRef}
        role="group"
        aria-label={flat ? "Atlas network, 2D map" : "Atlas network, 3D space"}
        aria-describedby="atlas-network-hint"
        tabIndex={0}
        className={`absolute inset-0 touch-none overflow-hidden rounded-md outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-500/60 ${
          dragging ? "cursor-grabbing" : "cursor-grab"
        }`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={() => keysRef.current.clear()}
      >
        <svg className="h-full w-full" viewBox={`${-view.w / 2} ${-view.h / 2} ${view.w} ${view.h}`}>
          <defs>
            <marker id="atlas-arrow" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
              <polygon points="0 0, 8 3, 0 6" fill="#a1a1aa" />
            </marker>
            <marker id="atlas-arrow-chosen" markerWidth="8" markerHeight="6" refX="8" refY="3" orient="auto">
              <polygon points="0 0, 8 3, 0 6" fill={CHOSEN_COLOR} />
            </marker>
            <radialGradient id="atlas-due">
              <stop offset="45%" stopColor="#fbbf24" stopOpacity={0.6} />
              <stop offset="100%" stopColor="#fbbf24" stopOpacity={0} />
            </radialGradient>
          </defs>
          {scene.lines.map(({ edge, ...line }) => (
            <line
              key={`${edge.kind}:${edge.from}:${edge.to}`}
              {...line}
              stroke={edge.kind === "portal" ? "#a1a1aa" : "#3f3f46"}
              strokeWidth={1.5}
              strokeDasharray={edge.kind === "portal" ? "5 4" : undefined}
              markerEnd={edge.kind === "portal" ? "url(#atlas-arrow)" : undefined}
            />
          ))}
          {scene.shapes.map(({ node, spot }) => {
            const inside = insides.get(node.id);
            const open = spot.scale >= OPEN_SCALE && !!inside?.cards.length;
            return (
              <Fragment key={node.id}>
                <NetworkNode
                  node={node}
                  open={open}
                  scale={spot.scale}
                  transform={`translate(${spot.x},${spot.y}) scale(${spot.scale})`}
                  // Distance fades nodes in 3D, down to a level where they can still be seen; less when reviews wait there.
                  opacity={flat ? 1 : Math.min(1, Math.max(queue.countByPalace.has(node.id) ? 0.75 : 0.35, spot.scale * 1.6))}
                  due={queue.countByPalace.get(node.id) ?? 0}
                  weak={isWeak(strengths.get(node.id) ?? 100)}
                  labelScale={Math.max(1, 0.85 / spot.scale)}
                  legible={spot.scale > 0.25}
                  current={node.id === currentPalaceId}
                  selected={node.id === selectedId}
                  onChoose={() => {
                    if (flight.active) return; // the flight decides where to go next
                    if (!open) return choose(node.id);
                    // Already inside: flying to the palace would throw the learner back out.
                    setSelectedId(node.id);
                    setSelectedCardId("");
                  }}
                />
                {open && (
                  <PalaceInside
                    inside={inside}
                    spot={spot}
                    view={view}
                    selectedId={flight.active ? (stop?.palaceId === node.id ? stop.nodeId : "") : selectedCardId}
                    hidden={hidden}
                    onChoose={(card) => !flight.active && chooseCard(node, card)}
                  />
                )}
              </Fragment>
            );
          })}
        </svg>
      </div>

      {empty ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-zinc-500">
          {empty}
        </div>
      ) : (
        <>
          <div className={`absolute left-3 top-3 flex flex-wrap items-center gap-2 ${flight.active ? "hidden" : ""}`}>
            <select
              aria-label="Fly to"
              value={selectedId}
              onChange={(e) => choose(e.target.value)}
              className="h-8 w-48 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-200"
            >
              <option value="">Fly to…</option>
              {options.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.kind === "place" ? `${node.label} (place)` : node.label}
                </option>
              ))}
            </select>
            <Button size="sm" variant="secondary" onClick={() => flyTo(showAll(network!.nodes, view))}>
              <Maximize className="mr-1 h-3.5 w-3.5" />
              Show all
            </Button>
            {queue.items.length > 0 && (
              <Button size="sm" onClick={() => flight.start(queue.items)}>
                <Plane className="mr-1 h-3.5 w-3.5" />
                Fly my reviews ({queue.items.length})
              </Button>
            )}
          </div>
          <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-col items-start gap-2">
            {flight.active && <ReviewFlightPanel flight={flight} snapshots={snapshots} />}
            {selected && !flight.active && (
              <div
                role="status"
                className="pointer-events-auto flex max-w-full flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-zinc-700 bg-zinc-900/95 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-zinc-100">{selectedCard?.title ?? selected.label}</p>
                  <p className="truncate text-xs text-zinc-400">
                    {selectedCard && `${selected.label} · `}
                    {selected.atlasPath && `${selected.atlasPath} · `}
                    {selected.count} {selected.kind === "place" ? "palace" : "node"}
                    {selected.count === 1 ? "" : "s"}
                    {nextDue && ` · ${queue.countByPalace.get(selectedId)} due`}
                    {selectedStrength !== undefined &&
                      ` · strength ${selectedStrength} (${formatDashboardUrgency(urgencyFromScore(selectedStrength)).toLowerCase()})`}
                  </p>
                </div>
                {selectedOpen && !!selectedInside?.cards.length && (
                  <select
                    aria-label={`Node in ${selected.label}`}
                    value={selectedCard?.id ?? ""}
                    onChange={(e) => {
                      const card = selectedInside.cards.find(({ id }) => id === e.target.value);
                      if (card) chooseCard(selected, card);
                    }}
                    className="h-8 w-40 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-200"
                  >
                    <option value="">Choose a node…</option>
                    {[...selectedInside.cards]
                      .sort((a, b) => a.title.localeCompare(b.title))
                      .map((card) => (
                        <option key={card.id} value={card.id}>
                          {card.title}
                        </option>
                      ))}
                  </select>
                )}
                {selectedCard && (
                  <Button size="sm" onClick={() => void openOnNode(selected.id, selectedCard.id)}>
                    Open node
                  </Button>
                )}
                {!selectedOpen && !!selectedInside?.cards.length && (
                  <Button size="sm" variant="secondary" onClick={() => goInside(selected)}>
                    Go inside
                  </Button>
                )}
                {nextDue && !selectedCard && (
                  <Button size="sm" onClick={() => void startReviewAt(nextDue)}>
                    Review now
                  </Button>
                )}
                {selected.kind !== "place" && !selectedCard && (
                  <Button size="sm" variant={nextDue ? "secondary" : "default"} onClick={() => onOpenPalace(selected.id)}>
                    {selected.kind === "store" ? "Open store" : "Open palace"}
                  </Button>
                )}
              </div>
            )}
            <div className="w-fit rounded bg-zinc-950/80 px-1.5 py-0.5 text-xs text-zinc-400">
              {legend.length > 0 && <p>{legend.join(" · ")}</p>}
              <p id="atlas-network-hint">{hint}</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

type PalaceInsideProps = {
  inside: Inside;
  spot: ScreenPoint;
  view: { w: number; h: number };
  selectedId: string;
  /** Memory nodes a review has yet to reveal: drawn as covers that name nothing. */
  hidden: ReadonlySet<string>;
  onChoose: (card: AtlasCard) => void;
};

/** A palace's memory nodes and links, laid out as on its own canvas. Drawn in pixels, so text stays sharp. */
function PalaceInside({ inside, spot, view, selectedId, hidden, onChoose }: PalaceInsideProps) {
  const boxes = new Map(
    inside.cards.map((card) => [
      card.id,
      { card, x: spot.x + card.x * spot.scale, y: spot.y + card.y * spot.scale, w: card.w * spot.scale, h: card.h * spot.scale },
    ]),
  );
  const visible = [...boxes.values()]
    .filter(({ x, y, w, h }) => Math.abs(x) < (view.w + w) / 2 && Math.abs(y) < (view.h + h) / 2)
    // Small over large, so the boxes that lie on a picture are not under it.
    .sort((a, b) => b.w * b.h - a.w * a.h);
  // A picture would show what is under a covered box that lies on it.
  const showsHidden = (on: { x: number; y: number; w: number; h: number }) =>
    visible.some(({ card, x, y }) => hidden.has(card.id) && Math.abs(x - on.x) <= on.w / 2 && Math.abs(y - on.y) <= on.h / 2);
  // A link would name a hidden node through its neighbour.
  const links = inside.links.filter((link) => !hidden.has(link.sourceNodeId) && !hidden.has(link.targetNodeId));
  const lines = links
    .flatMap((link) => {
      const from = boxes.get(link.sourceNodeId);
      const to = boxes.get(link.targetNodeId);
      const end = from && to && rimPoint(to, from);
      if (
        !end ||
        Math.min(from.x, end.x) > view.w / 2 ||
        Math.max(from.x, end.x) < -view.w / 2 ||
        Math.min(from.y, end.y) > view.h / 2 ||
        Math.max(from.y, end.y) < -view.h / 2
      ) {
        return [];
      }
      const chosen = from.card.id === selectedId || to.card.id === selectedId;
      return [{ x1: from.x, y1: from.y, x2: end.x, y2: end.y, chosen, confusion: isConfusionEdge(link), arrow: to.w >= READABLE_PX }];
    })
    // Drawn last is drawn on top: mix-ups over ordinary links, the chosen node's links over the rest.
    .sort((a, b) => Number(a.chosen) - Number(b.chosen) || Number(a.confusion) - Number(b.confusion));
  /** How the chosen node's neighbours are linked to it. */
  const neighbours = new Map<string, "linked" | "mixed up">();
  for (const link of links) {
    if (link.sourceNodeId !== selectedId && link.targetNodeId !== selectedId) continue;
    const other = link.sourceNodeId === selectedId ? link.targetNodeId : link.sourceNodeId;
    if (isConfusionEdge(link)) neighbours.set(other, "mixed up");
    else if (!neighbours.has(other)) neighbours.set(other, "linked");
  }
  const dimRest = boxes.has(selectedId);
  return (
    <g data-testid="atlas-inside" className="select-none">
      {lines.map(({ chosen, confusion, arrow, ...line }, i) => (
        <line
          key={i}
          {...line}
          data-atlas-link={confusion ? "confusion" : "cast"}
          data-chosen={chosen || undefined}
          stroke={confusion ? CONFUSION_COLOR : chosen ? CHOSEN_COLOR : "#71717a"}
          strokeWidth={chosen ? 2 : 1}
          strokeDasharray={confusion ? "6 4" : undefined}
          opacity={dimRest && !chosen ? 0.35 : 1}
          // Mixing two nodes up has no direction.
          markerEnd={confusion || !arrow ? undefined : `url(#${chosen ? "atlas-arrow-chosen" : "atlas-arrow"})`}
        />
      ))}
      {visible.map(({ card, x, y, w, h }) => {
        const font = Math.min(15, w / 9);
        const neighbour = card.id === selectedId ? undefined : neighbours.get(card.id);
        if (hidden.has(card.id)) {
          const asked = card.id === selectedId;
          return (
            <g key={card.id} data-testid="atlas-cover" data-asked={asked || undefined}>
              <rect
                x={x - w / 2}
                y={y - h / 2}
                width={w}
                height={h}
                rx={Math.min(8, h / 6)}
                fill="#18181b"
                stroke={asked ? "#8b5cf6" : "#3f3f46"}
                strokeWidth={asked ? 2 : 1}
              />
              {w >= READABLE_PX && (
                <text x={x} y={y} fontSize={font} fill={asked ? "#c4b5fd" : "#52525b"} textAnchor="middle" dominantBaseline="middle">
                  {asked ? "Recall?" : "?"}
                </text>
              )}
            </g>
          );
        }
        const picture = w >= READABLE_PX && card.picture && !showsHidden({ x, y, w, h }) ? card.picture : null;
        // The picture or glyph takes the top of the box and the name the rest; too small for a name, a glyph stands alone.
        const named = w >= READABLE_PX;
        const raised = named && (picture !== null || card.glyph !== null);
        return (
          <g
            key={card.id}
            role="button"
            aria-label={`Choose node ${card.title}${neighbour ? `, ${neighbour}` : ""}`}
            className="cursor-pointer"
            onClick={() => onChoose(card)}
          >
            <title>{card.title}</title>
            <rect
              x={x - w / 2}
              y={y - h / 2}
              width={w}
              height={h}
              rx={Math.min(8, h / 6)}
              fill="#27272a"
              stroke={neighbour === "mixed up" ? CONFUSION_COLOR : neighbour || card.id === selectedId ? CHOSEN_COLOR : "#71717a"}
              strokeWidth={card.id === selectedId ? 2 : 1}
            />
            {picture ? (
              <image
                href={picture}
                x={x - w * 0.46}
                y={y - h * 0.46}
                width={w * 0.92}
                height={h * 0.68}
                preserveAspectRatio="xMidYMid meet"
                pointerEvents="none"
              />
            ) : card.glyph && w >= GLYPH_PX ? (
              <text
                x={x}
                y={raised ? y - h * 0.12 : y}
                fontSize={Math.min(w, h) * (raised ? 0.45 : 0.7)}
                fill="#e4e4e7"
                textAnchor="middle"
                dominantBaseline="central"
                pointerEvents="none"
              >
                {card.glyph}
              </text>
            ) : null}
            {named && (
              <text x={x} y={raised ? y + h * 0.36 : y} fontSize={raised ? Math.min(font, h * 0.2) : font} fill="#e4e4e7" textAnchor="middle" dominantBaseline="middle" pointerEvents="none">
                {shorten(card.title, Math.floor((w * 0.92) / (font * 0.58)))}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

type NetworkNodeProps = {
  node: AtlasNetworkNode;
  /** Near enough that its memory nodes are drawn in place of its name. */
  open: boolean;
  /** Pixels per world unit where it is drawn. */
  scale: number;
  transform: string;
  opacity: number;
  labelScale: number;
  /** Whether a palace's name is big enough on screen to read. */
  legible: boolean;
  /** Stops waiting for review. */
  due: number;
  weak: boolean;
  current: boolean;
  selected: boolean;
  onChoose: () => void;
};

function NetworkNode({
  node,
  open,
  scale,
  transform,
  opacity,
  labelScale,
  legible,
  due,
  weak,
  current,
  selected,
  onChoose,
}: NetworkNodeProps) {
  const r = nodeRadius(node);
  const color = nodeColor(node.atlasPath);
  const square = node.kind === "store";
  const ring = selected ? "#f4f4f5" : current ? "#8b5cf6" : null;
  const nameScale = Math.min(1.6, labelScale); // any larger and a name outgrows its palace
  // Up close, outlines and the due badge keep their size instead of growing with the palace.
  const steady = open ? ({ vectorEffect: "non-scaling-stroke" } as const) : {};
  const text = { textAnchor: "middle", dominantBaseline: "middle", pointerEvents: "none" } as const;
  const emoji = node.emoji && !open ? node.emoji : null;
  return (
    <g
      data-atlas-node={node.id}
      transform={transform}
      opacity={opacity}
      role="button"
      aria-label={`Choose ${node.kind} ${node.label}${due ? `, ${due} due` : ""}${weak ? ", weak recall" : ""}`}
      className="cursor-pointer select-none"
      onClick={onChoose}
    >
      <title>{node.atlasPath && node.kind !== "place" ? `${node.label} (${node.atlasPath})` : node.label}</title>
      {due > 0 && <circle data-testid="atlas-due" r={r * 2} fill="url(#atlas-due)" pointerEvents="none" />}
      {/* An opaque base, so lines and nodes behind do not show through. */}
      {square ? (
        <>
          <rect x={-r} y={-r} width={r * 2} height={r * 2} rx={6} fill="#0f0f12" />
          {ring && <rect x={-r - 5} y={-r - 5} width={(r + 5) * 2} height={(r + 5) * 2} rx={8} fill="none" stroke={ring} strokeWidth={2} {...steady} />}
          <rect data-testid="atlas-store" x={-r} y={-r} width={r * 2} height={r * 2} rx={6} fill={color} fillOpacity={weak ? 0.04 : 0.18} stroke={color} strokeOpacity={weak ? 0.35 : 1} strokeWidth={1.5} strokeDasharray="4 2" {...steady} />
        </>
      ) : (
        <>
          <circle r={r} fill="#0f0f12" />
          {ring && <circle r={r + 5} fill="none" stroke={ring} strokeWidth={2} {...steady} />}
          <circle r={r} fill={color} fillOpacity={node.kind === "place" ? 0.75 : weak ? 0.04 : 0.18} stroke={color} strokeOpacity={weak ? 0.35 : 1} strokeWidth={1.5} {...steady} />
        </>
      )}
      {emoji && (
        <text {...text} dominantBaseline="central" y={legible ? -14 : 0} fontSize={legible ? 22 : 36}>
          {emoji}
        </text>
      )}
      {node.kind === "place" ? (
        // Places are the landmarks, so their names stay readable from far away.
        <text {...text} y={r + 12 * labelScale} fontSize={15 * labelScale} fontWeight={600} fill="#d4d4d8">
          {shorten(node.label, 22)}
        </text>
      ) : legible && (
        <>
          <text
            {...text}
            y={open ? -r - 14 / scale : emoji ? 8 : 0}
            fontSize={open ? 16 / scale : 11 * nameScale}
            fill={weak ? "#a1a1aa" : "#e4e4e7"} fontWeight={current ? 700 : 400}
          >
            {open && node.emoji ? `${node.emoji} ` : ""}
            {shorten(node.label, 12)}
          </text>
          {node.count > 0 && !open && (
            <text {...text} y={(emoji ? 8 : 0) + 14 * nameScale} fontSize={8 * nameScale} fill={color}>
              {node.count}
            </text>
          )}
          {due > 0 && (
            <g transform={`translate(${r * 0.75},${-r * 0.75}) scale(${open ? OPEN_SCALE / scale : nameScale})`} pointerEvents="none">
              <circle r={9} fill="#fbbf24" />
              <text {...text} fontSize={9} fontWeight={700} fill="#18181b">
                {due > 99 ? "99+" : due}
              </text>
            </g>
          )}
        </>
      )}
    </g>
  );
}
