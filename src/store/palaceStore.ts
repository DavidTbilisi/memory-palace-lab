import { create } from "zustand";
import {
  composeAtlasPath,
  DEFAULT_ATLAS_LEVEL_LABELS,
  splitAtlasPath,
} from "../domain/services/atlasHierarchy";
import { meterBridge } from "../infrastructure/meterBridge";
import type { Editor } from "@tldraw/editor";
import type { TLShapeId } from "@tldraw/tlschema";
import type {
  AnalyticsEvent,
  AnalyticsEventGroup,
  AnalyticsEventType,
  Locus,
  MemoryEdge,
  MemoryNode,
  MemoryRoute,
  Palace,
  PalaceSnapshot,
  RecallRating,
  RouteColor,
  CardKey,
  RouteDirection,
  StopView,
  WalkDirection,
} from "../domain/entities/types";
import { buildPalaceSnapshot } from "../canvas/buildPalaceSnapshot";
import { createGeoMemoryNode, createImportedMemoryNodes, pointBelowContent } from "../canvas/createMemoryShapes";
import { ensureUniqueMemoryIds } from "../canvas/memoryIds";
import type { MemoryPalaceMeta } from "../canvas/memoryMeta";
import { resolveMemoryNodeTitle } from "../canvas/readShapeText";
import { createAnalyticsEvent } from "../domain/services/analyticsService";
import { getPalaceRepository } from "../infrastructure/palaceRepositoryProvider";
import {
  clearPalaceDraft,
  loadPalaceDraft,
  savePalaceDraft,
} from "../infrastructure/draft/palaceDraftStore";
import {
  walkNext as nextWalkIndex,
  walkPrevious as prevWalkIndex,
  orderedLoci,
  walkOrderedLoci,
  nextWalkDirection,
  clampWalkIndex,
} from "../domain/services/walkService";
import {
  appendStops,
  deleteLocus as deleteRouteLocus,
  detachLociForNodes,
  moveLocus as moveRouteLocus,
  moveLocusTo,
  reassignLocusRoute as reassignRouteLocus,
  removeLocus,
  restoreLoci,
  type AppendStopsOptions,
  type RemovedLocus,
} from "../domain/services/routeEditing";
import {
  nextRouteColor,
  nextRouteName,
  uniqueRouteName,
} from "../domain/services/routeBuilder";
import { defaultLocusSchedule, newCardSchedule, reviewStateOf } from "../domain/services/spacedRepetition";
import { normalizeGlyph } from "../domain/services/conceptGlyph";
import type { DeckLimits, GlobalDueItem, ReviewLimits } from "../domain/services/dueQueue";
import {
  normalizeNedf,
  cardNodeOf,
  rateStopCard,
  dueStopCards,
  type CardNode,
  stopNextReviewAt,
  walkCardFor,
} from "../domain/services/nedf";
import { picturePart } from "../domain/services/picturePart";
import type { ImportedNodeDraft } from "../domain/services/nodeImport";
import { applyDslToCanvas } from "../domain/services/palaceDsl/sync";
import { reconcileRoutes } from "../domain/services/palaceDsl/routeSync";
import type {
  DslApplyResult,
  DslSnapshot,
} from "../domain/services/palaceDsl/types";
import type { AARRecord } from "../domain/services/cast/aarRecords";
import {
  appendAARRecord as persistAppendAAR,
  deleteAARRecord as persistDeleteAAR,
  loadAARRecords as persistLoadAARs,
} from "../infrastructure/aarStorage";
import {
  DAILY_REVIEW_GOAL_STORAGE_KEY,
  DEFAULT_DAILY_REVIEW_GOAL,
  REVIEW_LIMITS_STORAGE_KEY,
  loadFsrs,
  loadReviewLimits,
  normalizeReviewLimits,
  DRAFT_SAVE_DELAY_MS,
  EMPTY_WALK_RATINGS,
  RECALL_RATING_VALUES,
  type WalkRatingCounts,
  loadDailyReviewGoal,
  normalizeLoci,
  safeElapsedMs,
  loadAtlasLevelLabels,
  saveAtlasLevelLabels,
  loadAtlasGroups,
  saveAtlasGroups,
  loadPausedDecks,
  savePausedDecks,
  loadDeckLimits,
  saveDeckLimits,
  loadSaveStopViews,
  persistSaveStopViews,
} from "./palaceStoreHelpers";
import { isMemoryNodeShape } from "../canvas/memoryNodeShape";
import { canvasConfusionEdges, linkConfusion } from "../canvas/confusionLinks";
import { hasConfusionLink } from "../domain/services/confusion";
import { hasLoggedConfusion, pullDistinguishersForward, type MissCause } from "../domain/services/confusionReview";
import { pullEventsForward } from "../domain/services/orderDrill";
import type { InterventionKind } from "../domain/services/interventions";
import { applyRouteSurgery, describePlan, type RouteSurgeryPlan } from "../domain/services/routeSurgery";
import { currentEnergy, type QuitReason, type WalkEnergy } from "../domain/services/reviewHabits";
import { REDRAW_RATING, scoreRedraw, type RedrawMark } from "../domain/services/redraw";
import { isRouteInReview } from "../domain/services/dueQueue";

const repo = getPalaceRepository();

export type ToolMode = "select" | "connect" | "route";
export type AppMode = "encode" | "comprehend";
export type PalacePersistenceState = "clean" | "dirty" | "draft";

type ConnectState = { fromShapeId: string | null };
type RecordAnalyticsInput = {
  eventType: AnalyticsEventType;
  eventGroup: AnalyticsEventGroup;
  sessionId?: string | null;
  palaceId?: string | null;
  routeId?: string | null;
  nodeId?: string | null;
  payload?: Record<string, unknown>;
};

/** Short-lived feedback from a route edit, shown in the Routes tab and the Route-mode banner. */
export type RouteNotice = {
  /** Changes with every notice so the UI can restart its dismiss timer. */
  id: number;
  message: string;
  /** The notice reports a route edit that `undoRouteChange` can reverse. */
  canUndo: boolean;
};

/**
 * A recall just rated Again, waiting for the learner to say why (backlog 07). It outlives the
 * step: Again still moves on at once, and the question stays about the stop that was missed.
 */
/** What Undo needs to put a palace's routes back as they were before a route surgery. */
export type RouteSurgeryUndo = {
  palaceId: string;
  routes: MemoryRoute[];
  loci: Locus[];
  newRouteId: string;
  description: string;
};

/** The node a re-encode suggestion opened, and where it lives. */
export type ReEncodeTarget = { palaceId: string; nodeId: string; title: string };

export type WalkMissPrompt = {
  palaceId: string;
  routeId: string;
  locusId: string | null;
  nodeId: string;
  nodeTitle: string;
  slot: CardKey | null;
  sessionId: string | null;
  ratedAt: string;
};

/** A walk closed before its last stop, waiting for the one-tap "why" (backlog 21). */
export type WalkQuitPrompt = {
  sessionId: string | null;
  palaceId: string | null;
  routeId: string;
  routeName: string | null;
  stepIndex: number;
  routeLength: number;
  ratedCount: number;
};

/** A route being redrawn from memory (backlog 22): drawing until `comparedAt`, then marking. */
export type RedrawSession = {
  palaceId: string;
  routeId: string;
  routeName: string;
  startedAt: string;
  comparedAt: string | null;
  strokes: number;
  /** By locus id. */
  marks: Record<string, RedrawMark>;
};

export type RedrawResult = { routeName: string; right: number; stops: number; scorePct: number; rescheduled: number };

/** What the learner is told once a confusion is logged; with `offerLink`, Link and Not now. */
export type WalkMissNotice = {
  palaceId: string;
  nodeId: string;
  nodeTitle: string;
  otherNodeId: string;
  otherTitle: string;
  offerLink: boolean;
  message: string;
  /** Nodes that could not be pulled forward, e.g. "Mutex has no Distinguisher yet — …". */
  notes: string[];
};

type WalkSummary = {
  sessionId: string | null;
  routeId: string | null;
  routeName: string;
  reviewedCount: number;
  ratings: WalkRatingCounts;
  completedAt: string;
  nextReviewAt: string | null;
};

