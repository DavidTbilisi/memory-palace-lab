import type { Editor } from "@tldraw/editor";
import { createShapeId } from "@tldraw/editor";
import type { TLImageShape, TLShapeId } from "@tldraw/tlschema";
import { toRichText } from "@tldraw/tlschema";
import type { EdgeKind, MemoryNodeKind, PalacePortalRef } from "../domain/entities/types";
import { CAST_WHO } from "../domain/entities/types";
import type { MemoryPalaceMeta } from "./memoryMeta";
import { applyPortalRefToMeta, nodeKindProps } from "./palacePortal";

function arrowheadsFromCastWho(role: string): { start: "none" | "arrow"; end: "none" | "arrow" } {
  // Mermaid encodes peer/mutual relation, so render as bidirectional.
  if (role === CAST_WHO[1]) return { start: "arrow", end: "arrow" };
  return { start: "none", end: "arrow" };
}

export type MemoryArrowStyle = {
  color: "violet" | "orange";
  dash: "solid" | "dashed";
  arrowheadStart: "none" | "arrow";
  arrowheadEnd: "none" | "arrow";
};

/**
 * How a memory arrow looks. A CAST edge is solid violet with heads from its C slot; a confusion
 * link is dashed amber with no heads, since "A looks like B" has no direction. Every path that
 * restyles an arrow goes through here so a confusion link keeps its look.
 */
export function memoryArrowStyle(kind: EdgeKind | null | undefined, castWho: string): MemoryArrowStyle {
  if (kind === "confusion") return { color: "orange", dash: "dashed", arrowheadStart: "none", arrowheadEnd: "none" };
  const heads = arrowheadsFromCastWho(castWho);
  return { color: "violet", dash: "solid", arrowheadStart: heads.start, arrowheadEnd: heads.end };
}

function pairedArrowBendMagnitude(
  fromBounds: { x: number; y: number; w: number; h: number },
  toBounds: { x: number; y: number; w: number; h: number },
) {
  const fromCenterX = fromBounds.x + fromBounds.w / 2;
  const fromCenterY = fromBounds.y + fromBounds.h / 2;
  const toCenterX = toBounds.x + toBounds.w / 2;
  const toCenterY = toBounds.y + toBounds.h / 2;
  const distance = Math.hypot(toCenterX - fromCenterX, toCenterY - fromCenterY);
  return Math.round(Math.min(96, Math.max(40, distance * 0.22)));
}

function pairedArrowBendDirection(
  fromBounds: { x: number; y: number; w: number; h: number },
  toBounds: { x: number; y: number; w: number; h: number },
) {
  const fromCenterX = fromBounds.x + fromBounds.w / 2;
  const fromCenterY = fromBounds.y + fromBounds.h / 2;
  const toCenterX = toBounds.x + toBounds.w / 2;
  const toCenterY = toBounds.y + toBounds.h / 2;
  if (Math.abs(toCenterX - fromCenterX) >= Math.abs(toCenterY - fromCenterY)) {
    return fromCenterX <= toCenterX ? 1 : -1;
  }
  return fromCenterY <= toCenterY ? 1 : -1;
}

function reservePairedArrowCurve(
  editor: Editor,
  sourceNodeId: string,
  targetNodeId: string,
  fromBounds: { x: number; y: number; w: number; h: number },
  toBounds: { x: number; y: number; w: number; h: number },
) {
  const bend = pairedArrowBendMagnitude(fromBounds, toBounds) * pairedArrowBendDirection(fromBounds, toBounds);
  let paired = false;

  for (const currentShapeId of editor.getCurrentPageShapeIds()) {
    const shape = editor.getShape(currentShapeId);
    if (!shape || shape.type !== "arrow") continue;
    const meta = (shape.meta ?? {}) as MemoryPalaceMeta;
    if (meta.mpSourceNodeId !== targetNodeId || meta.mpTargetNodeId !== sourceNodeId) continue;
    if (meta.mpEdgeKind === "confusion") continue; // keeps its own curve

    editor.updateShape({
      id: shape.id,
      type: "arrow",
      props: {
        ...shape.props,
        bend: -bend,
        labelPosition: 0.5,
      },
    });
    paired = true;
  }

  return paired ? bend : 0;
}

/**
 * A confusion link curves away when a CAST edge already joins the pair, so the two stay apart;
 * it never moves the CAST edge.
 */
function confusionLinkBend(
  editor: Editor,
  sourceNodeId: string,
  targetNodeId: string,
  fromBounds: { x: number; y: number; w: number; h: number },
  toBounds: { x: number; y: number; w: number; h: number },
) {
  for (const currentShapeId of editor.getCurrentPageShapeIds()) {
    const shape = editor.getShape(currentShapeId);
    if (!shape || shape.type !== "arrow") continue;
    const meta = (shape.meta ?? {}) as MemoryPalaceMeta;
    const joins =
      (meta.mpSourceNodeId === sourceNodeId && meta.mpTargetNodeId === targetNodeId) ||
      (meta.mpSourceNodeId === targetNodeId && meta.mpTargetNodeId === sourceNodeId);
    if (joins) return -pairedArrowBendMagnitude(fromBounds, toBounds) * pairedArrowBendDirection(fromBounds, toBounds);
  }
  return 0;
}

