import type { PicturePart } from "../domain/services/picturePart";

const percent = (fraction: number) => `${fraction * 100}%`;

/**
 * The picture a card asks a part of. The asked part stays covered until it is revealed, and the
 * other parts of `hiddenNodeIds` (the stops of its route) stay covered, as on the desktop walk.
 */
export function OccludedPicture({
  part,
  src,
  askedNodeId,
  hiddenNodeIds,
  revealed,
}: {
  part: PicturePart;
  src: string;
  askedNodeId: string;
  hiddenNodeIds: ReadonlySet<string>;
  revealed: boolean;
}) {
  const { crop } = part;
  return (
    <div
      data-testid="occluded-picture"
      className="relative mx-auto w-full shrink-0 overflow-hidden rounded-md bg-white"
      // As wide as the screen, but never taller than half of it.
      style={{ aspectRatio: part.aspect, maxWidth: `${50 * part.aspect}dvh` }}
    >
      <div className="absolute inset-0" style={{ transform: `scale(${part.flipX ? -1 : 1}, ${part.flipY ? -1 : 1})` }}>
        <img
          src={src}
          alt="The picture this card asks a part of"
          className="absolute max-w-none"
          style={{
            width: percent(1 / crop.w),
            height: percent(1 / crop.h),
            left: percent(-crop.x / crop.w),
            top: percent(-crop.y / crop.h),
          }}
        />
      </div>
      {[...part.boxes].map(([nodeId, box]) => {
        const asked = nodeId === askedNodeId;
        if (!asked && !hiddenNodeIds.has(nodeId)) return null;
        const covered = !asked || !revealed;
        return (
          <div
            key={nodeId}
            data-testid="picture-part"
            data-asked={asked || undefined}
            data-covered={covered || undefined}
            className={`absolute flex items-center justify-center overflow-hidden rounded-sm text-sm font-semibold ${
              asked ? "border-2 border-violet-500 text-violet-300" : "border border-zinc-700"
            } ${covered ? "bg-zinc-900" : ""}`}
            style={{ left: percent(box.x), top: percent(box.y), width: percent(box.w), height: percent(box.h) }}
          >
            {asked && covered ? "?" : null}
          </div>
        );
      })}
    </div>
  );
}
