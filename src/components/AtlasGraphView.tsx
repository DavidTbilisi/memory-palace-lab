import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Maximize } from "lucide-react";
import { startReviewAt } from "../app/reviewNavigation";
import type { Palace } from "../domain/entities/types";
import { splitAtlasPath } from "../domain/services/atlasHierarchy";
import {
  FOCAL,
  buildAtlasNetwork,
  fitCamera,
  layoutAtlasNetwork,
  moveCamera,
  nodeRadius,
  project,
  projectLine,
  toCameraSpace,
  type AtlasNetwork,
  type AtlasNetworkNode,
  type Camera,
  type Vec3,
} from "../domain/services/atlasNetwork";
import { buildMemoryStrengthDashboard, formatDashboardUrgency, urgencyFromScore } from "../domain/services/memoryStrengthService";
import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";
import { usePalaceStore } from "../store/palaceStore";
import { useDueQueue } from "./hooks/useDueQueue";
import { Button } from "./ui/button";

type Props = {
  /** 2 draws a flat map to pan and zoom; 3 a space to fly through. */
  dimensions: 2 | 3;
  palaces: Palace[];
  currentPalaceId: string | null;
  onOpenPalace: (palaceId: string) => void;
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
const MAP_NEAREST = 150;
const MAP_FARTHEST = 12_000;

/** Everything in view, clear of the controls along the top and the hint along the bottom. */
const showAll = (nodes: AtlasNetworkNode[], view: { w: number; h: number }) =>
  fitCamera(nodes, { w: view.w, h: Math.max(100, view.h - 100) });

export function AtlasGraphView({ dimensions, palaces, currentPalaceId, onOpenPalace }: Props) {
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
  const [selectedId, setSelectedId] = useState("");
  const [camera, setCameraState] = useState<Camera>({ x: 0, y: 0, z: -FOCAL, yaw: 0, pitch: 0 });
  const [view, setView] = useState({ w: 800, h: 600 });
  const [dragging, setDragging] = useState(false);

  const viewportRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef(camera);
  const fittedRef = useRef(false);
  const keysRef = useRef(new Set<string>());
  const flightRef = useRef<{ from: Camera; to: Camera; start: number } | null>(null);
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
        const t = Math.min(1, Math.max(0, now - flight.start) / FLIGHT_MS);
        const ease = t * t * (3 - 2 * t);
        const mix = (key: keyof Camera) => flight.from[key] + (flight.to[key] - flight.from[key]) * ease;
        setCamera({ x: mix("x"), y: mix("y"), z: mix("z"), yaw: mix("yaw"), pitch: mix("pitch") });
        if (t === 1) flightRef.current = null;
      } else if (keys.size > 0) {
        // The farther out the map is zoomed, the faster it pans, so it moves evenly on screen.
        const speed =
          FLY_SPEED * seconds * (keys.has("Shift") ? 3 : 1) * (flat ? -cameraRef.current.z / FOCAL : 1);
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

  const flyTo = useCallback(
    (to: Camera) => {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        flightRef.current = null;
        setCamera(to);
        return;
      }
      flightRef.current = { from: cameraRef.current, to, start: performance.now() };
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
        return { palace, nodes: snapshot?.nodes ?? [] };
      }),
    ).then((entries) => {
      if (stale) return;
      const built = buildAtlasNetwork(entries);
      const nodes = layoutAtlasNetwork(built, dimensions, flat ? loadSavedPositions() : {});
      setNetwork({ nodes, edges: built.edges });
      if (fittedRef.current || nodes.length === 0) return;
      fittedRef.current = true;
      const box = viewportRef.current?.getBoundingClientRect();
      setCamera(showAll(nodes, box?.width && box.height ? { w: box.width, h: box.height } : { w: 800, h: 600 }));
    });
    return () => {
      stale = true;
    };
  }, [palaces, currentNodes, dimensions, flat, setCamera]);

  const choose = (id: string) => {
    setSelectedId(id);
    const node = network?.nodes.find((n) => n.id === id);
    if (!node) return;
    const { yaw, pitch } = cameraRef.current;
    flyTo(moveCamera({ x: node.x, y: node.y, z: node.z, yaw, pitch }, { x: 0, y: 0, z: -ARRIVE_AT }));
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const target = (e.target as Element).closest("[data-atlas-node]");
    pressRef.current = {
      x: e.clientX,
      y: e.clientY,
      nodeId: target?.getAttribute("data-atlas-node") ?? null,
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
    let distance = delta;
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
  const selectedStrength = strengths.get(selectedId);
  // The queue runs most overdue first.
  const nextDue = queue.items.find((item) => item.palaceId === selectedId);
  const legend = [
    queue.items.length > 0 && "Glowing: reviews due",
    [...strengths.values()].some(isWeak) && "Faded: weak recall",
  ].filter(Boolean);
  const options = useMemo(
    () => [...(network?.nodes ?? [])].sort((a, b) => a.label.localeCompare(b.label)),
    [network],
  );
  const empty = !network ? "Loading atlas…" : network.nodes.length === 0 ? "No palaces yet. Create one to build your atlas." : null;
  const hint = flat
    ? "Drag to move · scroll to zoom · drag a node to place it · click a node to choose it"
    : "Drag to look around · scroll or W A S D to fly · Q E down and up · click a node to fly to it";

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
          {scene.shapes.map(({ node, spot }) => (
            <NetworkNode
              key={node.id}
              node={node}
              transform={`translate(${spot.x},${spot.y}) scale(${spot.scale})`}
              // Distance fades nodes in 3D, down to a level where they can still be seen; less when reviews wait there.
              opacity={flat ? 1 : Math.min(1, Math.max(queue.countByPalace.has(node.id) ? 0.75 : 0.35, spot.scale * 1.6))}
              due={queue.countByPalace.get(node.id) ?? 0}
              weak={isWeak(strengths.get(node.id) ?? 100)}
              labelScale={Math.max(1, 0.85 / spot.scale)}
              legible={spot.scale > 0.25}
              current={node.id === currentPalaceId}
              selected={node.id === selectedId}
              onChoose={() => choose(node.id)}
            />
          ))}
        </svg>
      </div>

      {empty ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-zinc-500">
          {empty}
        </div>
      ) : (
        <>
          <div className="absolute left-3 top-3 flex items-center gap-2">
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
          </div>
          <div className="pointer-events-none absolute inset-x-3 bottom-3 flex flex-col items-start gap-2">
            {selected && (
              <div
                role="status"
                className="pointer-events-auto flex max-w-full items-center gap-4 rounded-md border border-zinc-700 bg-zinc-900/95 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-zinc-100">{selected.label}</p>
                  <p className="truncate text-xs text-zinc-400">
                    {selected.atlasPath && `${selected.atlasPath} · `}
                    {selected.count} {selected.kind === "place" ? "palace" : "node"}
                    {selected.count === 1 ? "" : "s"}
                    {nextDue && ` · ${queue.countByPalace.get(selectedId)} due`}
                    {selectedStrength !== undefined &&
                      ` · strength ${selectedStrength} (${formatDashboardUrgency(urgencyFromScore(selectedStrength)).toLowerCase()})`}
                  </p>
                </div>
                {nextDue && (
                  <Button size="sm" onClick={() => void startReviewAt(nextDue)}>
                    Review now
                  </Button>
                )}
                {selected.kind !== "place" && (
                  <Button size="sm" variant={nextDue ? "secondary" : "default"} onClick={() => onOpenPalace(selected.id)}>
                    {selected.kind === "store" ? "Open store" : "Open palace"}
                  </Button>
                )}
              </div>
            )}
            {legend.length > 0 && <p className="text-xs text-zinc-400">{legend.join(" · ")}</p>}
            <p id="atlas-network-hint" className="text-xs text-zinc-500">
              {hint}
            </p>
          </div>
        </>
      )}
    </div>
  );
}

