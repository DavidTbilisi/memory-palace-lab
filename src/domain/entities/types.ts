export type CanvasObjectType = "node" | "edge" | "region" | "note" | "drawing" | "route";

export interface Palace {
  id: string;
  name: string;
  createdAt: string;
  alias?: string | null;
  atlasPath?: string | null;
  editorSnapshot?: string | null;
  deletedAt?: string | null;
  purgeAt?: string | null;
  /**
   * Bumped by every save, in the app, the MCP server and the CLI alike. Sync compares it
   * against the revision this device last agreed on to tell "moved ahead" from "untouched".
   * Optional because rows written before revision tracking, and older backup files, have none.
   */
  rev?: number;
  /** When `rev` last changed. Display only — no sync decision reads a peer's clock. */
  updatedAt?: string | null;
  /** Set on a generated loci store: its kind and parameters, as JSON. Read it with `parseStore`. */
  storeJson?: string | null;
  /** One symbol to spot the palace by, on the atlas map and in the sidebar. */
  emoji?: string | null;
}

export interface CanvasObject {
  id: string;
  palaceId: string;
  type: CanvasObjectType;
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  payloadJson: string;
}

export type MemoryNodeKind = "memory" | "portal";

export interface PalacePortalRef {
  targetPalaceId?: string;
  targetPalaceName?: string;
  targetAtlasPath?: string | null;
  targetRouteId?: string;
  targetRouteName?: string;
  targetNodeId?: string;
}

/**
 * Optional, learner-judged inputs for the /difficulty estimator. When absent,
 * the difficulty adapter auto-derives every field from the palace graph and the
 * node's content (so every node still gets a unit). Setting any field here
 * overrides just that field — the "hybrid" model.
 */
export type NodeDifficultyOverride = {
  new_ideas?: number;
  normal_links?: number;
  breaks?: string[];
  analogy_links?: number;
  juggle?: number;
  key_idea?: string | null;
  extra_needs?: string[];
};

/** The four NEDF slots, in the order the method names them. */
export const NEDF_SLOTS = ["nameHook", "essence", "distinguisher", "failure"] as const;
export type NedfSlot = (typeof NEDF_SLOTS)[number];

/** A timeline event's two cards (backlog 20): from the event to its date, and back. */
export const TIMELINE_CARDS = ["eventToDate", "dateToEvent"] as const;
export type TimelineCard = (typeof TIMELINE_CARDS)[number];

/** One numbered blank of a cloze title (`services/cloze.ts`): "{{c1::…}}" is `cloze1`. */
export type ClozeCard = `cloze${number}`;

/**
 * Every card a stop can review on its own schedule: an NEDF slot, a timeline direction, a cloze
 * blank, or the stop asked the other way round, from its node to its cue.
 */
export type CardKey = NedfSlot | TimelineCard | ClozeCard | "reverse";

/**
 * A concept encoded as one scene reachable from four angles. Distinguisher and Failure are pairs
 * so a walk can ask a real discrimination question and a real diagnosis scenario.
 */
// A type alias rather than an interface, so it fits tldraw's JSON meta type.
export type NedfEncoding = {
  /** Perceptual trigger: a sound-alike, pun, or image. Drilled as recognition. */
  nameHook?: string;
  /** What the concept does. Drilled as recall: essence in, name out. */
  essence?: string;
  /** Separation from the nearest confusable neighbour. Drilled as discrimination. */
  distinguisher?: { prompt: string; reason: string };
  /** Where it breaks, and the fix. Drilled as diagnosis. */
  failure?: { scenario: string; correction: string };
};

/** UMTF's seven channels. The set is closed and unordered; each channel answers one question. */
export const UMTF_CHANNELS = ["spatial", "sensory", "state", "relation", "pattern", "temporal", "priority"] as const;
export type UmtfChannel = (typeof UMTF_CHANNELS)[number];

/** How a multi-valued attribute is encoded, chosen by what retrieval will ask for. */
export const ATTRIBUTE_ROUTES = ["dissolve", "address", "enumerate"] as const;
export type AttributeRoute = (typeof ATTRIBUTE_ROUTES)[number];

/**
 * One attribute of a node, carried on one channel. Several values need a route; `count` is the
 * completeness checksum an enumerated set carries.
 */
