import { clozeCardText, isClozeCard } from "../domain/services/cloze";
import { confusionNeighbours } from "../domain/services/confusion";
import type { DueQueueSnapshot, GlobalDueItem } from "../domain/services/dueQueue";
import {
  isSlotFilled,
  isTimelineCard,
  nedfCardText,
  normalizeNedf,
  reverseCardText,
  timelineCardText,
  type NedfCardText,
} from "../domain/services/nedf";
import { hiddenStopCue } from "../domain/services/walkReveal";

function textOf(html: string): string {
  return new DOMParser().parseFromString(html, "text/html").body.textContent?.trim() ?? "";
}

/** What a due stop asks and answers: the same card text the walk shows, from the saved rows. */
export function cardFor(item: GlobalDueItem, snap: Pick<DueQueueSnapshot, "nodes" | "edges">): NedfCardText {
  const titleOf = (id: string) => snap.nodes.find((node) => node.id === id)?.title ?? "";
  const node = snap.nodes.find((candidate) => candidate.id === item.nodeId);
  const title = node?.title || "Untitled node";
  const nedf = normalizeNedf(node?.nedf);
  const timeline =
    node?.storeRole === "event" && node.address ? { date: node.address, dateImage: null } : null;
  const neighbour = confusionNeighbours(snap.edges ?? [], item.nodeId)
    .map(titleOf)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))[0];
  const content = textOf(node?.content ?? "");
  if (isClozeCard(item.slot)) return clozeCardText(item.slot, title, content);
  if (item.slot === "reverse") return reverseCardText(title, item.locusLabel, content);
  const card = isTimelineCard(item.slot)
    ? timeline
      ? timelineCardText(item.slot, { title, ...timeline })
      : null
    : item.slot && isSlotFilled(nedf, item.slot)
      ? nedfCardText(item.slot, nedf!, title, neighbour)
      : null;
  if (card) return card;
  return {
    cue: hiddenStopCue(item.locusLabel),
    prompt: "Recall what is stored here and what it means, then reveal.",
    answer: [title, content].filter(Boolean).join(" — "),
  };
}