type NetworkNodeProps = {
  node: AtlasNetworkNode;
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
  const text = { textAnchor: "middle", dominantBaseline: "middle", pointerEvents: "none" } as const;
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
          {ring && <rect x={-r - 5} y={-r - 5} width={(r + 5) * 2} height={(r + 5) * 2} rx={8} fill="none" stroke={ring} strokeWidth={2} />}
          <rect data-testid="atlas-store" x={-r} y={-r} width={r * 2} height={r * 2} rx={6} fill={color} fillOpacity={weak ? 0.04 : 0.18} stroke={color} strokeOpacity={weak ? 0.35 : 1} strokeWidth={1.5} strokeDasharray="4 2" />
        </>
      ) : (
        <>
          <circle r={r} fill="#0f0f12" />
          {ring && <circle r={r + 5} fill="none" stroke={ring} strokeWidth={2} />}
          <circle r={r} fill={color} fillOpacity={node.kind === "place" ? 0.75 : weak ? 0.04 : 0.18} stroke={color} strokeOpacity={weak ? 0.35 : 1} strokeWidth={1.5} />
        </>
      )}
      {node.kind === "place" ? (
        // Places are the landmarks, so their names stay readable from far away.
        <text {...text} y={r + 12 * labelScale} fontSize={15 * labelScale} fontWeight={600} fill="#d4d4d8">
          {shorten(node.label, 22)}
        </text>
      ) : legible && (
        <>
          <text {...text} fontSize={11 * nameScale} fill={weak ? "#a1a1aa" : "#e4e4e7"} fontWeight={current ? 700 : 400}>
            {shorten(node.label, 12)}
          </text>
          {node.count > 0 && (
            <text {...text} y={14 * nameScale} fontSize={8 * nameScale} fill={color}>
              {node.count}
            </text>
          )}
          {due > 0 && (
            <g transform={`translate(${r * 0.75},${-r * 0.75}) scale(${nameScale})`} pointerEvents="none">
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