// A type alias rather than an interface, so it fits tldraw's JSON meta type.
export type NodeAttribute = {
  name: string;
  channel: UmtfChannel;
  values: string[];
  route?: AttributeRoute;
  count?: number;
};

export interface MemoryNode {
  id: string;
  objectId: string;
  title: string;
  alias?: string;
  content: string;
  kind: MemoryNodeKind;
  portal: PalacePortalRef | null;
  imageUrl?: string | null;
  tags?: string[];
  difficulty?: NodeDifficultyOverride | null;
  /** NEDF slots; a node with any slot filled reviews on one schedule per filled slot. */
  nedf?: NedfEncoding | null;
  /** Attributes on UMTF channels, one attribute per channel. */
  attributes?: NodeAttribute[] | null;
  /** In a generated store: the node's address and its part in the store. */
  address?: string | null;
  storeRole?: "theme" | "sticker" | "number" | "image" | "cell" | "event" | "date-image" | null;
  /** The node's concept glyph: one symbol, unique in the palace, kept through renames. */
  glyph?: string | null;
}

export interface MemoryEdge {
  id: string;
  objectId: string;
  sourceNodeId: string;
  targetNodeId: string;
  alias?: string;
  castAb: string;
  castCd: string;
  castEf: string;
  castGh: string;
  /**
   * Absent (or "") for an ordinary CAST edge. "confusion" marks a confusion link: two look-alike
   * nodes the learner mixes up. It carries no meaning in the graph — it is undirected, has no
   * CAST label, and only feeds the discrimination card (see domain/services/confusion.ts).
   */
  kind?: EdgeKind;
}

/** What an edge is: an ordinary CAST edge ("") or a confusion link. */
export type EdgeKind = "" | "confusion";

/** Palette for route paths and stop badges on the canvas. */
export const ROUTE_COLORS = ["violet", "sky", "emerald", "amber", "rose", "cyan", "orange", "fuchsia"] as const;
export type RouteColor = (typeof ROUTE_COLORS)[number];

/** The order a walk visits a route's stops; `alternate` flips it on every walk. */
export const ROUTE_DIRECTIONS = ["forward", "reverse", "alternate"] as const;
export type RouteDirection = (typeof ROUTE_DIRECTIONS)[number];
/** The direction one walk actually takes. */
export type WalkDirection = Exclude<RouteDirection, "alternate">;

/** A `#key:value` tag written under a route's header in the DSL, e.g. `#prereq:Gate of SOLID`. */
export interface RouteMetadataTag {
  key: string;
  value: string | null;
}

export interface MemoryRoute {
  id: string;
  palaceId: string;
  name: string;
  /** Unset routes take a palette color from their position in the route list. */
  color?: RouteColor | null;
  /** Hidden routes are not drawn on the canvas. */
  hidden?: boolean;
  /** Route metadata from the DSL (`#difficulty:advanced #prereq:…`), in the order written. */
  metadata?: RouteMetadataTag[];
  /** Unset means forward. */
  direction?: RouteDirection;
  /** The direction of the last walk, which an `alternate` route reverses next time. */
  lastWalkDirection?: WalkDirection;
  /** `false` marks a draft: its stops are never due. Unset means the route is reviewed. */
  inReview?: boolean;
  /** Free-text notes shown with the route. */
  notes?: string;
}

export interface Locus {
  id: string;
  routeId: string;
  nodeId: string;
  orderIndex: number;
  label: string;
  interval?: number;
  easeFactor?: number;
  nextReviewAt?: string;
  repetitions?: number;
  lastReviewedAt?: string | null;
  /**
   * The learning step the stop's own card is on, while it is repeated minutes apart on the day
   * it is new or was failed. Unset once it has moved to days.
   */
  step?: number;
  /** How often the stop's own card was failed after it had been known. */
  lapses?: number;
  /** The card's memory as FSRS has it: days until it is recalled 9 times in 10. Set only while FSRS schedules it. */
  stability?: number;
  /** How hard the card is for FSRS, 1 to 10. Set together with `stability`. */
  difficulty?: number;
  /** Parked: never due until resumed. A walk of its route still visits it. */
  suspended?: boolean;
  /** Also asked the other way round: the node is the question and the label the answer. */
  bothWays?: boolean;
  /**
   * Pictures and sounds asked with the label, as HTML holding `data:` URLs, as a note holds them:
   * a card brought from Anki with them on its question side. Shown with the answer when asked the other way round.
   */
  cueMedia?: string;
  /** Skipped: not due before this time (the start of the next day when "Skip today" was used). */
  buriedUntil?: string | null;
  /** What a walk shows at this stop; without one it zooms to the node. */
  view?: StopView | null;
  /** Starts a named section of the route at this stop. */
  section?: string | null;
  /**
   * One schedule per card of the stop's node: each filled NEDF slot, and a timeline event's two
   * directions. A card with no entry yet starts from the stop's own schedule above, which a node
   * without cards keeps using on its own.
   */
  slotSchedules?: Partial<Record<CardKey, SlotSchedule>>;
}