export type PalaceStore = {
  palaces: Palace[];
  trashedPalaces: Palace[];
  currentPalace: Palace | null;
  nodes: MemoryNode[];
  edges: MemoryEdge[];
  routes: MemoryRoute[];
  loci: Locus[];
  analyticsEvents: AnalyticsEvent[];
  analyticsSessionId: string | null;
  analyticsLoaded: boolean;
  aarRecords: AARRecord[];
  aarRecordsLoaded: boolean;
  /** Per-palace, session-only dismissal of the Assess banner. */
  dismissedAssessByPalaceId: string[];
  /** AAR id to scroll into view + highlight on the Insights page. */
  focusedAARId: string | null;
  editorRef: Editor | null;
  selectedShapeId: string | null;
  toolMode: ToolMode;
  /** Encode (author the palace) vs Comprehend (read structure + interrogate it). Session-only. */
  appMode: AppMode;
  /** Slot the crux node so the Comprehend panel can drive nine-dive prompts on it. */
  comprehendCruxNodeId: string | null;
  /** One-shot request for the canvas to select + zoom to a node, then clear it. */
  focusNodeId: string | null;
  /** With focusNodeId: a stop's saved view to show instead of zooming to the node. */
  focusView: StopView | null;
  /** The right-hand panel shows the Routes tab instead of the node inspector. */
  routePanelOpen: boolean;
  routeNotice: RouteNotice | null;
  /** Route mode saves the current view with each stop you click. A per-viewer preference. */
  saveStopViews: boolean;
  availableTags: string[];
  activeTags: string[];
  connect: ConnectState;
  walkOpen: boolean;
  walkRouteId: string | null;
  walkIndex: number;
  /** The order the current walk visits its route's stops; `walkIndex` counts in this order. */
  walkDirection: WalkDirection;
  /**
   * The NEDF slot the current step asks, chosen when the step is entered so it stays put through
   * reveal and rating; null for a stop whose node has no slots.
   */
  walkSlot: CardKey | null;
  walkSessionId: string | null;
  walkRecallMode: boolean;
  walkCueOnly: boolean;
  walkAnswerRevealed: boolean;
  walkStepRated: boolean;
  walkRatingCounts: WalkRatingCounts;
  /** The last rating of the open walk and the stop as it was before, so it can be taken back. */
  walkUndo: { sessionId: string | null; locus: Locus; rating: RecallRating; hadMissPrompt: boolean } | null;
  walkSummary: WalkSummary | null;
  walkMissPrompt: WalkMissPrompt | null;
  walkMissNotice: WalkMissNotice | null;
  walkQuitPrompt: WalkQuitPrompt | null;
  redraw: RedrawSession | null;
  redrawResult: RedrawResult | null;
  /** The last energy answer at a walk start; a walk asks again once it is 30 minutes old. */
  walkEnergy: WalkEnergy | null;
  walkStepEnteredAt: string | null;
  walkRevealedAt: string | null;
  walkRevealLatencyMs: number | null;
  /**
   * Nodes revealed in the walk `walkRevealedSessionId`; a recall-first walk keeps every other node
   * on its route hidden (see `walkHiddenNodeIds`). A new walk session starts the list afresh.
   */
  walkRevealedNodeIds: string[];
  walkRevealedSessionId: string | null;
  dailyReviewGoal: number;
  /** How many new stops and how many reviews a day's queue takes on, on this device. */
  reviewLimits: ReviewLimits;
  /** Why a node has no concept glyph when one was offered (e.g. the wiki page's was taken). */
  glyphNotice: { nodeId: string; message: string } | null;
  /** User-chosen names for atlas hierarchy levels (Domain / Place / Section by default). */
  atlasLevelLabels: string[];
  /** Atlas paths of groups created by hand, kept so a group shows before any palace is in it. */
  atlasGroups: string[];
  /** Review decks (atlas group paths, "" for Ungrouped) whose stops are held out of review. */
  pausedDecks: string[];
  /** Daily limits of single decks, inside the device's `reviewLimits`. */
  deckLimits: DeckLimits;
  persistenceState: PalacePersistenceState;
  lastDraftSavedAt: string | null;
  lastCheckpointSavedAt: string | null;
  draftRestored: boolean;
  /** Bumped when the current palace is reloaded from disk so the canvas remounts. */
  canvasReloadKey: number;
  /** Set when an external (MCP) edit hit the open palace while it had unsaved changes. */
  externalChangePending: { palaceId: string; op: string } | null;
  /** Last persistence/repository failure, surfaced by AppErrorBanner. */
  lastError: { message: string; at: string } | null;
  setLastError: (message: string | null) => void;
  pendingCast: null | {
    fromShapeId: string;
    toShapeId: string;
    sourceNodeId: string;
    targetNodeId: string;
  };
  dslPaneOpen: boolean;
  setDslPaneOpen: (open: boolean) => void;
  applyDslSnapshot: (intent: DslSnapshot) => DslApplyResult;
  loadPalaces: () => Promise<void>;
  loadAnalyticsEvents: (limit?: number) => Promise<void>;
  /** Many events as one change: one store update and one write, however many there are. */
  recordAnalyticsEvents: (inputs: RecordAnalyticsInput[]) => Promise<void>;
  recordAnalyticsEvent: (
    input: RecordAnalyticsInput,
  ) => Promise<AnalyticsEvent>;
  loadAARRecords: () => void;
  appendAARRecord: (record: AARRecord) => void;
  deleteAARRecord: (id: string) => void;
  dismissAssessForPalace: (palaceId: string) => void;
  clearAssessDismissalForPalace: (palaceId: string) => void;
  setFocusedAARId: (id: string | null) => void;
  openPalace: (id: string) => Promise<void>;
  /** Reload the open palace from the saved snapshot, discarding any draft — used when an external (MCP) edit lands. */
  reloadCurrentPalaceFromDisk: () => Promise<void>;
  setExternalChangePending: (
    pending: { palaceId: string; op: string } | null,
  ) => void;
  createPalace: (name: string, atlasPath?: string | null) => Promise<void>;
  /** Whether the palace was saved. */
  saveCurrent: () => Promise<boolean>;
  deletePalace: (id: string) => Promise<void>;
  restorePalace: (id: string) => Promise<void>;
  purgePalace: (id: string) => Promise<void>;
  queueDraftSave: () => void;
  flushDraftSave: () => Promise<void>;
  setCurrentPalaceMeta: (
    patch: Partial<Pick<Palace, "name" | "alias" | "atlasPath" | "emoji">>,
  ) => void;
  /** Mark the open palace as a generated store (or, with null, an ordinary palace again). */
  setCurrentStore: (
    storeJson: string | null,
  ) => void;
  setEditor: (e: Editor | null) => void;
  setSelectedShapeId: (id: string | null) => void;
  setToolMode: (m: ToolMode) => void;
  setAppMode: (m: AppMode) => void;
  setComprehendCruxNodeId: (id: string | null) => void;
  setFocusNodeId: (id: string | null) => void;
  /** Return to Encode mode and queue the canvas to focus the given node. */
  encodeNode: (nodeId: string) => void;
  setRoutePanelOpen: (open: boolean) => void;
  setAvailableTags: (tags: string[]) => void;
  toggleActiveTag: (tag: string) => void;
  clearActiveTags: () => void;
  setConnectFrom: (id: string | null) => void;
  setPendingCast: (v: PalaceStore["pendingCast"]) => void;
  addRoute: (name: string) => void;
  /**
   * Add a route with a unique name and its own color and make it the active route.
   * Returns the new route's id, or null when no palace is open.
   */
  createRoute: (options?: { name?: string; startBuilding?: boolean }) => string | null;
  /** Route mode: clicking a memory node appends it to the active route (created if missing). */
  setRouteBuilding: (on: boolean) => void;
  /** Append nodes to a route, skipping ones it already visits, and report the result. */
  addStopsToRoute: (
    routeId: string,
    nodeIds: string[],
    options?: Pick<AppendStopsOptions, "viewFor">,
  ) => void;
  addStopsToActiveRoute: (
    nodeIds: string[],
    options?: Pick<AppendStopsOptions, "viewFor">,
  ) => void;
  /**
   * Quick add: make a node titled `answer` under the canvas's content and append it to the
   * route as a stop labelled `cue`, which is what a review asks.
   */
  quickAddStop: (routeId: string, cue: string, answer: string) => void;
  /**
   * Put a see-through box on a picture node and make it a card that asks for that part: a stop on
   * the route the picture's other parts are on, or on a new one named after the picture.
   */
  hidePicturePart: (pictureShapeId: TLShapeId) => void;
  /**
   * Add many cards as a route's next stops; null makes a new route. Returns false, with nothing
   * changed, when the canvas has no room for them.
   */
  importCards: (routeId: string | null, cards: readonly ImportedNodeDraft[]) => boolean;
  moveStop: (locusId: string, toIndex: number) => void;
  removeStop: (locusId: string) => void;
  /** Save, replace, or (with null) remove the view a walk shows at this stop. */
  setStopView: (locusId: string, view: StopView | null) => void;
  setSaveStopViews: (on: boolean) => void;
  /** Ask the canvas to show a stop: its saved view, or else its node. */
  focusStop: (locusId: string) => void;
  undoRouteChange: () => void;
  showRouteNotice: (message: string) => void;
  dismissRouteNotice: () => void;
  setRouteColor: (routeId: string, color: RouteColor) => void;
  setRouteHidden: (routeId: string, hidden: boolean) => void;
  setRouteDirection: (routeId: string, direction: RouteDirection) => void;
  /** `false` makes the route a draft that is never due; its stops keep their schedules. */
  setRouteInReview: (routeId: string, inReview: boolean) => void;
  /** Ask every stop of a route the other way round too, or stop doing so; the reverse schedules are kept. */
  setRouteBothWays: (routeId: string, bothWays: boolean) => void;
  setRouteNotes: (routeId: string, notes: string) => void;
  /** Start a named section at a stop; an empty name ends the section there. */
  setStopSection: (locusId: string, section: string | null) => void;
  moveRouteTo: (routeId: string, toIndex: number) => void;
  /** The user deleted these nodes: take their stops out, keeping them for an undo. */
  detachStopsForNodes: (nodeIds: string[]) => void;
  /** These nodes came back (undo): restore the stops taken out when they were deleted. */
  reattachStopsForNodes: (nodeIds: string[]) => void;
  addLocusForSelectedRoute: (nodeId: string, label?: string) => void;
  updateRouteName: (routeId: string, name: string) => void;
  updateLocusLabel: (locusId: string, label: string) => void;
  moveLocus: (locusId: string, direction: "up" | "down") => void;
  deleteLocus: (locusId: string) => void;
  reassignLocusRoute: (locusId: string, routeId: string) => void;
  moveRoute: (routeId: string, direction: "up" | "down") => void;
  deleteRoute: (routeId: string) => void;
  replaceRoutesAndLoci: (routes: MemoryRoute[], loci: Locus[]) => void;
  setWalkRoute: (routeId: string | null) => void;
  /** Ask this slot at the current step (a review started from the queue), or pick one when omitted. */
  selectWalkSlot: (slot?: CardKey | null) => void;
  setWalkOpen: (v: boolean) => void;
  setWalkRecallMode: (v: boolean) => void;
  setWalkCueOnly: (v: boolean) => void;
  setDailyReviewGoal: (goal: number) => void;
  setReviewLimits: (limits: Partial<ReviewLimits>) => void;
  setGlyphNotice: (notice: { nodeId: string; message: string } | null) => void;
  setAtlasLevelLabels: (labels: string[]) => void;
  addAtlasGroup: (path: string) => void;
  /** Forgets a hand-made group and every hand-made group nested under it. */
  removeAtlasGroup: (path: string) => void;
  /** Moves a palace into a group ("" for no group); the group it leaves stays listed. */
  movePalaceToGroup: (palaceId: string, groupPath: string) => Promise<void>;
  /** Moves a group, with its palaces and subgroups, under another group ("" for the top level). */
  moveAtlasGroup: (fromPath: string, toParentPath: string) => Promise<void>;
  setDeckPaused: (path: string, paused: boolean) => void;
  /** Give a deck daily limits of its own, or with null take them away. */
  setDeckLimit: (path: string, limits: ReviewLimits | null) => void;
  /**
   * Sets when stops in any palace come up for review next: the listed stops,
   * or every stop of a palace given without `locusIds`. The open palace takes
   * it like a recall rating (in memory, then a draft); others are rewritten
   * on disk.
   */
  rescheduleStops: (
    targets: { palaceId: string; locusIds?: string[] }[],
    nextReviewAt: string,
  ) => Promise<void>;
  /**
   * Takes stops in any palace out of review or puts them back: `suspended` parks a stop until
   * it is resumed, `buriedUntil` skips it until that time. Stored like `rescheduleStops`.
   */
  holdStops: (
    targets: { palaceId: string; locusIds?: string[] }[],
    hold: Pick<Locus, "suspended" | "buriedUntil">,
  ) => Promise<void>;
  /**
   * Rates one due card in any palace, without opening it or starting a walk. Gives the stop
   * before and after, to undo with; null when it could not be saved.
   */
  rateDueStop: (
    item: GlobalDueItem,
    rating: RecallRating,
    visit: { sessionId: string; timeToRevealMs: number; timeFromRevealToRatingMs: number },
  ) => Promise<{ before: Locus; after: Locus } | null>;
  /** Takes back a `rateDueStop`; false when it could not be saved. */
  undoDueRating: (item: GlobalDueItem, before: Locus, rating: RecallRating, sessionId: string) => Promise<boolean>;
  dismissWalkSummary: () => void;
  revealWalkAnswer: () => void;
  rateWalkRecall: (rating: RecallRating) => void;
  /** Take back the walk's last rating: the stop's schedule is restored and it can be rated again. */
  undoWalkRating: () => void;
  /**
   * Say why the last Again missed: mixed up with another node, or a blank. A confusion pulls
   * both nodes' Distinguisher cards forward and may offer to link the pair.
   */
  explainWalkMiss: (cause: MissCause, confusedWithNodeId?: string) => Promise<void>;
  /**
   * Finish a timeline order drill (backlog 20): pull the misplaced events' Event → date cards due
   * now and log the drill. Returns how many stops moved.
   */
  recordOrderDrill: (drill: { routeId: string | null; nodeIds: string[]; misplacedNodeIds: string[] }) => number;
  /** A node being re-encoded from a suggestion (backlog 19); its schedule restarts once it is done. */
  reEncoding: ReEncodeTarget | null;
  startReEncode: (target: ReEncodeTarget) => void;
  /**
   * Finish re-encoding: every stop of the node starts again as a new stop would, its NEDF and
   * timeline cards included, and the re-encode is logged. Returns how many stops restarted.
   */
  finishReEncode: () => number;
  cancelReEncode: () => void;
  /** Log a suggestion the learner acted on, so later reviews can be compared with earlier ones. */
  recordInterventionAccepted: (input: {
    kind: InterventionKind;
    palaceId: string;
    nodeIds: string[];
    title: string;
    routeIds?: string[];
  }) => void;
  /** The route surgery last applied, which Undo reverses while its palace is open. */
  routeSurgeryUndo: RouteSurgeryUndo | null;
  /** Apply a proposed route change in the open palace (backlog 19). Undo reverses it. */
  applyRouteSurgeryPlan: (plan: RouteSurgeryPlan, palaceId: string) => { ok: boolean; message: string };
  /** Put the routes back as they were before the last surgery; stops keep any reviews since. */
  undoRouteSurgery: () => boolean;
  /** Accept the offer: link the logged pair as a confusion on the canvas. */
  linkWalkMissConfusion: () => void;
  dismissWalkMiss: () => void;
  /** Log why the last walk stopped early; null dismisses the question without logging. */
  explainWalkQuit: (reason: QuitReason | null) => void;
  /** Log energy 1 to 5 for the walk now starting; null skips the question for 30 minutes. */
  rateWalkEnergy: (value: number | null) => void;
  /** Cover the palace and start drawing a route from memory. Not while a walk is open. */
  startRedraw: (routeId: string) => void;
  /** Lift the cover: the drawing stays on top of the palace for marking. */
  compareRedraw: (strokes: number) => void;
  markRedrawStop: (locusId: string, mark: RedrawMark) => void;
  /** Log the score and reschedule the due stops that have no cards of their own. */
  saveRedraw: () => void;
  cancelRedraw: () => void;
  dismissRedrawResult: () => void;
  walkNext: () => void;
  walkPrev: () => void;
  setWalkIndex: (index: number) => void;
  currentWalkStop: () => Locus | null;
  currentWalkNodeId: () => string | null;
  hydrateFromSnapshot: (
    s: PalaceSnapshot,
    options?: {
      persistenceState?: PalacePersistenceState;
      draftRestored?: boolean;
      lastDraftSavedAt?: string | null;
    },
  ) => void;
};