/** Draw a confusion link: an unlabelled, dashed amber arc between two look-alike nodes. */
export function createConfusionLink(
  editor: Editor,
  palaceId: string,
  fromShapeId: string,
  toShapeId: string,
  sourceNodeId: string,
  targetNodeId: string,
) {
  return createMemoryArrow(
    editor,
    palaceId,
    fromShapeId,
    toShapeId,
    sourceNodeId,
    targetNodeId,
    { ab: "", cd: "", ef: "", gh: "" },
    { kind: "confusion" },
  );
}

type CreateGeoMemoryNodeOptions = {
  title?: string;
  content?: string;
  kind?: MemoryNodeKind;
  portal?: PalacePortalRef | null;
  /** Box size; 180 × 100 by default. */
  size?: { w: number; h: number };
  /** A part of a picture: see-through, with its title in meta alone so it does not print over the picture. */
  bare?: boolean;
  /** Extra meta, such as a generated store's address. */
  meta?: Partial<MemoryPalaceMeta>;
  /** Select the new node (the default). Generators making many nodes pass false. */
  select?: boolean;
};

export type ImportedMemoryNodeInput = {
  title: string;
  content: string;
};

/**
 * Where a node made without a pointer goes: under everything on the page, at its left edge, so
 * a run of quick adds reads top to bottom. The point is the node's centre; a node is 180 × 100.
 */
export function pointBelowContent(editor: Editor): { x: number; y: number } {
  let left = Infinity;
  let bottom = 0;
  for (const id of editor.getCurrentPageShapeIds()) {
    const bounds = editor.getShapePageBounds(id);
    if (!bounds) continue;
    left = Math.min(left, bounds.x);
    bottom = Math.max(bottom, bounds.y + bounds.h);
  }
  return { x: (Number.isFinite(left) ? left : 0) + 90, y: bottom + 40 + 50 };
}

export function createGeoMemoryNode(
  editor: Editor,
  palaceId: string,
  pagePoint: { x: number; y: number },
  options: CreateGeoMemoryNodeOptions = {},
) {
  const objectId = crypto.randomUUID();
  const nodeId = crypto.randomUUID();
  const shapeId = createShapeId();
  const title = options.title?.trim() || "New node";
  const content = options.content ?? "";
  const kind = options.kind ?? "memory";
  const meta = applyPortalRefToMeta(
    {
      mpPalaceId: palaceId,
      mpObjectId: objectId,
      mpNodeId: nodeId,
      mpTitle: title,
      mpContent: content,
    },
    kind,
    options.portal,
  );
  const kindProps = nodeKindProps(kind);
  const { w, h } = options.size ?? { w: 180, h: 100 };
  editor.createShape({
    id: shapeId,
    type: "geo",
    x: pagePoint.x - w / 2,
    y: pagePoint.y - h / 2,
    meta: { ...meta, ...options.meta },
    props: {
      geo: "rectangle",
      w,
      h,
      dash: "draw",
      growY: 0,
      url: "",
      scale: 1,
      color: kindProps.color,
      labelColor: "black",
      fill: options.bare ? "none" : kindProps.fill,
      size: "s",
      font: "draw",
      align: "middle",
      verticalAlign: "middle",
      richText: toRichText(options.bare ? "" : title),
    },
  });
  if (options.select !== false) editor.select(shapeId);
  return { shapeId, objectId, nodeId };
}

function imageNodeTitle(editor: Editor, shape: TLImageShape) {
  const asset = shape.props.assetId
    ? editor.getAsset(shape.props.assetId)
    : undefined;
  const assetName = asset?.type === "image" ? asset.props.name : undefined;
  // "kitchen.png" reads better as "kitchen"; pasted images have no useful name.
  const title = (assetName ?? "").replace(/\.[a-z0-9]+$/i, "").trim();
  return title || "Image";
}

/**
 * Node meta for an image shape, so it can take connections, content, tags,
 * and route loci like a geo node. Returns null when the shape is already a
 * node or is the palace background.
 */
export function imageNodeMeta(
  editor: Editor,
  palaceId: string,
  shape: TLImageShape,
): MemoryPalaceMeta | null {
  const prev = (shape.meta ?? {}) as MemoryPalaceMeta;
  if (prev.mpNodeId || prev.mpBackground) return null;
  return applyPortalRefToMeta(
    {
      ...prev,
      mpPalaceId: palaceId,
      mpObjectId: crypto.randomUUID(),
      mpNodeId: crypto.randomUUID(),
      mpTitle: imageNodeTitle(editor, shape),
      mpContent: "",
    },
    "memory",
    null,
  );
}

/** Turn an image already on the canvas into a node. */
export function promoteImageShapeToNode(
  editor: Editor,
  palaceId: string,
  shape: TLImageShape,
) {
  const meta = imageNodeMeta(editor, palaceId, shape);
  if (!meta) return false;
  editor.updateShape({ id: shape.id, type: "image", meta });
  return true;
}