/** One card's spaced-repetition state. */
export interface SlotSchedule {
  interval: number;
  easeFactor: number;
  repetitions: number;
  nextReviewAt: string;
  lastReviewedAt: string | null;
  /** As on `Locus`, for this card. */
  step?: number;
  lapses?: number;
  stability?: number;
  difficulty?: number;
}

/**
 * A stop's saved view: the page area that was visible, positioned relative to the center of
 * the stop's node so the view moves with the node.
 */
export interface StopView {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type AnalyticsEventGroup = "palace" | "graph" | "review";

export type AnalyticsEventType =
  | "palace_created"
  | "palace_opened"
  | "palace_saved"
  | "palace_deleted"
  | "palace_restored"
  | "draft_saved"
  | "node_created"
  | "node_updated"
  | "node_encoded"
  | "edge_created"
  | "edge_updated"
  | "edge_encoded"
  | "route_created"
  | "locus_added"
  | "locus_updated"
  | "walk_started"
  | "walk_stepped"
  | "walk_answer_revealed"
  | "walk_recall_rated"
  /** The rating before it was taken back, so the stop's schedule was restored. */
  | "walk_rating_undone"
  | "walk_closed"
  | "walk_completed"
  /** Why a recall rated Again missed: a confusion with another node, or a blank. */
  | "recall_miss_explained"
  /** A suggestion from the Strength tab or Review page acted on (backlog 19): what kind, and on which nodes. */
  | "intervention_accepted"
  /** A timeline order drill: how many events were put back, and how many out of place. */
  | "timeline_order_drill"
  /** Once a local day: the size of the review queue and how late it runs (backlog 21). */
  | "review_queue_snapshot"
  /** Energy (1 to 5) given when a walk starts; asked again after 30 minutes (backlog 21). */
  | "walk_energy_rated"
  /** Why a walk was closed before its last stop: bored, tired, interrupted or done (backlog 21). */
  | "walk_quit_explained"
  /** A route redrawn from memory and marked stop by stop: right, missing or wrong (backlog 22). */
  | "redraw_scored"
  /** An OSNF check asked for on a node: its five questions come due 24 hours later (backlog 26). */
  | "osnf_check_started"
  /** The five questions answered: which were missed (backlog 26). */
  | "osnf_checked";

export type RecallRating = "again" | "hard" | "good" | "easy";

export interface AnalyticsEvent {
  id: string;
  sessionId?: string | null;
  palaceId?: string | null;
  routeId?: string | null;
  nodeId?: string | null;
  eventType: AnalyticsEventType;
  eventGroup: AnalyticsEventGroup;
  createdAt: string;
  payloadJson: string;
}

export interface PalaceSnapshot {
  palace: Palace;
  canvasObjects: CanvasObject[];
  nodes: MemoryNode[];
  edges: MemoryEdge[];
  routes: MemoryRoute[];
  loci: Locus[];
}

export { CAST_WHO, CAST_HOW, CAST_WHAT, CAST_WHEN } from "../../data/castLexicon";
import { CAST_WHO, CAST_HOW, CAST_WHAT, CAST_WHEN } from "../../data/castLexicon";

export type CastWho = (typeof CAST_WHO)[number];
export type CastHow = (typeof CAST_HOW)[number];
export type CastWhat = (typeof CAST_WHAT)[number];
export type CastWhen = (typeof CAST_WHEN)[number];

export function encodeCastEdge(ab: string, cd: string, ef: string, gh: string): string {
  return [ab, cd, ef, gh].join("|");
}

export function decodeCastEdge(encoded: string): { ab: string; cd: string; ef: string; gh: string } {
  const [ab = "", cd = "", ef = "", gh = ""] = encoded.split("|");
  return { ab, cd, ef, gh };
}