export const usePalaceStore = create<PalaceStore>((set, get) => {
  let draftTimer: ReturnType<typeof setTimeout> | null = null;
  // Undo for route edits; session-only and reset when another palace loads.
  let pendingRouteUndo: (() => void) | null = null;
  const detachedStopsByNode = new Map<string, RemovedLocus[]>();
  let routeNoticeCounter = 0;

  /** Show a route notice; with `undo`, its Undo button runs that until the next notice. */
  const pushRouteNotice = (message: string, undo?: () => void) => {
    pendingRouteUndo = undo ?? null;
    routeNoticeCounter += 1;
    set({ routeNotice: { id: routeNoticeCounter, message, canUndo: !!undo } });
  };

  const activeRouteIdOf = (state: Pick<PalaceStore, "walkRouteId" | "routes">) =>
    state.walkRouteId ?? state.routes[0]?.id ?? null;

  /** Settle a new walk's direction; an alternate route remembers it so the next walk flips. */
  const startWalkDirection = (routeId: string | null): WalkDirection => {
    const route = get().routes.find((candidate) => candidate.id === routeId);
    const direction = nextWalkDirection(route);
    if (route?.direction === "alternate") {
      set((state) => ({
        routes: state.routes.map((candidate) =>
          candidate.id === route.id
            ? { ...candidate, lastWalkDirection: direction }
            : candidate,
        ),
      }));
      scheduleDraftSave();
    }
    return direction;
  };

  /** Keep the walk position inside the active route after its stops change. */
  const clampedWalkIndex = (nextLoci: Locus[]) => {
    const state = get();
    const routeId = activeRouteIdOf(state);
    const length = routeId ? nextLoci.filter((locus) => locus.routeId === routeId).length : 0;
    return clampWalkIndex(state.walkIndex, length);
  };

  const mergePalaceIntoList = (palaces: Palace[], palace: Palace) => {
    if (palaces.some((entry) => entry.id === palace.id)) {
      return palaces.map((entry) =>
        entry.id === palace.id ? { ...entry, ...palace } : entry,
      );
    }
    return [palace, ...palaces];
  };

  const clearDraftTimer = () => {
    if (!draftTimer) return;
    clearTimeout(draftTimer);
    draftTimer = null;
  };

  const reportError = (context: string, error: unknown) => {
    const detail = error instanceof Error ? error.message : String(error);
    set({
      lastError: {
        message: `${context}: ${detail}`,
        at: new Date().toISOString(),
      },
    });
  };

  /**
   * Rewrites palaces' atlas paths. The open palace goes through its normal
   * save; the others are rewritten on disk, and in any recovery draft so that
   * reopening one does not restore the old path.
   */
  const movePalacesTo = async (
    moves: { palaceId: string; atlasPath: string }[],
  ) => {
    const currentId = get().currentPalace?.id;
    let savesCurrent = false;
    for (const { palaceId, atlasPath } of moves) {
      const nextPath = atlasPath || null;
      if (palaceId === currentId) {
        get().setCurrentPalaceMeta({ atlasPath: nextPath });
        // Without a canvas there is no snapshot to save, so rewrite it on disk.
        savesCurrent = !!get().editorRef;
        if (savesCurrent) continue;
      }
      try {
        const snap = await repo.loadPalace(palaceId);
        if (!snap) continue;
        await repo.savePalace({
          ...snap,
          palace: { ...snap.palace, atlasPath: nextPath },
        });
      } catch (error) {
        reportError("Moving palace failed", error);
        continue;
      }
      const draft = loadPalaceDraft(palaceId);
      if (draft) {
        savePalaceDraft(
          {
            ...draft.snapshot,
            palace: { ...draft.snapshot.palace, atlasPath: nextPath },
          },
          draft.savedAt,
        );
      }
    }
    if (savesCurrent) await get().saveCurrent();
    else await get().loadPalaces();
  };

  const mergeAnalyticsEvents = (
    current: AnalyticsEvent[],
    next: AnalyticsEvent[],
  ) => {
    const byId = new Map<string, AnalyticsEvent>();
    for (const event of current) byId.set(event.id, event);
    for (const event of next) byId.set(event.id, event);
    return [...byId.values()].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
  };

  const buildCurrentSnapshot = () => {
    const { editorRef, currentPalace, routes, loci } = get();
    if (!editorRef || !currentPalace) return null;
    // A copy made before the canvas guarded ids carries the ids of the node it came from,
    // and two rows with one id cannot be saved. Give the copies ids of their own first.
    ensureUniqueMemoryIds(editorRef, currentPalace.id);
    return buildPalaceSnapshot(
      editorRef,
      currentPalace,
      routes,
      normalizeLoci(loci),
    );
  };

  const mirrorToMeter = async (events: AnalyticsEvent[]) => {
    const nameOf = (palaceId: string | null | undefined) =>
      get().palaces.find((palace) => palace.id === palaceId)?.name ?? null;
    const result = await meterBridge.mirror(events, nameOf);
    if (result.surfaceError) get().setLastError(result.surfaceError);
  };

  /** `mirror` false keeps them off the METER bridge: reviews imported from elsewhere are not today's. */
  const appendAnalyticsEvents = async (events: AnalyticsEvent[], mirror = true) => {
    if (events.length === 0) return;
    await repo.appendAnalyticsEvents(events);
    set((state) => ({
      analyticsEvents: mergeAnalyticsEvents(state.analyticsEvents, events),
      analyticsLoaded: true,
    }));
    // Live METER bridge: local persistence first, then mirror; never blocks or throws.
    if (mirror) void mirrorToMeter(events);
  };

  const analyticsEventOf = (input: RecordAnalyticsInput) => {
    const state = get();
    return createAnalyticsEvent({
      eventType: input.eventType,
      eventGroup: input.eventGroup,
      sessionId:
        "sessionId" in input
          ? (input.sessionId ?? null)
          : state.analyticsSessionId,
      palaceId:
        "palaceId" in input
          ? (input.palaceId ?? null)
          : (state.currentPalace?.id ?? null),
      routeId: "routeId" in input ? (input.routeId ?? null) : null,
      nodeId: "nodeId" in input ? (input.nodeId ?? null) : null,
      payload: input.payload,
    });
  };

  const recordAnalytics = async (input: RecordAnalyticsInput) => {
    const event = analyticsEventOf(input);
    await appendAnalyticsEvents([event]);
    return event;
  };

  const getWalkContext = () => {
    const { loci, routes, walkRouteId, walkIndex, walkDirection, currentPalace } = get();
    const routeId = walkRouteId ?? routes[0]?.id ?? null;
    const route = routes.find((candidate) => candidate.id === routeId) ?? null;
    if (!routeId) {
      return {
        palaceId: currentPalace?.id ?? null,
        routeId: null,
        routeName: null,
        list: [] as Locus[],
        locus: null,
        nodeId: null,
        count: 0,
        stepIndex: 0,
      };
    }
    const list = walkOrderedLoci(
      loci.filter((locus) => locus.routeId === routeId),
      walkDirection,
    );
    const locus = list[walkIndex] ?? null;
    return {
      palaceId: currentPalace?.id ?? null,
      routeId,
      routeName: route?.name ?? null,
      list,
      locus,
      nodeId: locus?.nodeId ?? null,
      count: list.length,
      stepIndex: walkIndex,
    };
  };

  /**
   * Change stops in any palace: the listed stops, or every stop of a palace given without
   * `locusIds`. The open palace takes it like a recall rating (in memory, then a draft);
   * others are rewritten on disk, and in their saved draft if they have one.
   * False when a palace could not be saved; the learner has been told.
   */
  const editStops = async (
    targets: { palaceId: string; locusIds?: string[] }[],
    change: (locus: Locus) => Locus,
    failure: string,
  ): Promise<boolean> => {
    let saved = true;
    // null: every stop of the palace.
    const idsByPalace = new Map<string, Set<string> | null>();
    for (const { palaceId, locusIds } of targets) {
      const ids = idsByPalace.get(palaceId);
      if (!locusIds || ids === null) {
        idsByPalace.set(palaceId, null);
        continue;
      }
      idsByPalace.set(palaceId, new Set([...(ids ?? []), ...locusIds]));
    }
    const apply = (loci: Locus[], ids: Set<string> | null) =>
      loci.map((locus) => (!ids || ids.has(locus.id) ? change(locus) : locus));

    for (const [palaceId, ids] of idsByPalace) {
      if (palaceId === get().currentPalace?.id) {
        set((state) => ({ loci: apply(state.loci, ids) }));
        // Same path a recall rating takes; without a canvas there is no
        // draft to write, so fall through and rewrite it on disk.
        if (get().editorRef) {
          scheduleDraftSave();
          continue;
        }
      }
      try {
        const snap = await repo.loadPalace(palaceId);
        if (!snap) continue;
        await repo.savePalace({ ...snap, loci: apply(snap.loci, ids) });
      } catch (error) {
        reportError(failure, error);
        saved = false;
        continue;
      }
      const draft = loadPalaceDraft(palaceId);
      if (draft) {
        savePalaceDraft(
          { ...draft.snapshot, loci: apply(draft.snapshot.loci, ids) },
          draft.savedAt,
        );
      }
    }
    return saved;
  };

  const resolveNodeTitleForAnalytics = (nodeId: string | null) => {
    if (!nodeId) return null;
    const { editorRef, nodes } = get();
    if (editorRef) {
      for (const shapeId of editorRef.getCurrentPageShapeIds()) {
        const shape = editorRef.getShape(shapeId as TLShapeId);
        if (!isMemoryNodeShape(shape)) continue;
        const meta = (shape.meta ?? {}) as MemoryPalaceMeta;
        if (meta.mpNodeId !== nodeId) continue;
        return resolveMemoryNodeTitle(shape);
      }
    }
    return nodes.find((node) => node.id === nodeId)?.title ?? null;
  };

  /** What decides a node's cards (`CardNode`), read from its shape so edits count before the next save. */
  const cardNodeOfNode = (nodeId: string | null): CardNode => {
    if (!nodeId) return null;
    const { editorRef, nodes } = get();
    if (editorRef) {
      for (const shapeId of editorRef.getCurrentPageShapeIds()) {
        const shape = editorRef.getShape(shapeId as TLShapeId);
        if (!isMemoryNodeShape(shape)) continue;
        const meta = (shape.meta ?? {}) as MemoryPalaceMeta;
        if (meta.mpNodeId === nodeId) {
          return cardNodeOf({
            title: resolveMemoryNodeTitle(shape),
            nedf: normalizeNedf(meta.mpNedf),
            storeRole: meta.mpStoreRole ?? null,
            address: meta.mpAddress ?? null,
          });
        }
      }
    }
    return cardNodeOf(nodes.find((node) => node.id === nodeId));
  };

  /** The card a walk asks at the current step: the most overdue, or the soonest due. */
  const currentWalkSlot = (): CardKey | null => {
    const { locus, nodeId } = getWalkContext();
    return locus ? walkCardFor(locus, cardNodeOfNode(nodeId)).slot : null;
  };

  const noteWalkStepEntered = (
    direction: "open" | "next" | "prev" | "route_change",
  ) => {
    const enteredAt = new Date().toISOString();
    const walkSlot = currentWalkSlot();
    set((state) => ({
      walkSlot,
      walkStepEnteredAt: enteredAt,
      walkRevealedAt: null,
      walkRevealLatencyMs: null,
      walkStepRated: false,
      walkAnswerRevealed: !state.walkRecallMode,
    }));
    const context = getWalkContext();
    if (!context.routeId || !context.nodeId) return;
    void recordAnalytics({
      eventType: "walk_stepped",
      eventGroup: "review",
      sessionId: get().walkSessionId,
      palaceId: context.palaceId,
      routeId: context.routeId,
      nodeId: context.nodeId,
      payload: {
        direction,
        stepIndex: context.stepIndex,
        routeLength: context.count,
        locusId: context.locus?.id ?? null,
        routeName: context.routeName,
        nodeTitle: resolveNodeTitleForAnalytics(context.nodeId),
        slot: walkSlot,
      },
    });
  };

  const persistDraftNow = () => {
    const snapshot = buildCurrentSnapshot();
    if (!snapshot) return;
    const savedAt = savePalaceDraft(snapshot);
    set((state) => ({
      currentPalace: snapshot.palace,
      palaces: mergePalaceIntoList(state.palaces, snapshot.palace),
      nodes: snapshot.nodes,
      edges: snapshot.edges,
      persistenceState: savedAt ? "draft" : state.persistenceState,
      lastDraftSavedAt: savedAt ?? state.lastDraftSavedAt,
    }));
    if (savedAt) {
      void recordAnalytics({
        eventType: "draft_saved",
        eventGroup: "palace",
        palaceId: snapshot.palace.id,
        payload: {
          savedAt,
          nodeCount: snapshot.nodes.length,
          edgeCount: snapshot.edges.length,
          routeCount: snapshot.routes.length,
        },
      });
    }
  };

  const scheduleDraftSave = () => {
    const { currentPalace, editorRef } = get();
    if (!currentPalace) return;
    clearDraftTimer();
    set({ persistenceState: "dirty", draftRestored: false });
    if (!editorRef) return;
    draftTimer = setTimeout(() => {
      draftTimer = null;
      persistDraftNow();
    }, DRAFT_SAVE_DELAY_MS);
  };

  /** Put removed stops back, except those whose route has been deleted since. */
  const restoreRemovedStops = (removed: RemovedLocus[]) => {
    const { loci, routes } = get();
    const routeIds = new Set(routes.map((route) => route.id));
    const restorable = removed.filter((entry) =>
      routeIds.has(entry.locus.routeId),
    );
    if (restorable.length === 0) return;
    set({ loci: restoreLoci(loci, restorable) });
    scheduleDraftSave();
  };

  const withStopView = (locus: Locus, view: StopView | null): Locus => {
    const next = { ...locus };
    if (view) next.view = view;
    else delete next.view;
    return next;
  };

  /**
   * A stop's view is captured synchronously in the click that adds it, but a fast preceding
   * wheel/trackpad zoom (a synthetic burst in tests, or real trailing input the browser hasn't
   * finished delivering yet) can still be arriving for a short window afterwards. tldraw applies
   * each wheel tick the instant it's delivered, so this isn't tldraw animating anything we could
   * wait out with its own camera-moving flag — that flag decays on a fixed timer and can already
   * read "idle" while more native wheel events are still queued upstream, before they've even
   * reached tldraw. Re-capturing after a short fixed delay is what actually waits out that
   * window; the stop's view is then quietly patched in place — no notice, no undo entry, since
   * this corrects the same "current view" the click was already trying to save, not a new user
   * action.
   */
  const settleStopView = (
    locusId: string,
    nodeId: string,
    viewFor: (nodeId: string) => StopView | null,
  ) => {
    setTimeout(() => {
      if (!get().loci.some((locus) => locus.id === locusId)) return;
      const settled = viewFor(nodeId);
      if (!settled) return;
      const current = get().loci.find((locus) => locus.id === locusId);
      if (!current) return;
      const unchanged =
        current.view &&
        current.view.x === settled.x &&
        current.view.y === settled.y &&
        current.view.w === settled.w &&
        current.view.h === settled.h;
      if (unchanged) return;
      set((state) => ({
        loci: state.loci.map((locus) => (locus.id === locusId ? withStopView(locus, settled) : locus)),
      }));
      scheduleDraftSave();
    }, 200);
  };

  /** Add a node as a route's next stop, asked today on the learning steps: a card, not a place encoded on the canvas. */
  const addCardStop = (routeId: string, nodeId: string): Locus | null => {
    get().addStopsToRoute(routeId, [nodeId]);
    const stop = get().loci.find((locus) => locus.routeId === routeId && locus.nodeId === nodeId);
    if (!stop) return null;
    set({ loci: get().loci.map((locus) => (locus.id === stop.id ? { ...locus, ...newCardSchedule() } : locus)) });
    return stop;
  };

  return {
    palaces: [],
    trashedPalaces: [],
    currentPalace: null,
    nodes: [],
    edges: [],
    routes: [],
    loci: [],
    aarRecords: [],
    aarRecordsLoaded: false,
    dismissedAssessByPalaceId: [],
    focusedAARId: null,
    analyticsEvents: [],
    analyticsSessionId: null,
    analyticsLoaded: false,
    editorRef: null,
    selectedShapeId: null,
    toolMode: "select",
    appMode: "encode",
    comprehendCruxNodeId: null,
    focusNodeId: null,
    focusView: null,
    routePanelOpen: false,
    routeNotice: null,
    saveStopViews: loadSaveStopViews(),
    availableTags: [],
    activeTags: [],
    connect: { fromShapeId: null },
    walkOpen: false,
    walkRouteId: null,
    walkIndex: 0,
    walkDirection: "forward",
    walkSlot: null,
    reEncoding: null,
    routeSurgeryUndo: null,
    walkSessionId: null,
    walkRecallMode: false,
    walkCueOnly: true,
    walkAnswerRevealed: true,
    walkStepRated: false,
    walkRatingCounts: { ...EMPTY_WALK_RATINGS },
    walkUndo: null,
    walkSummary: null,
    walkMissPrompt: null,
    walkMissNotice: null,
    walkQuitPrompt: null,
    walkEnergy: null,
    redraw: null,
    redrawResult: null,
    walkStepEnteredAt: null,
    walkRevealedAt: null,
    walkRevealLatencyMs: null,
    walkRevealedNodeIds: [],
    walkRevealedSessionId: null,
    dailyReviewGoal: loadDailyReviewGoal(),
    reviewLimits: loadReviewLimits(),
    glyphNotice: null,
    atlasLevelLabels: loadAtlasLevelLabels(DEFAULT_ATLAS_LEVEL_LABELS),
    atlasGroups: loadAtlasGroups(),
    pausedDecks: loadPausedDecks(),
    deckLimits: loadDeckLimits(),
    persistenceState: "clean",
    lastDraftSavedAt: null,
    lastCheckpointSavedAt: null,
    draftRestored: false,
    canvasReloadKey: 0,
    externalChangePending: null,
    lastError: null,
    pendingCast: null,
    dslPaneOpen: false,

    setLastError(message) {
      set({
        lastError: message ? { message, at: new Date().toISOString() } : null,
      });
    },

    setDslPaneOpen(open: boolean) {
      set({ dslPaneOpen: open });
    },

    applyDslSnapshot(intent: DslSnapshot): DslApplyResult {
      const { editorRef, currentPalace, routes, loci } = get();
      const empty: DslApplyResult = {
        added: { nodes: 0, edges: 0, routes: 0, loci: 0 },
        updated: { nodes: 0, edges: 0, routes: 0, loci: 0 },
        deleted: { nodes: 0, edges: 0, routes: 0, loci: 0 },
        errors: [],
      };
      if (!editorRef || !currentPalace) return empty;

      // An exception mid-apply would leave partial canvas edits with no
      // feedback; convert it to a diagnostic so the DSL pane can show it.
      try {
        const canvasResult = applyDslToCanvas(
          editorRef,
          currentPalace.id,
          intent,
        );

        const titleToNodeId = new Map<string, string>();
        for (const shapeId of editorRef.getCurrentPageShapeIds()) {
          const shape = editorRef.getShape(shapeId);
          if (!isMemoryNodeShape(shape)) continue;
          const meta = (shape.meta ?? {}) as MemoryPalaceMeta;
          if (meta.mpPalaceId !== currentPalace.id) continue;
          if (meta.mpTitle && meta.mpNodeId) {
            titleToNodeId.set(meta.mpTitle, meta.mpNodeId);
          }
        }

        const reconciled = reconcileRoutes({
          palaceId: currentPalace.id,
          currentRoutes: routes,
          currentLoci: loci,
          intent: intent.routes,
          titleToNodeId,
        });

        get().replaceRoutesAndLoci(reconciled.routes, reconciled.loci);

        return {
          added: { ...canvasResult.added, ...reconciled.added },
          updated: canvasResult.updated,
          deleted: { ...canvasResult.deleted, ...reconciled.deleted },
          errors: [...canvasResult.errors, ...reconciled.errors],
        };
      } catch (error) {
        return {
          ...empty,
          errors: [
            {
              code: "misplaced-line",
              numericCode: "E006",
              severity: "error",
              line: 1,
              column: 1,
              length: 1,
              message: `DSL apply failed mid-way (canvas may have partial changes): ${
                error instanceof Error ? error.message : String(error)
              }`,
              related: [],
              fix: null,
            },
          ],
        };
      }
    },

    async loadPalaces() {
      const [palaces, trashedPalaces] = await Promise.all([
        repo.listPalaces(),
        repo.listTrashedPalaces(),
      ]);
      const currentPalace = get().currentPalace;
      set({
        palaces: currentPalace
          ? mergePalaceIntoList(palaces, currentPalace)
          : palaces,
        trashedPalaces,
      });
    },

    async loadAnalyticsEvents(limit) {
      const analyticsEvents = await repo.listAnalyticsEvents(limit);
      set((state) => ({
        analyticsEvents: mergeAnalyticsEvents(
          state.analyticsEvents,
          analyticsEvents,
        ),
        analyticsLoaded: true,
      }));
    },

    loadAARRecords() {
      set({ aarRecords: persistLoadAARs(), aarRecordsLoaded: true });
    },

    appendAARRecord(record) {
      const next = persistAppendAAR(record);
      set({ aarRecords: next, aarRecordsLoaded: true });
    },

    deleteAARRecord(id) {
      const next = persistDeleteAAR(id);
      set({ aarRecords: next, aarRecordsLoaded: true });
    },

    dismissAssessForPalace(palaceId) {
      set((state) => ({
        dismissedAssessByPalaceId: state.dismissedAssessByPalaceId.includes(
          palaceId,
        )
          ? state.dismissedAssessByPalaceId
          : [...state.dismissedAssessByPalaceId, palaceId],
      }));
    },

    clearAssessDismissalForPalace(palaceId) {
      set((state) => ({
        dismissedAssessByPalaceId: state.dismissedAssessByPalaceId.filter(
          (id) => id !== palaceId,
        ),
      }));
    },

    setFocusedAARId(id) {
      set({ focusedAARId: id });
    },

    async recordAnalyticsEvent(input) {
      return recordAnalytics(input);
    },

    async recordAnalyticsEvents(inputs) {
      await appendAnalyticsEvents(inputs.map(analyticsEventOf));
    },

    async openPalace(id: string) {
      await get().flushDraftSave();
      clearDraftTimer();
      let snap: PalaceSnapshot | null;
      try {
        snap = await repo.loadPalace(id);
      } catch (error) {
        reportError("Opening palace failed", error);
        return;
      }
      if (!snap) return;
      const sessionId = crypto.randomUUID();
      set({ analyticsSessionId: sessionId });
      const draft = loadPalaceDraft(id);
      if (draft) {
        get().hydrateFromSnapshot(draft.snapshot, {
          persistenceState: "draft",
          draftRestored: true,
          lastDraftSavedAt: draft.savedAt,
        });
      } else {
        get().hydrateFromSnapshot(snap, {
          persistenceState: "clean",
          draftRestored: false,
          lastDraftSavedAt: null,
        });
      }
      await recordAnalytics({
        eventType: "palace_opened",
        eventGroup: "palace",
        sessionId,
        palaceId: id,
        payload: {
          source: draft ? "draft" : "saved",
          nodeCount: (draft?.snapshot ?? snap).nodes.length,
          edgeCount: (draft?.snapshot ?? snap).edges.length,
          routeCount: (draft?.snapshot ?? snap).routes.length,
        },
      });
    },

    async reloadCurrentPalaceFromDisk() {
      const current = get().currentPalace;
      if (!current) return;
      clearDraftTimer();
      let snap: PalaceSnapshot | null;
      try {
        snap = await repo.loadPalace(current.id);
      } catch (error) {
        reportError(`Reloading palace "${current.name}" failed`, error);
        return;
      }
      if (!snap) {
        // Palace vanished (deleted externally): close it.
        set({
          currentPalace: null,
          nodes: [],
          edges: [],
          routes: [],
          loci: [],
          externalChangePending: null,
        });
        await get().loadPalaces();
        return;
      }
      // Disk is the accepted truth here, so the stale draft must go — otherwise
      // the next openPalace would resurrect it over the external edit.
      clearPalaceDraft(current.id);
      get().hydrateFromSnapshot(snap, {
        persistenceState: "clean",
        draftRestored: false,
        lastDraftSavedAt: null,
      });
      set((state) => ({
        canvasReloadKey: state.canvasReloadKey + 1,
        externalChangePending: null,
      }));
    },

    setExternalChangePending(pending) {
      set({ externalChangePending: pending });
    },

    async createPalace(name: string, atlasPath?: string | null) {
      await get().flushDraftSave();
      clearDraftTimer();
      let p: Palace;
      try {
        p = await repo.createPalace(
          name.trim() || "Untitled palace",
          atlasPath?.trim() || null,
        );
      } catch (error) {
        reportError(
          `Creating palace "${name.trim() || "Untitled palace"}" failed`,
          error,
        );
        return;
      }
      await recordAnalytics({
        eventType: "palace_created",
        eventGroup: "palace",
        palaceId: p.id,
        sessionId: null,
        payload: {
          name: p.name,
          atlasPath: p.atlasPath ?? null,
        },
      });
      await get().loadPalaces();
      await get().openPalace(p.id);
    },

    async saveCurrent() {
      clearDraftTimer();
      const snap = buildCurrentSnapshot();
      if (!snap) return false;
      const savedAt = new Date().toISOString();
      try {
        await repo.savePalace(snap);
      } catch (error) {
        // Persistence failed — keep the dirty state visible and tell the user
        // instead of leaving a silent unhandled rejection.
        reportError(`Saving palace "${snap.palace.name}" failed`, error);
        return false;
      }
      clearPalaceDraft(snap.palace.id);
      set((state) => ({
        currentPalace: snap.palace,
        palaces: mergePalaceIntoList(state.palaces, snap.palace),
        nodes: snap.nodes,
        edges: snap.edges,
        persistenceState: "clean",
        lastDraftSavedAt: null,
        lastCheckpointSavedAt: savedAt,
        draftRestored: false,
      }));
      await get().loadPalaces();
      await recordAnalytics({
        eventType: "palace_saved",
        eventGroup: "palace",
        palaceId: snap.palace.id,
        payload: {
          nodeCount: snap.nodes.length,
          edgeCount: snap.edges.length,
          routeCount: snap.routes.length,
        },
      });
      return true;
    },

    async flushDraftSave() {
      const shouldPersist = get().persistenceState === "dirty";
      clearDraftTimer();
      if (!shouldPersist) return;
      persistDraftNow();
    },

    queueDraftSave() {
      scheduleDraftSave();
    },

    setCurrentStore(storeJson) {
      const { currentPalace, palaces } = get();
      if (!currentPalace) return;
      const next = { ...currentPalace, storeJson };
      set({
        currentPalace: next,
        palaces: palaces.map((palace) => (palace.id === next.id ? { ...palace, storeJson } : palace)),
      });
      scheduleDraftSave();
    },

    setCurrentPalaceMeta(patch) {
      const { currentPalace, palaces } = get();
      if (!currentPalace) return;
      const nextPalace: Palace = {
        ...currentPalace,
        ...patch,
        name: patch.name?.trim() || currentPalace.name,
        alias:
          patch.alias === undefined
            ? (currentPalace.alias ?? null)
            : patch.alias?.trim() || null,
        atlasPath:
          patch.atlasPath === undefined
            ? (currentPalace.atlasPath ?? null)
            : patch.atlasPath?.trim() || null,
        emoji: patch.emoji === undefined ? (currentPalace.emoji ?? null) : normalizeGlyph(patch.emoji),
      };
      set({
        currentPalace: nextPalace,
        palaces: palaces.map((palace) =>
          palace.id === nextPalace.id ? { ...palace, ...nextPalace } : palace,
        ),
      });
      scheduleDraftSave();
    },

    setEditor(editorRef) {
      set({ editorRef });
      if (editorRef && get().persistenceState === "dirty") {
        scheduleDraftSave();
      }
    },
    setSelectedShapeId: (selectedShapeId) => set({ selectedShapeId }),
    setToolMode: (toolMode) =>
      set({ toolMode, connect: { fromShapeId: null } }),
    setAppMode: (appMode) =>
      set(
        appMode === "comprehend"
          ? { appMode, toolMode: "select", connect: { fromShapeId: null } }
          : { appMode, comprehendCruxNodeId: null },
      ),
    setComprehendCruxNodeId: (comprehendCruxNodeId) =>
      set({ comprehendCruxNodeId }),
    setFocusNodeId: (focusNodeId) => set({ focusNodeId, focusView: null }),
    encodeNode: (nodeId) =>
      set({
        appMode: "encode",
        comprehendCruxNodeId: null,
        focusNodeId: nodeId,
        focusView: null,
      }),
    setRoutePanelOpen: (routePanelOpen) => set({ routePanelOpen }),
    setAvailableTags: (availableTags) => set({ availableTags }),
    toggleActiveTag: (tag) =>
      set((s) => ({
        activeTags: s.activeTags.includes(tag)
          ? s.activeTags.filter((t) => t !== tag)
          : [...s.activeTags, tag],
      })),
    clearActiveTags: () => set({ activeTags: [] }),
    setConnectFrom: (fromShapeId) => set({ connect: { fromShapeId } }),
    setPendingCast: (pendingCast) => set({ pendingCast }),

    addRoute(name: string) {
      get().createRoute({ name });
    },

    createRoute(options = {}) {
      const { currentPalace, routes, walkOpen } = get();
      if (!currentPalace) return null;
      const route: MemoryRoute = {
        id: crypto.randomUUID(),
        palaceId: currentPalace.id,
        name: options.name?.trim()
          ? uniqueRouteName(options.name, routes)
          : nextRouteName(routes),
        color: nextRouteColor(routes),
      };
      set({ routes: [...routes, route], routePanelOpen: true });
      if (walkOpen) get().setWalkOpen(false);
      get().setWalkRoute(route.id);
      if (options.startBuilding) get().setRouteBuilding(true);
      scheduleDraftSave();
      void recordAnalytics({
        eventType: "route_created",
        eventGroup: "graph",
        palaceId: currentPalace.id,
        routeId: route.id,
        payload: {
          name: route.name,
        },
      });
      return route.id;
    },

    setRouteBuilding(on) {
      const state = get();
      if (!on) {
        if (state.toolMode === "route") set({ toolMode: "select" });
        return;
      }
      if (!state.currentPalace) return;
      if (state.walkOpen) state.setWalkOpen(false);
      const routeId = activeRouteIdOf(state);
      if (!routeId) {
        get().createRoute();
      } else if (!state.walkRouteId) {
        get().setWalkRoute(routeId);
      }
      set({
        toolMode: "route",
        routePanelOpen: true,
        connect: { fromShapeId: null },
      });
    },

    addStopsToActiveRoute(nodeIds, options) {
      const routeId = activeRouteIdOf(get());
      if (routeId) get().addStopsToRoute(routeId, nodeIds, options);
    },

    quickAddStop(routeId, cue, answer) {
      const { editorRef, currentPalace } = get();
      const title = answer.trim();
      if (!editorRef || !currentPalace || !title) return;
      const { nodeId } = createGeoMemoryNode(editorRef, currentPalace.id, pointBelowContent(editorRef), {
        title,
        // Selecting it would open the inspector and take the focus from the next card.
        select: false,
      });
      const stop = addCardStop(routeId, nodeId);
      if (stop && cue.trim()) get().updateLocusLabel(stop.id, cue.trim());
    },

    hidePicturePart(pictureShapeId) {
      const { editorRef, currentPalace, routePanelOpen } = get();
      const picture = editorRef?.getShape(pictureShapeId);
      const bounds = editorRef?.getShapePageBounds(pictureShapeId);
      if (!editorRef || !currentPalace || !picture || !bounds) return;
      editorRef.markHistoryStoppingPoint("hide picture part");
      const { shapeId, nodeId } = createGeoMemoryNode(
        editorRef,
        currentPalace.id,
        { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 },
        { title: "Part", size: { w: bounds.w * 0.25, h: bounds.h * 0.12 }, bare: true },
      );
      const part = picturePart(editorRef.store.allRecords(), nodeId);
      const others = [...(part?.boxes.keys() ?? [])].filter((id) => id !== nodeId);
      // Not exactly on top of the last one.
      const step = ((others.length % 6) * bounds.h) / 20;
      editorRef.nudgeShapes([shapeId], { x: step, y: step });

      let routeId = get().loci.find((locus) => others.includes(locus.nodeId))?.routeId ?? null;
      if (!routeId) {
        routeId = get().createRoute({ name: (picture.meta as MemoryPalaceMeta).mpTitle });
        // A new route opens the Routes tab; the part still has to be named in the Node tab.
        set({ routePanelOpen });
      }
      if (routeId) addCardStop(routeId, nodeId);
    },

    importCards(intoRouteId, cards) {
      const { editorRef, currentPalace } = get();
      if (!editorRef || !currentPalace || cards.length === 0) return false;
      // tldraw makes none of the shapes when they do not all fit, which would leave stops without nodes.
      if (editorRef.getCurrentPageShapeIds().size + cards.length > editorRef.options.maxShapesPerPage) return false;
      const routeId = intoRouteId ?? get().createRoute({ name: "Imported cards" });
      if (!routeId) return false;
      const centre = pointBelowContent(editorRef);
      const made = createImportedMemoryNodes(editorRef, currentPalace.id, [...cards], {
        start: { x: centre.x - 90, y: centre.y - 50 },
      });
      const cardOf = new Map(made.map(({ nodeId }, index) => [nodeId as string, cards[index]!]));
      const { loci } = appendStops(get().loci, routeId, [...cardOf.keys()]);
      const schedule = newCardSchedule();
      set({
        loci: loci.map((locus) => {
          const card = cardOf.get(locus.nodeId);
          return card ? { ...locus, ...schedule, ...card.stop, label: card.cue?.trim() ?? "" } : locus;
        }),
      });
      scheduleDraftSave();
      pushRouteNotice(`Added ${made.length} ${made.length === 1 ? "stop" : "stops"}`);
      // One event for the lot: a deck can hold hundreds of cards.
      void recordAnalytics({ eventType: "locus_added", eventGroup: "graph", routeId, payload: { source: "card_import", count: made.length } });

      // Their reviews elsewhere, as ratings of the new stops, a session a day as they were made.
      const importId = crypto.randomUUID();
      const routeName = get().routes.find((route) => route.id === routeId)?.name ?? null;
      const history = loci.flatMap((locus) =>
        (cardOf.get(locus.nodeId)?.history ?? []).map(({ at, rating, slot }) =>
          createAnalyticsEvent({
            eventType: "walk_recall_rated",
            eventGroup: "review",
            sessionId: `import:${importId}:${at.slice(0, 10)}`,
            palaceId: currentPalace.id,
            routeId,
            nodeId: locus.nodeId,
            createdAt: at,
            payload: {
              rating,
              ratingValue: RECALL_RATING_VALUES[rating],
              ratedAt: at,
              locusId: locus.id,
              routeName,
              nodeTitle: cardOf.get(locus.nodeId)!.title,
              slot,
              source: "anki",
            },
          }),
        ),
      );
      if (history.length > 0) {
        // The events point at the new stops' rows, so the palace is saved first.
        void get()
          .saveCurrent()
          .then((saved) => (saved ? appendAnalyticsEvents(history, false) : undefined))
          .catch((error) => reportError("The imported review history was not kept", error));
      }
      return true;
    },

    addStopsToRoute(routeId, nodeIds, options = {}) {
      const state = get();
      if (nodeIds.length === 0) return;
      if (!state.routes.some((route) => route.id === routeId)) return;
      const result = appendStops(state.loci, routeId, nodeIds, {
        viewFor: options.viewFor,
      });
      if (result.added.length > 0) {
        set({ loci: result.loci });
        scheduleDraftSave();
        for (const locus of result.added) {
          void recordAnalytics({
            eventType: "locus_added",
            eventGroup: "graph",
            routeId,
            nodeId: locus.nodeId,
            payload: {
              locusId: locus.id,
              orderIndex: locus.orderIndex,
              label: locus.label,
            },
          });
          if (options.viewFor) settleStopView(locus.id, locus.nodeId, options.viewFor);
        }
      }
      const titleOf = (nodeId: string) =>
        resolveNodeTitleForAnalytics(nodeId) || "This node";
      if (nodeIds.length === 1) {
        const skipped = result.skipped[0];
        pushRouteNotice(
          skipped
            ? `${titleOf(skipped.nodeId)} is already stop ${skipped.position}`
            : `Added ${titleOf(nodeIds[0]!)} as stop ${
                result.loci.filter((locus) => locus.routeId === routeId).length - 1
              }${result.added[0]?.view ? " with this view" : ""}`,
        );
        return;
      }
      const added = result.added.length;
      const skipped = result.skipped.length;
      pushRouteNotice(
        `Added ${added} ${added === 1 ? "stop" : "stops"}${
          skipped > 0 ? `, skipped ${skipped} already in this route` : ""
        }`,
      );
    },

    moveStop(locusId, toIndex) {
      const { loci } = get();
      const next = moveLocusTo(loci, locusId, toIndex);
      if (next === loci) return;
      set({ loci: next });
      scheduleDraftSave();
    },

    removeStop(locusId) {
      const { loci } = get();
      const { loci: next, removed } = removeLocus(loci, locusId);
      if (!removed) return;
      set({ loci: next, walkIndex: clampedWalkIndex(next) });
      scheduleDraftSave();
      const title =
        resolveNodeTitleForAnalytics(removed.locus.nodeId) || "Stop";
      pushRouteNotice(`Removed ${title} (stop ${removed.index})`, () =>
        restoreRemovedStops([removed]),
      );
    },

    setStopView(locusId, view) {
      const stop = get().loci.find((locus) => locus.id === locusId);
      if (!stop) return;
      const previous = stop.view ?? null;
      const apply = (next: StopView | null) => {
        set((state) => ({
          loci: state.loci.map((locus) =>
            locus.id === locusId ? withStopView(locus, next) : locus,
          ),
        }));
        scheduleDraftSave();
      };
      apply(view);
      const number =
        orderedLoci(
          get().loci.filter((locus) => locus.routeId === stop.routeId),
        ).findIndex((locus) => locus.id === locusId);
      const message = !view
        ? `Removed the saved view of stop ${number}`
        : previous
          ? `Replaced the view of stop ${number}`
          : `Saved the view for stop ${number}`;
      pushRouteNotice(message, () => {
        if (get().loci.some((locus) => locus.id === locusId)) apply(previous);
      });
    },

    setSaveStopViews(saveStopViews) {
      set({ saveStopViews });
      persistSaveStopViews(saveStopViews);
    },

    focusStop(locusId) {
      const stop = get().loci.find((locus) => locus.id === locusId);
      if (stop) set({ focusNodeId: stop.nodeId, focusView: stop.view ?? null });
    },

    undoRouteChange() {
      const undo = pendingRouteUndo;
      pendingRouteUndo = null;
      set({ routeNotice: null });
      undo?.();
    },

    showRouteNotice(message) {
      pushRouteNotice(message);
    },

    dismissRouteNotice() {
      pendingRouteUndo = null;
      set({ routeNotice: null });
    },

    setRouteColor(routeId, color) {
      set((state) => ({
        routes: state.routes.map((route) =>
          route.id === routeId ? { ...route, color } : route,
        ),
      }));
      scheduleDraftSave();
    },

    setRouteHidden(routeId, hidden) {
      set((state) => ({
        routes: state.routes.map((route) =>
          route.id === routeId ? { ...route, hidden } : route,
        ),
      }));
      scheduleDraftSave();
    },

    setRouteDirection(routeId, direction) {
      set((state) => ({
        routes: state.routes.map((route) =>
          route.id === routeId ? { ...route, direction } : route,
        ),
      }));
      scheduleDraftSave();
    },

    setRouteInReview(routeId, inReview) {
      set((state) => ({
        routes: state.routes.map((route) =>
          route.id === routeId
            ? { ...route, inReview: inReview ? undefined : false }
            : route,
        ),
      }));
      scheduleDraftSave();
    },

    setRouteBothWays(routeId, bothWays) {
      set((state) => ({
        loci: state.loci.map((locus) =>
          locus.routeId === routeId ? { ...locus, bothWays: bothWays || undefined } : locus,
        ),
      }));
      scheduleDraftSave();
    },

    setRouteNotes(routeId, notes) {
      const trimmed = notes.trim();
      set((state) => ({
        routes: state.routes.map((route) =>
          route.id === routeId
            ? { ...route, notes: trimmed ? notes : undefined }
            : route,
        ),
      }));
      scheduleDraftSave();
    },

    setStopSection(locusId, section) {
      const name = section?.trim() || null;
      set((state) => ({
        loci: state.loci.map((locus) =>
          locus.id === locusId ? { ...locus, section: name } : locus,
        ),
      }));
      scheduleDraftSave();
    },

    moveRouteTo(routeId, toIndex) {
      const { routes } = get();
      const from = routes.findIndex((route) => route.id === routeId);
      if (from === -1) return;
      const to = Math.max(0, Math.min(routes.length - 1, Math.round(toIndex)));
      if (from === to) return;
      const next = [...routes];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved!);
      set({ routes: next });
      scheduleDraftSave();
    },

    detachStopsForNodes(nodeIds) {
      const { loci } = get();
      const { loci: next, detached } = detachLociForNodes(
        loci,
        new Set(nodeIds),
      );
      if (detached.length === 0) return;
      for (const entry of detached) {
        const list = detachedStopsByNode.get(entry.locus.nodeId) ?? [];
        list.push(entry);
        detachedStopsByNode.set(entry.locus.nodeId, list);
      }
      set({ loci: next, walkIndex: clampedWalkIndex(next) });
      scheduleDraftSave();
    },

    reattachStopsForNodes(nodeIds) {
      const entries = nodeIds.flatMap(
        (nodeId) => detachedStopsByNode.get(nodeId) ?? [],
      );
      for (const nodeId of nodeIds) detachedStopsByNode.delete(nodeId);
      if (entries.length > 0) restoreRemovedStops(entries);
    },

    addLocusForSelectedRoute(nodeId: string, label = "") {
      const { walkRouteId, loci, routes } = get();
      const routeId = walkRouteId ?? routes[0]?.id;
      if (!routeId) return;
      const max = loci
        .filter((l) => l.routeId === routeId)
        .reduce((m, l) => Math.max(m, l.orderIndex), -1);
      const schedule = defaultLocusSchedule();
      const l: Locus = {
        id: crypto.randomUUID(),
        routeId,
        nodeId,
        orderIndex: max + 1,
        label,
        ...schedule,
      };
      set({ loci: [...loci, l] });
      scheduleDraftSave();
      void recordAnalytics({
        eventType: "locus_added",
        eventGroup: "graph",
        routeId,
        nodeId,
        payload: {
          locusId: l.id,
          orderIndex: l.orderIndex,
          label: l.label,
        },
      });
    },

    updateRouteName(routeId: string, name: string) {
      const { routes } = get();
      // Route names are identities in the DSL and MCP, so a clash gets a numeric suffix.
      const trimmedName = uniqueRouteName(name, routes, routeId);
      set({
        routes: routes.map((route) =>
          route.id === routeId ? { ...route, name: trimmedName } : route,
        ),
      });
      scheduleDraftSave();
    },

    updateLocusLabel(locusId: string, label: string) {
      const { loci } = get();
      const previous = loci.find((locus) => locus.id === locusId);
      set({
        loci: loci.map((l) => (l.id === locusId ? { ...l, label } : l)),
      });
      scheduleDraftSave();
      if (previous && previous.label !== label) {
        void recordAnalytics({
          eventType: "locus_updated",
          eventGroup: "graph",
          routeId: previous.routeId,
          nodeId: previous.nodeId,
          payload: {
            locusId,
            fromLabel: previous.label,
            toLabel: label,
            orderIndex: previous.orderIndex,
          },
        });
      }
    },

    moveLocus(locusId, direction) {
      const { loci } = get();
      set({ loci: normalizeLoci(moveRouteLocus(loci, locusId, direction)) });
      scheduleDraftSave();
    },

    async deletePalace(id: string) {
      const state = get();
      await state.flushDraftSave();
      clearDraftTimer();
      clearPalaceDraft(id);
      await repo.softDeletePalace(id);
      const wasCurrent = state.currentPalace?.id === id;
      if (wasCurrent) {
        set({
          currentPalace: null,
          nodes: [],
          edges: [],
          routes: [],
          loci: [],
          editorRef: null,
          selectedShapeId: null,
          routePanelOpen: false,
          walkOpen: false,
          walkRouteId: null,
          walkIndex: 0,
          walkSessionId: null,
          walkAnswerRevealed: !state.walkRecallMode,
          walkStepRated: false,
          walkRatingCounts: { ...EMPTY_WALK_RATINGS },
          walkSummary: null,
          walkMissPrompt: null,
          walkMissNotice: null,
          walkStepEnteredAt: null,
          walkRevealedAt: null,
          walkRevealLatencyMs: null,
          persistenceState: "clean",
          lastDraftSavedAt: null,
          lastCheckpointSavedAt: null,
          draftRestored: false,
        });
      }
      await get().loadPalaces();
      await recordAnalytics({
        eventType: "palace_deleted",
        eventGroup: "palace",
        palaceId: id,
        payload: {
          source: "trash",
          retentionDays: 30,
        },
      });
    },

    async restorePalace(id: string) {
      await repo.restorePalace(id);
      await get().loadPalaces();
      await recordAnalytics({
        eventType: "palace_restored",
        eventGroup: "palace",
        palaceId: id,
        payload: {
          source: "trash",
        },
      });
    },

    async purgePalace(id: string) {
      clearPalaceDraft(id);
      await repo.purgePalace(id);
      await get().loadPalaces();
    },

    deleteLocus(locusId) {
      const { loci, routes, walkRouteId, walkIndex } = get();
      const nextLoci = normalizeLoci(deleteRouteLocus(loci, locusId));
      const effectiveRouteId = walkRouteId ?? routes[0]?.id ?? null;
      const nextRouteLength = effectiveRouteId
        ? nextLoci.filter((locus) => locus.routeId === effectiveRouteId).length
        : 0;
      set({
        loci: nextLoci,
        walkIndex: clampWalkIndex(walkIndex, nextRouteLength),
      });
      scheduleDraftSave();
    },

    reassignLocusRoute(locusId, routeId) {
      const { loci, routes, walkRouteId, walkIndex } = get();
      const nextLoci = normalizeLoci(
        reassignRouteLocus(loci, locusId, routeId),
      );
      const effectiveRouteId = walkRouteId ?? routes[0]?.id ?? null;
      const nextRouteLength = effectiveRouteId
        ? nextLoci.filter((locus) => locus.routeId === effectiveRouteId).length
        : 0;
      set({
        loci: nextLoci,
        walkIndex: clampWalkIndex(walkIndex, nextRouteLength),
      });
      scheduleDraftSave();
    },

    moveRoute(routeId, direction) {
      const { routes } = get();
      const idx = routes.findIndex((r) => r.id === routeId);
      if (idx === -1) return;
      const swapIdx = direction === "up" ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= routes.length) return;
      const next = [...routes];
      [next[idx], next[swapIdx]] = [next[swapIdx]!, next[idx]!];
      set({ routes: next });
      scheduleDraftSave();
    },

    deleteRoute(routeId) {
      const { routes, loci, walkRouteId, walkOpen, toolMode } = get();
      const index = routes.findIndex((r) => r.id === routeId);
      if (index === -1) return;
      const nextRoutes = routes.filter((r) => r.id !== routeId);
      const nextLoci = normalizeLoci(loci.filter((l) => l.routeId !== routeId));
      const deletingActive = (walkRouteId ?? routes[0]?.id) === routeId;
      if (deletingActive && walkOpen) get().setWalkOpen(false);
      // The neighbour that slides into the deleted route's place becomes active.
      const neighbour = nextRoutes[Math.min(index, nextRoutes.length - 1)] ?? null;
      set({
        routes: nextRoutes,
        loci: nextLoci,
        walkRouteId: deletingActive ? (neighbour?.id ?? null) : walkRouteId,
        walkIndex: deletingActive ? 0 : get().walkIndex,
        toolMode: toolMode === "route" && deletingActive ? "select" : toolMode,
      });
      scheduleDraftSave();
    },

    replaceRoutesAndLoci(routes, loci) {
      const {
        currentPalace,
        routes: prevRoutes,
        loci: prevLoci,
        walkRouteId,
        walkOpen,
      } = get();
      const normalizedLoci = normalizeLoci(loci);
      const keepActive =
        walkRouteId !== null && routes.some((route) => route.id === walkRouteId);
      const stopSequence = (list: Locus[], routeId: string) =>
        JSON.stringify(
          orderedLoci(list.filter((locus) => locus.routeId === routeId)).map(
            (locus) => locus.nodeId,
          ),
        );
      // A DSL apply rewrites every route; a walk whose stops did not change keeps going.
      const walkUnaffected =
        walkOpen &&
        keepActive &&
        stopSequence(prevLoci, walkRouteId) ===
          stopSequence(normalizedLoci, walkRouteId);
      if (walkUnaffected) {
        set({ routes, loci: normalizedLoci });
      } else {
        set({
          routes,
          loci: normalizedLoci,
          walkRouteId: keepActive ? walkRouteId : (routes[0]?.id ?? null),
          walkIndex: 0,
          walkOpen: false,
          walkSessionId: null,
          walkAnswerRevealed: !get().walkRecallMode,
          walkStepRated: false,
          walkRatingCounts: { ...EMPTY_WALK_RATINGS },
          walkSummary: null,
          walkMissPrompt: null,
          walkMissNotice: null,
          walkStepEnteredAt: null,
          walkRevealedAt: null,
          walkRevealLatencyMs: null,
        });
      }
      scheduleDraftSave();
      if (!currentPalace) return;
      const previousRoutesById = new Map(
        prevRoutes.map((route) => [route.id, route]),
      );
      const previousLociById = new Map(
        prevLoci.map((locus) => [locus.id, locus]),
      );
      const events: AnalyticsEvent[] = [];

      for (const route of routes) {
        if (previousRoutesById.has(route.id)) continue;
        events.push(
          createAnalyticsEvent({
            eventType: "route_created",
            eventGroup: "graph",
            sessionId: get().analyticsSessionId,
            palaceId: currentPalace.id,
            routeId: route.id,
            payload: { name: route.name },
          }),
        );
      }

      for (const locus of normalizedLoci) {
        const previous = previousLociById.get(locus.id);
        if (!previous) {
          events.push(
            createAnalyticsEvent({
              eventType: "locus_added",
              eventGroup: "graph",
              sessionId: get().analyticsSessionId,
              palaceId: currentPalace.id,
              routeId: locus.routeId,
              nodeId: locus.nodeId,
              payload: {
                locusId: locus.id,
                orderIndex: locus.orderIndex,
                label: locus.label,
              },
            }),
          );
          continue;
        }
        if (
          previous.label === locus.label &&
          previous.orderIndex === locus.orderIndex &&
          previous.routeId === locus.routeId &&
          previous.nodeId === locus.nodeId
        ) {
          continue;
        }
        events.push(
          createAnalyticsEvent({
            eventType: "locus_updated",
            eventGroup: "graph",
            sessionId: get().analyticsSessionId,
            palaceId: currentPalace.id,
            routeId: locus.routeId,
            nodeId: locus.nodeId,
            payload: {
              locusId: locus.id,
              previousRouteId: previous.routeId,
              previousNodeId: previous.nodeId,
              previousOrderIndex: previous.orderIndex,
              previousLabel: previous.label,
              nextOrderIndex: locus.orderIndex,
              nextLabel: locus.label,
            },
          }),
        );
      }

      void appendAnalyticsEvents(events);
    },

    selectWalkSlot(slot) {
      set({ walkSlot: slot === undefined ? currentWalkSlot() : slot });
    },

    setWalkRoute(walkRouteId) {
      const state = get();
      const wasOpen = state.walkOpen;
      const previousContext = getWalkContext();
      const previousWalkSessionId = state.walkSessionId;
      const nextWalkSessionId =
        wasOpen && walkRouteId ? crypto.randomUUID() : null;
      const walkDirection =
        wasOpen && walkRouteId ? startWalkDirection(walkRouteId) : "forward";
      set((state) => ({
        walkRouteId,
        walkIndex: 0,
        walkDirection,
        walkSessionId: nextWalkSessionId,
        walkAnswerRevealed: !state.walkRecallMode,
        walkStepRated: false,
        walkRatingCounts: { ...EMPTY_WALK_RATINGS },
        walkSummary: null,
        walkMissPrompt: null,
        walkMissNotice: null,
        walkStepEnteredAt: null,
        walkRevealedAt: null,
        walkRevealLatencyMs: null,
      }));
      if (!wasOpen || !walkRouteId) return;
      if (previousContext.routeId && previousWalkSessionId) {
        void recordAnalytics({
          eventType: "walk_closed",
          eventGroup: "review",
          sessionId: previousWalkSessionId,
          routeId: previousContext.routeId,
          nodeId: previousContext.nodeId,
          payload: {
            stepIndex: previousContext.stepIndex,
            routeLength: previousContext.count,
            routeName: previousContext.routeName,
            nodeTitle: resolveNodeTitleForAnalytics(previousContext.nodeId),
          },
        });
      }
      const context = getWalkContext();
      if (context.routeId) {
        void recordAnalytics({
          eventType: "walk_started",
          eventGroup: "review",
          sessionId: nextWalkSessionId,
          routeId: context.routeId,
          nodeId: context.nodeId,
          payload: {
            source: "route_change",
            routeLength: context.count,
            routeName: context.routeName,
            nodeTitle: resolveNodeTitleForAnalytics(context.nodeId),
          },
        });
      }
      noteWalkStepEntered("route_change");
    },
    setWalkOpen(walkOpen) {
      const state = get();
      const wasOpen = state.walkOpen;
      const previousContext = getWalkContext();
      const nextWalkSessionId =
        walkOpen && !wasOpen
          ? crypto.randomUUID()
          : walkOpen
            ? state.walkSessionId
            : null;
      const starting = walkOpen && !wasOpen;
      set({
        walkOpen,
        walkIndex: starting ? 0 : state.walkIndex,
        walkDirection: starting
          ? startWalkDirection(activeRouteIdOf(state))
          : state.walkDirection,
        walkSessionId: nextWalkSessionId,
        walkAnswerRevealed: walkOpen ? !state.walkRecallMode : false,
        walkStepRated: false,
        walkRatingCounts:
          walkOpen && !wasOpen
            ? { ...EMPTY_WALK_RATINGS }
            : state.walkRatingCounts,
        walkSummary: walkOpen && !wasOpen ? null : state.walkSummary,
        // A walk that starts or is put away leaves no question about an earlier miss.
        walkMissPrompt: walkOpen === wasOpen ? state.walkMissPrompt : null,
        walkMissNotice: walkOpen === wasOpen ? state.walkMissNotice : null,
        walkQuitPrompt: starting ? null : state.walkQuitPrompt,
        walkStepEnteredAt: walkOpen ? state.walkStepEnteredAt : null,
        walkRevealedAt: null,
        walkRevealLatencyMs: null,
      });

      if (!walkOpen) {
        if (wasOpen && previousContext.routeId) {
          const ratedCount = Object.values(state.walkRatingCounts).reduce((total, count) => total + count, 0);
          void recordAnalytics({
            eventType: "walk_closed",
            eventGroup: "review",
            sessionId: state.walkSessionId,
            routeId: previousContext.routeId,
            nodeId: previousContext.nodeId,
            payload: {
              stepIndex: previousContext.stepIndex,
              routeLength: previousContext.count,
              routeName: previousContext.routeName,
              nodeTitle: resolveNodeTitleForAnalytics(previousContext.nodeId),
              ratedCount,
            },
          });
          set({
            walkQuitPrompt: {
              sessionId: state.walkSessionId,
              palaceId: previousContext.palaceId,
              routeId: previousContext.routeId,
              routeName: previousContext.routeName,
              stepIndex: previousContext.stepIndex,
              routeLength: previousContext.count,
              ratedCount,
            },
          });
        }
        set({
          walkStepEnteredAt: null,
          walkRevealedAt: null,
          walkRevealLatencyMs: null,
          walkStepRated: false,
          walkRatingCounts: { ...EMPTY_WALK_RATINGS },
        });
        return;
      }

      if (!wasOpen) {
        const context = getWalkContext();
        if (context.routeId) {
          void recordAnalytics({
            eventType: "walk_started",
            eventGroup: "review",
            sessionId: nextWalkSessionId,
            routeId: context.routeId,
            nodeId: context.nodeId,
            payload: {
              source: "toggle",
              routeLength: context.count,
              routeName: context.routeName,
              nodeTitle: resolveNodeTitleForAnalytics(context.nodeId),
            },
          });
        }
        noteWalkStepEntered("open");
      }
    },

    setWalkRecallMode(walkRecallMode) {
      const enteredAt = new Date().toISOString();
      set({
        walkRecallMode,
        walkAnswerRevealed: !walkRecallMode,
        walkStepRated: false,
        walkStepEnteredAt: get().walkOpen ? enteredAt : null,
        walkRevealedAt: null,
        walkRevealLatencyMs: null,
      });
    },

    setWalkCueOnly(walkCueOnly) {
      set({ walkCueOnly });
    },

    setReviewLimits(limits) {
      const reviewLimits = normalizeReviewLimits({ ...get().reviewLimits, ...limits });
      set({ reviewLimits });
      if (typeof window !== "undefined") {
        window.localStorage.setItem(REVIEW_LIMITS_STORAGE_KEY, JSON.stringify(reviewLimits));
      }
    },

    setDailyReviewGoal(goal) {
      const normalized = Math.max(
        1,
        Math.min(200, Math.round(goal || DEFAULT_DAILY_REVIEW_GOAL)),
      );
      set({ dailyReviewGoal: normalized });
      if (typeof window !== "undefined") {
        window.localStorage.setItem(
          DAILY_REVIEW_GOAL_STORAGE_KEY,
          String(normalized),
        );
      }
    },

    setGlyphNotice(glyphNotice) {
      set({ glyphNotice });
    },

    setAtlasLevelLabels(labels) {
      const next = labels.length > 0 ? labels : [...DEFAULT_ATLAS_LEVEL_LABELS];
      set({ atlasLevelLabels: next });
      saveAtlasLevelLabels(next);
    },

    addAtlasGroup(path) {
      const normalized = composeAtlasPath(splitAtlasPath(path));
      if (!normalized || get().atlasGroups.includes(normalized)) return;
      const next = [...get().atlasGroups, normalized];
      set({ atlasGroups: next });
      saveAtlasGroups(next);
    },

    removeAtlasGroup(path) {
      const normalized = composeAtlasPath(splitAtlasPath(path));
      const next = get().atlasGroups.filter(
        (group) => group !== normalized && !group.startsWith(`${normalized}/`),
      );
      if (next.length === get().atlasGroups.length) return;
      set({ atlasGroups: next });
      saveAtlasGroups(next);
    },

    async movePalaceToGroup(palaceId, groupPath) {
      const palace = get().palaces.find((entry) => entry.id === palaceId);
      if (!palace) return;
      const from = composeAtlasPath(splitAtlasPath(palace.atlasPath));
      const to = composeAtlasPath(splitAtlasPath(groupPath));
      if (from === to) return;
      // Like a file tree, the group a palace leaves does not vanish with it.
      if (from) get().addAtlasGroup(from);
      await movePalacesTo([{ palaceId, atlasPath: to }]);
    },

    async moveAtlasGroup(fromPath, toParentPath) {
      const from = composeAtlasPath(splitAtlasPath(fromPath));
      const parent = composeAtlasPath(splitAtlasPath(toParentPath));
      const segments = splitAtlasPath(from);
      const name = segments[segments.length - 1];
      if (!name) return;
      // A group cannot move into itself or one of its own subgroups.
      if (`${parent}/`.startsWith(`${from}/`)) return;
      const to = composeAtlasPath([parent, name]);
      if (to === from) return;

      const inside = (path: string) =>
        path === from || path.startsWith(`${from}/`);
      const repath = (path: string) => `${to}${path.slice(from.length)}`;
      const oldParent = composeAtlasPath(segments.slice(0, -1));
      const groups = get().atlasGroups.map((group) =>
        inside(group) ? repath(group) : group,
      );
      if (oldParent) groups.push(oldParent);
      const nextGroups = [...new Set(groups)];
      // A paused deck stays paused under its new path.
      const nextPaused = get().pausedDecks.map((deck) =>
        deck && inside(deck) ? repath(deck) : deck,
      );
      // So do a deck's limits.
      const nextLimits = Object.fromEntries(
        Object.entries(get().deckLimits).map(([deck, limits]) => [deck && inside(deck) ? repath(deck) : deck, limits]),
      );
      set({ atlasGroups: nextGroups, pausedDecks: nextPaused, deckLimits: nextLimits });
      saveAtlasGroups(nextGroups);
      savePausedDecks(nextPaused);
      saveDeckLimits(nextLimits);

      const moves = get().palaces.flatMap((palace) => {
        const path = composeAtlasPath(splitAtlasPath(palace.atlasPath));
        return inside(path)
          ? [{ palaceId: palace.id, atlasPath: repath(path) }]
          : [];
      });
      await movePalacesTo(moves);
    },

    setDeckPaused(path, paused) {
      const deck = composeAtlasPath(splitAtlasPath(path));
      const current = get().pausedDecks;
      if (current.includes(deck) === paused) return;
      const next = paused
        ? [...current, deck]
        : current.filter((entry) => entry !== deck);
      set({ pausedDecks: next });
      savePausedDecks(next);
    },

    setDeckLimit(path, limits) {
      const deck = composeAtlasPath(splitAtlasPath(path));
      const next = Object.fromEntries(Object.entries(get().deckLimits).filter(([entry]) => entry !== deck));
      if (limits) next[deck] = normalizeReviewLimits(limits);
      set({ deckLimits: next });
      saveDeckLimits(next);
    },

    async rescheduleStops(targets, nextReviewAt) {
      // A stop's NEDF cards with a schedule of their own move with it; the
      // others already follow the stop's schedule.
      const moveCards = (slotSchedules: Locus["slotSchedules"]) =>
        slotSchedules &&
        (Object.fromEntries(
          Object.entries(slotSchedules).map(([slot, schedule]) => [
            slot,
            schedule && { ...schedule, nextReviewAt },
          ]),
        ) as Locus["slotSchedules"]);
      await editStops(
        targets,
        (locus) => ({
          ...locus,
          nextReviewAt,
          ...(locus.slotSchedules
            ? { slotSchedules: moveCards(locus.slotSchedules) }
            : {}),
        }),
        "Setting the review time failed",
      );
    },

    async holdStops(targets, hold) {
      await editStops(targets, (locus) => ({ ...locus, ...hold }), "Changing the stop failed");
    },

    async rateDueStop({ palaceId, routeId, routeName, nodeId, nodeTitle, locusId, slot }, rating, { sessionId, ...timing }) {
      const ratedAt = new Date().toISOString();
      const fsrs = loadFsrs();
      let rated: { before: Locus; after: Locus } | null = null;
      const saved = await editStops(
        [{ palaceId, locusIds: [locusId] }],
        (before) => {
          const after = rateStopCard(before, slot, rating, ratedAt, fsrs);
          rated ??= { before, after };
          return after;
        },
        "Saving the rating failed",
      );
      if (!saved || !rated) return null;
      void recordAnalytics({
        eventType: "walk_recall_rated",
        eventGroup: "review",
        sessionId,
        palaceId,
        routeId,
        nodeId,
        payload: {
          rating,
          ratingValue: RECALL_RATING_VALUES[rating],
          ratedAt,
          locusId,
          routeName,
          nodeTitle,
          slot,
          ...timing,
          energy: currentEnergy(get().walkEnergy, ratedAt),
        },
      });
      return rated;
    },

    async undoDueRating({ palaceId, routeId, routeName, nodeId, locusId, slot }, before, rating, sessionId) {
      const saved = await editStops(
        [{ palaceId, locusIds: [locusId] }],
        // Only the schedule goes back: a label or view edited since the rating is kept.
        (locus) => ({ ...locus, ...reviewStateOf(before) }),
        "Taking the rating back failed",
      );
      if (!saved) return false;
      void recordAnalytics({
        eventType: "walk_rating_undone",
        eventGroup: "review",
        sessionId,
        palaceId,
        routeId,
        nodeId,
        payload: { rating, locusId, routeName, slot },
      });
      return true;
    },

    dismissWalkSummary() {
      set({ walkSummary: null, walkMissPrompt: null, walkMissNotice: null });
    },

    revealWalkAnswer() {
      const context = getWalkContext();
      const enteredAt = get().walkStepEnteredAt;
      const now = Date.now();
      const timeToRevealMs = safeElapsedMs(enteredAt, now);
      set((state) => {
        const sameWalk = state.walkRevealedSessionId === state.walkSessionId;
        const earlier = sameWalk ? state.walkRevealedNodeIds : [];
        return {
          walkAnswerRevealed: true,
          walkRevealedAt: new Date(now).toISOString(),
          walkRevealLatencyMs: timeToRevealMs,
          walkRevealedNodeIds:
            context.nodeId && !earlier.includes(context.nodeId) ? [...earlier, context.nodeId] : earlier,
          walkRevealedSessionId: state.walkSessionId,
        };
      });
      if (!context.routeId || !context.nodeId) return;
      void recordAnalytics({
        eventType: "walk_answer_revealed",
        eventGroup: "review",
        sessionId: get().walkSessionId,
        routeId: context.routeId,
        nodeId: context.nodeId,
        payload: {
          stepIndex: context.stepIndex,
          routeLength: context.count,
          locusId: context.locus?.id ?? null,
          routeName: context.routeName,
          nodeTitle: resolveNodeTitleForAnalytics(context.nodeId),
          timeToRevealMs,
        },
      });
    },

    undoWalkRating() {
      const { walkUndo: undo, walkOpen, walkSessionId, loci, routes } = get();
      if (!undo || !walkOpen || undo.sessionId !== walkSessionId) return;
      const list = walkOrderedLoci(
        loci.filter((locus) => locus.routeId === undo.locus.routeId),
        get().walkDirection,
      );
      const index = list.findIndex((locus) => locus.id === undo.locus.id);
      if (index < 0) return;
      set((state) => ({
        // Only the schedule goes back: a label or view edited since the rating is kept.
        loci: state.loci.map((locus) =>
          locus.id === undo.locus.id ? { ...locus, ...reviewStateOf(undo.locus) } : locus,
        ),
        walkIndex: index,
        walkStepRated: false,
        walkAnswerRevealed: true,
        walkRatingCounts: {
          ...state.walkRatingCounts,
          [undo.rating]: Math.max(0, state.walkRatingCounts[undo.rating] - 1),
        },
        // An Again asked why it missed; that question goes with the rating.
        walkMissPrompt: undo.rating === "again" && !undo.hadMissPrompt ? null : state.walkMissPrompt,
        walkUndo: null,
      }));
      scheduleDraftSave();
      // shortcut: the undone rating stays in the analytics log and its counts; this event says so.
      // Filter it out in the readers of walk_recall_rated if undo is used enough to skew them.
      void recordAnalytics({
        eventType: "walk_rating_undone",
        eventGroup: "review",
        sessionId: walkSessionId,
        routeId: undo.locus.routeId,
        nodeId: undo.locus.nodeId,
        payload: {
          rating: undo.rating,
          locusId: undo.locus.id,
          routeName: routes.find((route) => route.id === undo.locus.routeId)?.name ?? null,
        },
      });
    },

    rateWalkRecall(rating) {
      const context = getWalkContext();
      if (!context.routeId || !context.nodeId) return;
      if (get().walkRecallMode && !get().walkAnswerRevealed) return;
      const enteredAt = get().walkStepEnteredAt;
      const revealedAt = get().walkRevealedAt;
      const revealLatencyMs = get().walkRevealLatencyMs;
      const now = Date.now();
      const timeToRevealMs = revealLatencyMs ?? safeElapsedMs(enteredAt, now);
      const timeFromRevealToRatingMs = safeElapsedMs(revealedAt, now);
      const ratedAt = new Date(now).toISOString();
      const currentRatings = get().walkRatingCounts;
      const updatedRatings: WalkRatingCounts = {
        ...currentRatings,
        [rating]: currentRatings[rating] + 1,
      };
      const isLastStep =
        context.count > 0 && context.stepIndex >= context.count - 1;
      // Read before the update below: rating the last step clears walkSessionId.
      const sessionId = get().walkSessionId;
      const slot = get().walkSlot;
      const palaceId = get().currentPalace?.id ?? null;
      // An Again asks why it missed; the question stays about this stop after the walk moves on.
      const missPrompt: WalkMissPrompt | null =
        rating === "again" && palaceId
          ? {
              palaceId,
              routeId: context.routeId,
              locusId: context.locus?.id ?? null,
              nodeId: context.nodeId,
              nodeTitle: resolveNodeTitleForAnalytics(context.nodeId) ?? "Untitled node",
              slot,
              sessionId,
              ratedAt,
            }
          : null;

      const fsrs = loadFsrs();
      set((state) => {
        const nextLoci = state.loci.map((locus) => {
          if (locus.id !== context.locus?.id) return locus;
          return rateStopCard(locus, slot, rating, ratedAt, fsrs);
        });
        const routeNextReviewAt =
          nextLoci
            .filter((locus) => locus.routeId === context.routeId)
            .map((locus) => stopNextReviewAt(locus, cardNodeOfNode(locus.nodeId), ratedAt))
            .sort()[0] ?? null;
        return {
          loci: nextLoci,
          walkStepEnteredAt: ratedAt,
          walkRevealedAt: revealedAt,
          walkRevealLatencyMs: revealLatencyMs,
          walkStepRated: true,
          walkRatingCounts: updatedRatings,
          // The last step ends the walk with its summary, which an undo would have to unpick.
          walkUndo:
            isLastStep || !context.locus
              ? null
              : { sessionId, locus: context.locus, rating, hadMissPrompt: state.walkMissPrompt !== null },
          walkMissPrompt: missPrompt ?? state.walkMissPrompt,
          walkMissNotice: missPrompt ? null : state.walkMissNotice,
          walkOpen: isLastStep ? false : state.walkOpen,
          walkSessionId: isLastStep ? null : state.walkSessionId,
          walkSummary: isLastStep
            ? {
                sessionId: state.walkSessionId,
                routeId: context.routeId,
                routeName: context.routeName ?? "Route",
                reviewedCount: context.count,
                ratings: updatedRatings,
                completedAt: ratedAt,
                nextReviewAt: routeNextReviewAt,
              }
            : state.walkSummary,
        };
      });
      scheduleDraftSave();
      void recordAnalytics({
        eventType: "walk_recall_rated",
        eventGroup: "review",
        sessionId,
        routeId: context.routeId,
        nodeId: context.nodeId,
        payload: {
          rating,
          ratingValue: RECALL_RATING_VALUES[rating],
          ratedAt,
          stepIndex: context.stepIndex,
          routeLength: context.count,
          locusId: context.locus?.id ?? null,
          routeName: context.routeName,
          nodeTitle: resolveNodeTitleForAnalytics(context.nodeId),
          slot,
          timeToRevealMs,
          timeFromRevealToRatingMs,
          energy: currentEnergy(get().walkEnergy, ratedAt),
        },
      });
      if (isLastStep) {
        void recordAnalytics({
          eventType: "walk_closed",
          eventGroup: "review",
          sessionId: get().walkSummary?.sessionId ?? null,
          routeId: context.routeId,
          nodeId: context.nodeId,
          payload: {
            source: "completed",
            stepIndex: context.stepIndex,
            routeLength: context.count,
            routeName: context.routeName,
            nodeTitle: resolveNodeTitleForAnalytics(context.nodeId),
          },
        });
        void recordAnalytics({
          eventType: "walk_completed",
          eventGroup: "review",
          sessionId: get().walkSummary?.sessionId ?? null,
          routeId: context.routeId,
          nodeId: context.nodeId,
          payload: {
            routeName: context.routeName,
            reviewedCount: context.count,
            ratings: updatedRatings,
            completedAt: ratedAt,
          },
        });
        return;
      }
      get().walkNext();
    },

    async explainWalkMiss(cause, confusedWithNodeId) {
      const prompt = get().walkMissPrompt;
      if (!prompt) return;
      const otherId = cause === "confusion" ? (confusedWithNodeId ?? null) : null;
      if (cause === "confusion" && (!otherId || otherId === prompt.nodeId)) return;
      set({ walkMissPrompt: null, walkMissNotice: null });
      if (get().currentPalace?.id !== prompt.palaceId) return;
      const otherTitle = otherId ? (resolveNodeTitleForAnalytics(otherId) ?? "Untitled node") : null;
      // Whether the pair was logged before is read before this one is recorded.
      if (otherId && !get().analyticsLoaded) await get().loadAnalyticsEvents();
      const loggedBefore = otherId ? hasLoggedConfusion(get().analyticsEvents, prompt.nodeId, otherId) : false;
      void recordAnalytics({
        eventType: "recall_miss_explained",
        eventGroup: "review",
        sessionId: prompt.sessionId,
        palaceId: prompt.palaceId,
        routeId: prompt.routeId,
        nodeId: prompt.nodeId,
        payload: {
          cause,
          confusedWithNodeId: otherId,
          confusedWithTitle: otherTitle,
          locusId: prompt.locusId,
          slot: prompt.slot,
          nodeTitle: prompt.nodeTitle,
          ratedAt: prompt.ratedAt,
        },
      });
      if (!otherId || !otherTitle) return;

      const pulled = pullDistinguishersForward(get().loci, get().routes, cardNodeOfNode, [prompt.nodeId, otherId], prompt.ratedAt);
      if (pulled.pulledLocusIds.length > 0) {
        set({ loci: pulled.loci });
        scheduleDraftSave();
      }
      const { editorRef, edges } = get();
      const linked = hasConfusionLink(editorRef ? canvasConfusionEdges(editorRef) : edges, prompt.nodeId, otherId);
      const titleOf = (nodeId: string) => (nodeId === otherId ? otherTitle : prompt.nodeTitle);
      const pair = `${prompt.nodeTitle} and ${otherTitle}`;
      // A new pair is offered as a link once; after that it is only logged.
      const offerLink = !linked && !loggedBefore;
      set({
        walkMissNotice: {
          palaceId: prompt.palaceId,
          nodeId: prompt.nodeId,
          nodeTitle: prompt.nodeTitle,
          otherNodeId: otherId,
          otherTitle,
          offerLink,
          message: linked
            ? `Logged. ${pair} are linked as a confusion.`
            : offerLink
              ? `Link ${pair} as a confusion?`
              : `Logged: ${prompt.nodeTitle} mixed up with ${otherTitle}.`,
          notes: pulled.withoutDistinguisher.map(
            (nodeId) => `${titleOf(nodeId)} has no Distinguisher yet — add one so the review can tell them apart.`,
          ),
        },
      });
    },

    startReEncode(target) {
      set({ reEncoding: target });
    },

    cancelReEncode() {
      set({ reEncoding: null });
    },

    finishReEncode() {
      const target = get().reEncoding;
      set({ reEncoding: null });
      if (!target || get().currentPalace?.id !== target.palaceId) return 0;
      const now = new Date().toISOString();
      let restarted = 0;
      const loci = get().loci.map((locus) => {
        if (locus.nodeId !== target.nodeId) return locus;
        restarted += 1;
        return { ...locus, ...defaultLocusSchedule(now), step: undefined, lapses: undefined, stability: undefined, difficulty: undefined, slotSchedules: undefined };
      });
      if (restarted > 0) {
        set({ loci });
        scheduleDraftSave();
      }
      get().recordInterventionAccepted({
        kind: "re-encode",
        palaceId: target.palaceId,
        nodeIds: [target.nodeId],
        title: resolveNodeTitleForAnalytics(target.nodeId) ?? target.title,
      });
      return restarted;
    },

    recordInterventionAccepted({ kind, palaceId, nodeIds, title, routeIds }) {
      void recordAnalytics({
        eventType: "intervention_accepted",
        eventGroup: "review",
        palaceId,
        nodeId: nodeIds[0] ?? null,
        routeId: routeIds?.[0] ?? null,
        payload: { kind, nodeIds, title, ...(routeIds ? { routeIds } : {}) },
      });
    },

    applyRouteSurgeryPlan(plan, palaceId) {
      const { currentPalace, routes, loci } = get();
      if (currentPalace?.id !== palaceId) return { ok: false, message: "Open the palace to change its route." };
      const result = applyRouteSurgery(plan, routes, loci, crypto.randomUUID());
      if (!result) return { ok: false, message: `${plan.routeName} has changed since this was suggested. Nothing was changed.` };
      const description = describePlan(plan);
      set({ routeSurgeryUndo: { palaceId, routes, loci, newRouteId: result.newRouteId, description } });
      get().replaceRoutesAndLoci(result.routes, result.loci);
      const movedNodeIds =
        plan.kind === "extract-weak"
          ? loci.filter((locus) => plan.locusIds.includes(locus.id)).map((locus) => locus.nodeId)
          : [];
      get().recordInterventionAccepted({
        kind: "route-surgery",
        palaceId,
        nodeIds: movedNodeIds,
        routeIds: [plan.routeId, result.newRouteId],
        title: plan.routeName,
      });
      // The description is a proposal ("Move …"); once applied it reads as done ("Moved …").
      return { ok: true, message: description.replace(/^Move /, "Moved ") };
    },

    undoRouteSurgery() {
      const undo = get().routeSurgeryUndo;
      if (!undo || get().currentPalace?.id !== undo.palaceId) return false;
      // Stops keep whatever was reviewed since; only where they sit goes back.
      const current = new Map(get().loci.map((locus) => [locus.id, locus]));
      const restored = undo.loci.map((before) => {
        const now = current.get(before.id);
        return now ? { ...now, routeId: before.routeId, orderIndex: before.orderIndex, section: before.section } : before;
      });
      const before = new Set(undo.loci.map((locus) => locus.id));
      const added = get().loci.filter((locus) => !before.has(locus.id) && locus.routeId !== undo.newRouteId);
      // Routes keep settings changed since, but take back their old names; the new route goes.
      const routeNow = new Map(get().routes.map((route) => [route.id, route]));
      const routes = undo.routes.map((old) => {
        const now = routeNow.get(old.id);
        return now ? { ...now, name: old.name } : old;
      });
      set({ routeSurgeryUndo: null });
      get().replaceRoutesAndLoci(routes, [...restored, ...added]);
      return true;
    },

    recordOrderDrill({ routeId, nodeIds, misplacedNodeIds }) {
      const at = new Date().toISOString();
      void recordAnalytics({
        eventType: "timeline_order_drill",
        eventGroup: "review",
        routeId,
        payload: { size: nodeIds.length, misplaced: misplacedNodeIds.length, nodeIds, misplacedNodeIds },
      });
      const pulled = pullEventsForward(get().loci, get().routes, misplacedNodeIds, at);
      if (pulled.pulledLocusIds.length > 0) {
        set({ loci: pulled.loci });
        scheduleDraftSave();
      }
      return pulled.pulledLocusIds.length;
    },

    linkWalkMissConfusion() {
      const notice = get().walkMissNotice;
      if (!notice?.offerLink) return;
      const { editorRef, currentPalace } = get();
      const result =
        editorRef && currentPalace?.id === notice.palaceId
          ? linkConfusion(editorRef, currentPalace.id, notice.nodeId, notice.otherNodeId)
          : ({ ok: false, message: "Open the palace on the canvas to link them." } as const);
      set({
        walkMissNotice: {
          ...notice,
          offerLink: false,
          message: result.ok ? `Linked ${notice.nodeTitle} and ${notice.otherTitle} as a confusion.` : result.message,
        },
      });
    },

    dismissWalkMiss() {
      set({ walkMissPrompt: null, walkMissNotice: null });
    },

    explainWalkQuit(reason) {
      const prompt = get().walkQuitPrompt;
      if (!prompt) return;
      set({ walkQuitPrompt: null });
      if (!reason) return;
      void recordAnalytics({
        eventType: "walk_quit_explained",
        eventGroup: "review",
        sessionId: prompt.sessionId,
        palaceId: prompt.palaceId,
        routeId: prompt.routeId,
        payload: {
          reason,
          stepIndex: prompt.stepIndex,
          routeLength: prompt.routeLength,
          ratedCount: prompt.ratedCount,
          routeName: prompt.routeName,
        },
      });
    },

    startRedraw(routeId) {
      const { currentPalace, routes, walkOpen } = get();
      const route = routes.find((candidate) => candidate.id === routeId);
      if (!currentPalace || !route || walkOpen) return;
      set({
        redraw: {
          palaceId: currentPalace.id,
          routeId,
          routeName: route.name,
          startedAt: new Date().toISOString(),
          comparedAt: null,
          strokes: 0,
          marks: {},
        },
        redrawResult: null,
      });
    },

    compareRedraw(strokes) {
      const redraw = get().redraw;
      if (!redraw || redraw.comparedAt) return;
      set({ redraw: { ...redraw, comparedAt: new Date().toISOString(), strokes } });
    },

    markRedrawStop(locusId, mark) {
      const redraw = get().redraw;
      if (!redraw?.comparedAt) return;
      set({ redraw: { ...redraw, marks: { ...redraw.marks, [locusId]: mark } } });
    },

    saveRedraw() {
      const { redraw, loci, routes, currentPalace } = get();
      if (!redraw?.comparedAt) return;
      if (currentPalace?.id !== redraw.palaceId) {
        set({ redraw: null });
        return;
      }
      const stops = walkOrderedLoci(loci.filter((locus) => locus.routeId === redraw.routeId), "forward");
      const score = scoreRedraw(stops.map((locus) => locus.id), redraw.marks);
      if (score.unmarked > 0) return;
      const now = new Date().toISOString();
      const inReview = isRouteInReview(routes.find((route) => route.id === redraw.routeId));
      let rescheduled = 0;
      const nextLoci = loci.map((locus) => {
        const mark = locus.routeId === redraw.routeId ? redraw.marks[locus.id] : undefined;
        if (!mark || !inReview) return locus;
        // A redraw recalls the stop as a whole, so only its own schedule moves, not those of its other cards.
        if (!dueStopCards(locus, cardNodeOfNode(locus.nodeId), now).some((card) => card.slot === null)) return locus;
        rescheduled += 1;
        return rateStopCard(locus, null, REDRAW_RATING[mark], now, loadFsrs());
      });
      set({
        loci: nextLoci,
        redraw: null,
        redrawResult: { routeName: redraw.routeName, right: score.right, stops: score.stops, scorePct: score.scorePct, rescheduled },
      });
      if (rescheduled > 0) scheduleDraftSave();
      void recordAnalytics({
        eventType: "redraw_scored",
        eventGroup: "review",
        palaceId: redraw.palaceId,
        routeId: redraw.routeId,
        payload: {
          routeName: redraw.routeName,
          stops: score.stops,
          right: score.right,
          missing: score.missing,
          wrong: score.wrong,
          scorePct: score.scorePct,
          drawMs: Date.parse(redraw.comparedAt) - Date.parse(redraw.startedAt),
          strokes: redraw.strokes,
          rescheduled,
          marks: stops.map((locus) => ({ nodeId: locus.nodeId, mark: redraw.marks[locus.id] })),
        },
      });
    },

    cancelRedraw() {
      set({ redraw: null });
    },

    dismissRedrawResult() {
      set({ redrawResult: null });
    },

    rateWalkEnergy(value) {
      const state = get();
      set({ walkEnergy: { value, at: new Date().toISOString() } });
      if (value === null) return;
      const context = getWalkContext();
      void recordAnalytics({
        eventType: "walk_energy_rated",
        eventGroup: "review",
        sessionId: state.walkSessionId,
        routeId: context.routeId,
        payload: { energy: value, stepIndex: context.stepIndex, routeName: context.routeName },
      });
    },

    walkNext() {
      const {
        loci,
        routes,
        walkRouteId,
        walkIndex,
        walkRecallMode,
        walkStepRated,
      } = get();
      if (walkRecallMode && !walkStepRated) return;
      const effectiveRouteId = walkRouteId ?? routes[0]?.id ?? null;
      if (!effectiveRouteId) return;
      const list = walkOrderedLoci(
        loci.filter((l) => l.routeId === effectiveRouteId),
        get().walkDirection,
      );
      const nextIndex = nextWalkIndex(walkIndex, list.length);
      if (nextIndex === walkIndex) return;
      set({ walkIndex: nextIndex });
      noteWalkStepEntered("next");
    },

    walkPrev() {
      const { loci, routes, walkRouteId, walkIndex } = get();
      const effectiveRouteId = walkRouteId ?? routes[0]?.id ?? null;
      if (!effectiveRouteId) return;
      const list = walkOrderedLoci(
        loci.filter((l) => l.routeId === effectiveRouteId),
        get().walkDirection,
      );
      const nextIndex = prevWalkIndex(walkIndex, list.length);
      if (nextIndex === walkIndex) return;
      set({ walkIndex: nextIndex });
      noteWalkStepEntered("prev");
    },

    setWalkIndex(index) {
      const {
        loci,
        routes,
        walkRouteId,
        walkIndex,
        walkRecallMode,
        walkStepRated,
      } = get();
      if (walkRecallMode && !walkStepRated) return;
      const effectiveRouteId = walkRouteId ?? routes[0]?.id ?? null;
      if (!effectiveRouteId) return;
      const list = walkOrderedLoci(
        loci.filter((l) => l.routeId === effectiveRouteId),
        get().walkDirection,
      );
      const clamped = clampWalkIndex(index, list.length);
      if (clamped === walkIndex) return;
      set({ walkIndex: clamped });
      noteWalkStepEntered(clamped > walkIndex ? "next" : "prev");
    },

    currentWalkStop() {
      const { loci, routes, walkRouteId, walkIndex } = get();
      const effectiveRouteId = walkRouteId ?? routes[0]?.id ?? null;
      if (!effectiveRouteId) return null;
      const list = walkOrderedLoci(
        loci.filter((l) => l.routeId === effectiveRouteId),
        get().walkDirection,
      );
      return list[walkIndex] ?? null;
    },

    currentWalkNodeId() {
      return get().currentWalkStop()?.nodeId ?? null;
    },

    hydrateFromSnapshot(s, options) {
      clearDraftTimer();
      pendingRouteUndo = null;
      detachedStopsByNode.clear();
      const normalizedLoci = normalizeLoci(s.loci);
      set((state) => ({
        currentPalace: s.palace,
        palaces: mergePalaceIntoList(state.palaces, s.palace),
        nodes: s.nodes,
        edges: s.edges,
        routes: s.routes,
        loci: normalizedLoci,
        walkRouteId: s.routes[0]?.id ?? null,
        walkIndex: 0,
        walkOpen: false,
        walkSessionId: null,
        walkAnswerRevealed: !state.walkRecallMode,
        walkStepRated: false,
        walkRatingCounts: { ...EMPTY_WALK_RATINGS },
        walkSummary: null,
        walkMissPrompt: null,
        walkMissNotice: null,
        walkStepEnteredAt: null,
        walkRevealedAt: null,
        walkRevealLatencyMs: null,
        selectedShapeId: null,
        // Route mode belongs to the palace it was started in; the Routes tab stays as chosen.
        toolMode: state.toolMode === "route" ? "select" : state.toolMode,
        routeNotice: null,
        persistenceState: options?.persistenceState ?? "clean",
        draftRestored: options?.draftRestored ?? false,
        lastDraftSavedAt: options?.lastDraftSavedAt ?? null,
        lastCheckpointSavedAt: null,
      }));
    },
  };
});

// The UI specs read the store through this handle. Set here, as the store is created, so it
// exists as soon as the app's chunk has loaded, however late that is.
if (import.meta.env.DEV) {
  (window as { __mp_store?: typeof usePalaceStore }).__mp_store = usePalaceStore;
}
