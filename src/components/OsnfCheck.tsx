import { useEffect, useMemo, useState } from "react";
import { useValue } from "@tldraw/editor";
import type { TLShapeId } from "@tldraw/tlschema";
import { Anchor } from "lucide-react";
import type { MemoryPalaceMeta } from "../canvas/memoryMeta";
import type { MemoryNode } from "../domain/entities/types";
import { pictureOf } from "../domain/services/multipleChoice";
import { normalizeNedf } from "../domain/services/nedf";
import {
  OSNF_AXES,
  OSNF_PART_LABELS,
  OSNF_QUESTIONS,
  dueOsnfChecks,
  osnfKey,
  osnfMissing,
  osnfStates,
  type DueOsnfCheck,
  type OsnfAxis,
  type OsnfPart,
} from "../domain/services/osnfCheck";
import { usePalaceStore } from "../store/palaceStore";
import { openOnNode } from "../system/interventions";
import { useDueQueue } from "./hooks/useDueQueue";
import { Button } from "./ui/button";

const NO_PARTS: OsnfPart[] = [];

/** In the inspector's NEDF section: what the node still lacks, and the start of its 24-hour check. */
export function OsnfStatus({ nodeId }: { nodeId: string }) {
  const editorRef = usePalaceStore((s) => s.editorRef);
  const selectedShapeId = usePalaceStore((s) => s.selectedShapeId);
  const palaceId = usePalaceStore((s) => s.currentPalace?.id ?? null);
  const analyticsEvents = usePalaceStore((s) => s.analyticsEvents);
  const analyticsLoaded = usePalaceStore((s) => s.analyticsLoaded);
  const loadAnalyticsEvents = usePalaceStore((s) => s.loadAnalyticsEvents);
  const recordAnalyticsEvent = usePalaceStore((s) => s.recordAnalyticsEvent);

  useEffect(() => {
    if (!analyticsLoaded) void loadAnalyticsEvents();
  }, [analyticsLoaded, loadAnalyticsEvents]);

  const missing = useValue(
    "osnf missing parts",
    () => {
      const shape = selectedShapeId ? editorRef?.getShape(selectedShapeId as TLShapeId) : undefined;
      if (!shape) return NO_PARTS;
      const meta = shape.meta as MemoryPalaceMeta;
      return osnfMissing(
        { content: meta.mpContent ?? "", imageUrl: meta.mpImageUrl, nedf: normalizeNedf(meta.mpNedf) },
        shape.type === "image",
      );
    },
    [editorRef, selectedShapeId],
  );
  const state = useMemo(() => osnfStates(analyticsEvents).get(osnfKey(palaceId, nodeId)), [analyticsEvents, palaceId, nodeId]);
  const running = state?.status === "waiting" || state?.status === "due";

  return (
    <div role="group" aria-label="OSNF check" className="border-t border-zinc-800 pt-2 text-[11px] leading-4 text-zinc-400">
      <div className="flex items-center gap-1 font-medium text-zinc-200">
        <Anchor aria-hidden="true" className="h-3 w-3 text-violet-300" />
        OSNF check
      </div>
      <p className="mt-0.5">
        {missing.length > 0
          ? `Missing: ${missing.map((part) => OSNF_PART_LABELS[part]).join(", ")}.`
          : "Nothing missing: a picture and all four slots."}
      </p>
      {state?.status === "waiting" ? <p>Five questions from {new Date(state.dueAt).toLocaleString()}.</p> : null}
      {state?.status === "due" ? <p className="text-amber-300">Five questions are waiting on the Review page.</p> : null}
      {state?.status === "checked" ? (
        <p>
          {new Date(state.checkedAt).toLocaleDateString()}:{" "}
          {state.missed.length === 0
            ? "all 5 recalled."
            : `missed ${state.missed.map((axis) => OSNF_QUESTIONS[axis].label).join(", ")}.`}
        </p>
      ) : null}
      {running ? null : (
        <Button
          size="sm"
          variant="secondary"
          type="button"
          className="mt-1.5"
          disabled={missing.length > 0 || !palaceId || !analyticsLoaded}
          onClick={() =>
            void recordAnalyticsEvent({ eventType: "osnf_check_started", eventGroup: "review", palaceId, routeId: null, payload: { nodeId } })
          }
        >
          {state ? "Check again in 24 hours" : "Check me in 24 hours"}
        </Button>
      )}
    </div>
  );
}

