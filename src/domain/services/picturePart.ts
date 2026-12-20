/**
 * Image occlusion: a node whose box lies on a picture node asks for that part of the picture.
 * Where the box lies is all that makes it a part; nothing else is stored. Reads tldraw records,
 * from the open canvas or from a saved palace, so the phone's Recall needs no canvas.
 */

type Point = { x: number; y: number };
type Box = Point & { w: number; h: number };
type Props = {
  w?: number;
  h?: number;
  growY?: number;
  assetId?: string | null;
  src?: string | null;
  crop?: { topLeft: Point; bottomRight: Point } | null;
  flipX?: boolean;
  flipY?: boolean;
};
/** `turn` is the shape's whole rotation, its groups' included. */
type PageBox = Box & { page: string; turn: number };
type TldrawRecord = Partial<Point> & {
  id: string;
  typeName?: string;
  type?: string;
  parentId?: string;
  rotation?: number;
  props?: Props;
  meta?: { mpNodeId?: string };
};

export type PicturePart = {
  pictureShapeId: string;
  src: string | null;
  /** Width over height of the picture as it shows on the canvas. */
  aspect: number;
  /** What the picture is cropped to, in fractions of the whole. */
  crop: Box;
  flipX: boolean;
  flipY: boolean;
  /** The boxes on the picture by node, this one's included, in fractions of the picture. */
  boxes: Map<string, Box>;
};

const WHOLE: Box = { x: 0, y: 0, w: 1, h: 1 };

/** The box around a shape on its page, also when it is turned or in a group. */
function pageBox(shape: TldrawRecord, byId: ReadonlyMap<string, TldrawRecord>): PageBox {
  const w = shape.props?.w ?? 0;
  const h = (shape.props?.h ?? 0) + (shape.props?.growY ?? 0);
  let corners: Point[] = [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }];
  let at: TldrawRecord | undefined = shape;
  let page = "";
  let turn = 0;
  while (at?.typeName === "shape") {
    const { x = 0, y = 0, rotation = 0 } = at;
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    corners = corners.map((p) => ({ x: x + p.x * cos - p.y * sin, y: y + p.x * sin + p.y * cos }));
    turn += rotation;
    page = at.parentId ?? "";
    at = byId.get(page);
  }
  const left = Math.min(...corners.map((p) => p.x));
  const top = Math.min(...corners.map((p) => p.y));
  return {
    page,
    turn,
    x: left,
    y: top,
    w: Math.max(...corners.map((p) => p.x)) - left,
    h: Math.max(...corners.map((p) => p.y)) - top,
  };
}

/** The picture a node's box lies on (its centre does), with every other box on it; null when it lies on none. */
export function picturePart(records: readonly unknown[], nodeId: string): PicturePart | null {
  const byId = new Map((records as TldrawRecord[]).map((record) => [record.id, record]));
  const placed = [...byId.values()]
    .filter((record) => record.typeName === "shape" && record.meta?.mpNodeId && (record.type === "geo" || record.type === "image"))
    .map((shape) => ({ shape, nodeId: shape.meta!.mpNodeId!, box: pageBox(shape, byId) }));
  const asked = placed.find((one) => one.nodeId === nodeId && one.shape.type === "geo");
  if (!asked) return null;

  const isOn = (box: PageBox, picture: PageBox) => {
    const x = box.x + box.w / 2;
    const y = box.y + box.h / 2;
    return (
      box.page === picture.page && x >= picture.x && x <= picture.x + picture.w && y >= picture.y && y <= picture.y + picture.h
    );
  };
  // shortcut: a turned picture counts as none, since its boxes would not line up; add its angle when someone turns one.
  const picture = placed
    .filter(({ shape, box }) => shape.type === "image" && !box.turn && box.w > 0 && box.h > 0 && isOn(asked.box, box))
    .sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h)[0];
  if (!picture) return null;

  const { assetId, crop, flipX = false, flipY = false } = picture.shape.props ?? {};
  const boxes = new Map<string, Box>();
  for (const { shape, nodeId: id, box } of placed) {
    if (shape.type !== "geo" || !isOn(box, picture.box)) continue;
    boxes.set(id, {
      x: (box.x - picture.box.x) / picture.box.w,
      y: (box.y - picture.box.y) / picture.box.h,
      w: box.w / picture.box.w,
      h: box.h / picture.box.h,
    });
  }
  return {
    pictureShapeId: picture.shape.id,
    src: (assetId && byId.get(assetId)?.props?.src) || null,
    aspect: picture.box.w / picture.box.h,
    crop: crop
      ? { ...crop.topLeft, w: crop.bottomRight.x - crop.topLeft.x, h: crop.bottomRight.y - crop.topLeft.y }
      : WHOLE,
    flipX,
    flipY,
    boxes,
  };
}

/** The records of a palace's saved canvas, when it holds a picture. */
function savedPictureRecords(editorSnapshot: string | null | undefined): unknown[] {
  // Most palaces hold no picture, and a saved canvas can be megabytes.
  if (!editorSnapshot?.includes('"image"')) return [];
  try {
    const saved = JSON.parse(editorSnapshot) as { document?: { store?: object }; store?: object };
    return Object.values(saved.document?.store ?? saved.store ?? {});
  } catch {
    return [];
  }
}

/** The same, from a palace's saved canvas. */
export function savedPicturePart(editorSnapshot: string | null | undefined, nodeId: string): PicturePart | null {
  return picturePart(savedPictureRecords(editorSnapshot), nodeId);
}

/** The picture of each picture node on a saved canvas, by node. */
export function savedPictures(editorSnapshot: string | null | undefined): Map<string, string> {
  const records = savedPictureRecords(editorSnapshot) as TldrawRecord[];
  const sources = new Map(records.map((record) => [record.id, record.props?.src]));
  return new Map(
    records.flatMap(({ typeName, type, meta, props }) => {
      const src = typeName === "shape" && type === "image" && props?.assetId ? sources.get(props.assetId) : null;
      return meta?.mpNodeId && src ? [[meta.mpNodeId, src] as const] : [];
    }),
  );
}
