import type { CardKey, Locus, MemoryNode } from "../entities/types";

/** One answer to pick: a stop's node (its title and picture) or, on a reverse card, its cue. */
export type Choice = { locusId: string; text: string; image: string | null };

/** The node's picture: the first one in its note (a deck's pictures land there), else its image URL. */
export function pictureOf(node: Pick<MemoryNode, "content" | "imageUrl"> | undefined): string | null {
  const match = node?.content.match(/<img\b[^>]*?\ssrc=(?:"([^"]+)"|'([^']+)')/i);
  return match?.[1] ?? match?.[2] ?? node?.imageUrl ?? null;
}

/** The note's first phrase: its first line, up to " · " or " — ". Tags and the common entities go. */
function firstPhraseOf(html: string): string {
  const line = html
    .split(/<br\s*\/?>|<\/(?:p|div|li|h\d)>|\n/i)
    .map((part) =>
      part
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .trim(),
    )
    .find(Boolean);
  return line?.split(/ · | — /)[0]?.trim() ?? "";
}

/** The same order for the same seed, so a card's choices hold still while it is asked. */
function seededRandom(seed: string): () => number {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * What a choice says: the node's title, or the note's first phrase when the cue gives the title away:
 * a number in a number palace (its image), or a stop labelled with its own node's title (its meaning).
 */
function textOf(node: MemoryNode | undefined, meaning: boolean): string {
  const title = node?.title.trim() ?? "";
  return meaning || /^\d+$/.test(title) ? firstPhraseOf(node?.content ?? "") : title;
}

/**
 * Up to 4 answers to pick from: the right one and others from the same route, then the rest of the
 * palace. Only a plain stop (pick the node) and a reverse card (pick the cue) have them; other cards,
 * or a palace with nothing else to offer, get null.
 */
export function choicesFor(
  asked: { locusId: string; routeId: string; slot: CardKey | null | undefined },
  loci: readonly Locus[],
  nodes: readonly MemoryNode[],
  seed: string,
): Choice[] | null {
  if (asked.slot && asked.slot !== "reverse") return null;
  const askedLocus = loci.find((locus) => locus.id === asked.locusId);
  if (!askedLocus) return null;
  const nodeOf = (locus: Locus) => nodes.find((candidate) => candidate.id === locus.nodeId);
  const cue = askedLocus.label?.trim().toLowerCase();
  const cueIsTitle = !!cue && cue === nodeOf(askedLocus)?.title.trim().toLowerCase();
  const choiceOf = (locus: Locus): Choice => {
    const node = nodeOf(locus);
    return asked.slot === "reverse"
      ? { locusId: locus.id, text: locus.label?.trim() ?? "", image: null }
      : { locusId: locus.id, text: textOf(node, cueIsTitle), image: pictureOf(node) };
  };
  const right = choiceOf(askedLocus);
  // Two buttons with the same words would both be right; a picture tells apart only wordless ones.
  const keyOf = (choice: Choice) => choice.text.toLowerCase() || `picture:${choice.image}`;
  if (!right.text && !right.image) return null;
  const random = seededRandom(seed);
  const others = loci.filter((locus) => locus.id !== asked.locusId);
  const pool = [
    ...shuffled(others.filter((locus) => locus.routeId === asked.routeId), random),
    ...shuffled(others.filter((locus) => locus.routeId !== asked.routeId), random),
  ];
  const seen = new Set([keyOf(right)]);
  const wrong: Choice[] = [];
  for (const locus of pool) {
    if (wrong.length === 3) break;
    const choice = choiceOf(locus);
    if ((!choice.text && !choice.image) || seen.has(keyOf(choice))) continue;
    seen.add(keyOf(choice));
    wrong.push(choice);
  }
  return wrong.length ? shuffled([right, ...wrong], random) : null;
}
