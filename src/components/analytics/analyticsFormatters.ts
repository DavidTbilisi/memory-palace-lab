import type { AnalyticsEvent } from "../../domain/entities/types";
import { parseAnalyticsPayload } from "../../domain/services/analyticsService";

/** A duration as "38s" or "2m 05s". */
export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
}

/** Human-readable one-line detail for an analytics event row. */
export function formatEventDetail(event: AnalyticsEvent): string {
  const payload = parseAnalyticsPayload(event);
  if (event.eventType === "walk_recall_rated") {
    const rating = typeof payload.rating === "string" ? payload.rating : "unrated";
    const latency = typeof payload.timeToRevealMs === "number" ? `${payload.timeToRevealMs} ms` : "no timer";
    return `${rating} - ${latency}`;
  }
  if (event.eventType === "recall_miss_explained") {
    if (payload.cause === "blank") return "couldn't produce it";
    const other = typeof payload.confusedWithTitle === "string" ? payload.confusedWithTitle.trim() : "";
    return `mixed up with ${other || "another node"}`;
  }
  if (event.eventType === "intervention_accepted") {
    const kind = typeof payload.kind === "string" ? payload.kind.replace(/-/g, " ") : "intervention";
    return typeof payload.title === "string" && payload.title.trim() ? `${kind}: ${payload.title}` : kind;
  }
  if (event.eventType === "timeline_order_drill") {
    const size = typeof payload.size === "number" ? payload.size : 0;
    const misplaced = typeof payload.misplaced === "number" ? payload.misplaced : 0;
    return misplaced === 0 ? `${size} events in order` : `${misplaced} of ${size} events out of place`;
  }
  if (event.eventType === "review_queue_snapshot") {
    const due = typeof payload.dueStops === "number" ? payload.dueStops : 0;
    const total = typeof payload.totalStops === "number" ? payload.totalStops : 0;
    const late = typeof payload.dueOverOneDay === "number" ? payload.dueOverOneDay : 0;
    return `${due} of ${total} stops due, ${late} over a day late`;
  }
  if (event.eventType === "walk_energy_rated") {
    return typeof payload.energy === "number" ? `energy ${payload.energy}/5` : "energy";
  }
  if (event.eventType === "walk_quit_explained") {
    const reason = typeof payload.reason === "string" ? payload.reason : "stopped";
    const step = typeof payload.stepIndex === "number" ? payload.stepIndex + 1 : null;
    const length = typeof payload.routeLength === "number" ? payload.routeLength : null;
    return step && length ? `${reason} at step ${step} of ${length}` : reason;
  }
  if (event.eventType === "redraw_scored") {
    const right = typeof payload.right === "number" ? payload.right : 0;
    const stops = typeof payload.stops === "number" ? payload.stops : 0;
    return `redrawn: ${right} of ${stops} right`;
  }
  if (event.eventType === "osnf_check_started") return "five questions in 24 hours";
  if (event.eventType === "osnf_checked") {
    const recalled = typeof payload.recalled === "number" ? payload.recalled : 0;
    return `${typeof payload.title === "string" ? payload.title : "memory node"}: ${recalled} of 5 recalled`;
  }
  if (event.eventType === "walk_answer_revealed") {
    return typeof payload.timeToRevealMs === "number" ? `${payload.timeToRevealMs} ms to reveal` : "answer revealed";
  }
  if (event.eventType === "node_created" || event.eventType === "node_updated") {
    return typeof payload.title === "string" && payload.title.trim() ? payload.title : "memory node";
  }
  if (event.eventType === "edge_created" || event.eventType === "edge_updated") {
    return typeof payload.label === "string" && payload.label.trim() ? payload.label : "CAST edge";
  }
  if (event.eventType === "node_encoded" || event.eventType === "edge_encoded") {
    const what = event.eventType === "node_encoded" ? "node" : "edge";
    const kind = payload.first === true ? `new ${what}` : `${what} re-edit`;
    return typeof payload.activeMs === "number" ? `${kind} - ${formatDuration(payload.activeMs)}` : `${kind} - unmeasured`;
  }
  if (event.eventType === "route_created") {
    return typeof payload.name === "string" && payload.name.trim() ? payload.name : "route";
  }
  return typeof payload.source === "string" ? payload.source : "local event";
}

/** SVG path string for the retention line chart. */
export function retentionPath(
  points: Array<{ averageScorePct: number }>,
  width: number,
  height: number,
  padding = 24,
): string {
  if (points.length === 0) return "";
  const usableWidth = width - padding * 2;
  const usableHeight = height - padding * 2;
  return points
    .map((point, index) => {
      const x = padding + (points.length === 1 ? 0 : (index / (points.length - 1)) * usableWidth);
      const y = padding + (1 - point.averageScorePct / 100) * usableHeight;
      return `${index === 0 ? "M" : "L"} ${x} ${y}`;
    })
    .join(" ");
}

/** Tailwind background class for a heatmap cell given its review count. */
export function heatmapTone(count: number): string {
  if (count <= 0) return "bg-zinc-900";
  if (count <= 3) return "bg-emerald-900/60";
  if (count <= 9) return "bg-emerald-600/70";
  return "bg-emerald-400";
}