export function createImportedMemoryNodes(
  editor: Editor,
  palaceId: string,
  items: ImportedMemoryNodeInput[],
  options?: {
    start?: { x: number; y: number };
    columns?: number;
    gapX?: number;
    gapY?: number;
  },
) {
  if (items.length === 0) return [];
  const start = options?.start ?? { x: 200, y: 180 };
  const columns = Math.max(1, options?.columns ?? 4);
  const gapX = Math.max(100, options?.gapX ?? 240);
  const gapY = Math.max(90, options?.gapY ?? 150);

  const created = items.map((item, index) => {
    const objectId = crypto.randomUUID();
    const nodeId = crypto.randomUUID();
    const shapeId = createShapeId();
    const row = Math.floor(index / columns);
    const column = index % columns;
    const title = item.title.trim() || `Imported node ${index + 1}`;
    const content = item.content ?? "";
    const meta = applyPortalRefToMeta(
      {
        mpPalaceId: palaceId,
        mpObjectId: objectId,
        mpNodeId: nodeId,
        mpTitle: title,
        mpContent: content,
      },
      "memory",
      null,
    );
    return {
      shapeId,
      objectId,
      nodeId,
      shape: {
        id: shapeId,
        type: "geo" as const,
        x: start.x + column * gapX,
        y: start.y + row * gapY,
        meta,
        props: {
          geo: "rectangle" as const,
          w: 180,
          h: 100,
          dash: "draw" as const,
          growY: 0,
          url: "",
          scale: 1,
          color: "violet" as const,
          labelColor: "black" as const,
          fill: "semi" as const,
          size: "s" as const,
          font: "draw" as const,
          align: "middle" as const,
          verticalAlign: "middle" as const,
          richText: toRichText(title),
        },
      },
    };
  });

  editor.createShapes(created.map((entry) => entry.shape));
  editor.select(created[0]!.shapeId);
  return created.map(({ shapeId, objectId, nodeId }) => ({ shapeId, objectId, nodeId }));
}

export function createMemoryArrow(
  editor: Editor,
  palaceId: string,
  fromShapeId: string,
  toShapeId: string,
  sourceNodeId: string,
  targetNodeId: string,
  cast: { ab: string; cd: string; ef: string; gh: string; label?: string },
  options: { kind?: EdgeKind } = {},
) {
  const confusion = options.kind === "confusion";
  const b1 = editor.getShapePageBounds(fromShapeId as TLShapeId);
  const b2 = editor.getShapePageBounds(toShapeId as TLShapeId);
  if (!b1 || !b2) return null;

  const objectId = crypto.randomUUID();
  const edgeId = crypto.randomUUID();
  const shapeId = createShapeId();
  const ax = b1.x + b1.w;
  const ay = b1.y + b1.h / 2;
  const bx = b2.x;
  const by = b2.y + b2.h / 2;

  const meta: MemoryPalaceMeta = {
    mpPalaceId: palaceId,
    mpObjectId: objectId,
    mpEdgeId: edgeId,
    mpSourceNodeId: sourceNodeId,
    mpTargetNodeId: targetNodeId,
    castAb: cast.ab,
    castCd: cast.cd,
    castEf: cast.ef,
    castGh: cast.gh,
    ...(confusion ? { mpEdgeKind: "confusion" as const } : {}),
  };
  const style = memoryArrowStyle(options.kind, cast.ab);
  const bend = confusion
    ? confusionLinkBend(editor, sourceNodeId, targetNodeId, b1, b2)
    : reservePairedArrowCurve(editor, sourceNodeId, targetNodeId, b1, b2);

  editor.createShape({
    id: shapeId,
    type: "arrow",
    x: 0,
    y: 0,
    meta,
    props: {
      kind: "arc",
      labelColor: "black",
      color: style.color,
      fill: "none",
      dash: style.dash,
      size: "m",
      arrowheadStart: style.arrowheadStart,
      arrowheadEnd: style.arrowheadEnd,
      font: "draw",
      start: { x: ax, y: ay },
      end: { x: bx, y: by },
      bend,
      richText: toRichText(confusion ? "" : (cast.label ?? "")),
      labelPosition: 0.5,
      scale: 1,
      elbowMidPoint: 0.5,
    },
  });
  editor.createBinding({
    type: "arrow",
    fromId: shapeId,
    toId: fromShapeId as TLShapeId,
    props: {
      terminal: "start",
      snap: "none",
      normalizedAnchor: { x: 0.5, y: 0.5 },
      isPrecise: false,
      isExact: false,
    },
  });
  editor.createBinding({
    type: "arrow",
    fromId: shapeId,
    toId: toShapeId as TLShapeId,
    props: {
      terminal: "end",
      snap: "none",
      normalizedAnchor: { x: 0.5, y: 0.5 },
      isPrecise: false,
      isExact: false,
    },
  });
  return { shapeId, objectId, edgeId };
}