function Answer({ axis, node }: { axis: OsnfAxis; node: MemoryNode }) {
  const nedf = node.nedf;
  if (axis === "picture") {
    const picture = pictureOf(node);
    return picture ? (
      <img src={picture} alt={`Picture for ${node.title}`} className="max-h-64 max-w-full rounded" />
    ) : (
      <>Its picture is on the canvas: open the node to compare.</>
    );
  }
  if (axis === "scene") return <>{nedf?.nameHook ?? "No Name-hook written."}</>;
  if (axis === "use") return <>{nedf?.essence ?? "No Essence written."}</>;
  const pair =
    axis === "distinguisher"
      ? [nedf?.distinguisher?.prompt, nedf?.distinguisher?.reason]
      : [nedf?.failure?.scenario, nedf?.failure?.correction];
  return <>{pair.filter(Boolean).join(" → ") || `No ${OSNF_QUESTIONS[axis].label} written.`}</>;
}

type Run = { item: DueOsnfCheck; step: number; revealed: boolean; missed: OsnfAxis[] };

/** The Review page's card for checks that are due: five questions, then what to fix. */
export function OsnfChecks() {
  const analyticsEvents = usePalaceStore((s) => s.analyticsEvents);
  const recordAnalyticsEvent = usePalaceStore((s) => s.recordAnalyticsEvent);
  const { snapshots } = useDueQueue();
  const due = useMemo(() => dueOsnfChecks(snapshots, analyticsEvents), [snapshots, analyticsEvents]);
  const [run, setRun] = useState<Run | null>(null);

  const item = run?.item ?? due[0];
  if (!item) return null;
  const title = item.node.title.trim() || "Untitled node";
  const openNode = () => void openOnNode(item.palaceId, item.node.id);
  const axis = run ? OSNF_AXES[run.step] : undefined;

  const answer = (got: boolean) => {
    if (!run || !axis) return;
    const missed = got ? run.missed : [...run.missed, axis];
    const step = run.step + 1;
    setRun({ ...run, step, revealed: false, missed });
    if (step < OSNF_AXES.length) return;
    void recordAnalyticsEvent({
      eventType: "osnf_checked",
      eventGroup: "review",
      palaceId: item.palaceId,
      routeId: null,
      payload: { nodeId: item.node.id, title, missed, recalled: OSNF_AXES.length - missed.length },
    });
  };

  return (
    <section aria-label="OSNF check" className="mt-4 rounded-md border border-violet-900/50 bg-violet-950/10 p-3">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-violet-200">
        <Anchor aria-hidden="true" className="h-3.5 w-3.5" />
        OSNF check
        {run ? null : <span className="ml-auto font-medium normal-case tracking-normal text-zinc-400">{due.length} due</span>}
        {axis ? (
          <span className="ml-auto font-medium normal-case tracking-normal text-zinc-400">
            Question {run!.step + 1} of {OSNF_AXES.length}
          </span>
        ) : null}
      </div>
      <div className="mt-2 text-sm text-zinc-100">
        {title}
        <span className="text-xs text-zinc-500"> · {item.palaceName}</span>
      </div>
      {!run ? (
        <>
          <p className="mt-1 text-xs leading-5 text-zinc-400">A day has passed. Answer five questions from the name alone.</p>
          <Button size="sm" type="button" className="mt-2" onClick={() => setRun({ item, step: 0, revealed: false, missed: [] })}>
            Start
          </Button>
        </>
      ) : axis ? (
        <>
          <p aria-live="polite" className="mt-1 text-sm leading-6 text-zinc-200">
            {OSNF_QUESTIONS[axis].ask}
          </p>
          {run.revealed ? (
            <>
              <div data-testid="osnf-answer" className="mt-2 rounded border border-zinc-800 bg-zinc-950/60 p-2 text-sm text-zinc-100">
                <Answer axis={axis} node={item.node} />
              </div>
              <div className="mt-2 flex gap-1.5">
                <Button size="sm" type="button" onClick={() => answer(true)}>
                  Got it
                </Button>
                <Button size="sm" variant="secondary" type="button" onClick={() => answer(false)}>
                  Missed or slow
                </Button>
              </div>
            </>
          ) : (
            <Button size="sm" type="button" className="mt-2" onClick={() => setRun({ ...run, revealed: true })}>
              Show answer
            </Button>
          )}
        </>
      ) : (
        <>
          <p role="status" className={`mt-1 text-sm ${run.missed.length === 0 ? "text-emerald-300" : "text-amber-300"}`}>
            {OSNF_AXES.length - run.missed.length} of {OSNF_AXES.length} recalled.
          </p>
          <ul className="mt-1 space-y-1 text-xs leading-5 text-zinc-300">
            {run.missed.map((missed) => (
              <li key={missed}>
                <span className="font-medium text-zinc-100">{OSNF_QUESTIONS[missed].label}:</span> {OSNF_QUESTIONS[missed].fix}
              </li>
            ))}
          </ul>
          <div className="mt-2 flex gap-1.5">
            {run.missed.length > 0 ? (
              <Button size="sm" type="button" onClick={openNode}>
                Open node
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" type="button" onClick={() => setRun(null)}>
              {due.length > 0 ? "Next check" : "Close"}
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
