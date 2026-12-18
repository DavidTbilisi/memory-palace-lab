import type { CardKey, Locus, PalaceSnapshot, SlotSchedule } from "../entities/types";
import { splitAtlasPath } from "./atlasHierarchy";
import { clozeCards } from "./cloze";
import { escapeHtml } from "./nodeImport";

/**
 * Palaces as an Anki deck: each stop a note in a deck named by its atlas path, palace and route,
 * each of its cards with the schedule it has here, so the reviews go on in Anki where they stopped.
 *
 * Pure: the file is written by `src-tauri/src/anki_export.rs`.
 */

/** A card's columns, named and valued as Anki has them. */
export type AnkiExportCard = {
  ord: number;
  /** 0 new, 2 review. */
  type: number;
  /** 0 new, 2 review, -1 suspended. */
  queue: number;
  /** A review card's due day, counted from `createdAt`; a new card's place in the new queue. */
  due: number;
  ivl: number;
  factor: number;
  reps: number;
  lapses: number;
  data: string;
};

export type AnkiExportNote = { kind: "basic" | "reversed" | "cloze"; deck: string; fields: string[]; cards: AnkiExportCard[] };

export type AnkiExport = {
  /** Seconds. */
  createdAt: number;
  notes: AnkiExportNote[];
  /** Pictures and sounds by the file name the notes use. */
  media: { name: string; dataUrl: string }[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

const EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/mp4": "m4a",
  "audio/webm": "webm",
};

/** "::" nests decks in Anki, so a name that holds it would split. */
const deckPart = (name: string) => name.replace(/::/g, ":").trim() || "Untitled";

// shortcut: a card on its learning steps goes as a review due the day of its next step; Anki has no minutes-apart steps to take it.
function cardOf(schedule: Locus | SlotSchedule, ord: number, createdAt: number, newPosition: () => number, suspended: boolean): AnkiExportCard {
  const known = (schedule.repetitions ?? 0) > 0 || !!schedule.lastReviewedAt;
  const nextAt = Date.parse(schedule.nextReviewAt ?? "");
  if (!known || Number.isNaN(nextAt)) {
    return { ord, type: 0, queue: suspended ? -1 : 0, due: newPosition(), ivl: 0, factor: 0, reps: 0, lapses: schedule.lapses ?? 0, data: "" };
  }
  const { stability, difficulty } = schedule;
  return {
    ord,
    type: 2,
    queue: suspended ? -1 : 2,
    due: Math.floor((nextAt - createdAt * 1000) / DAY_MS),
    ivl: Math.max(1, Math.round(schedule.interval ?? 1)),
    factor: Math.round((schedule.easeFactor ?? 2.5) * 1000),
    reps: schedule.repetitions ?? 0,
    lapses: schedule.lapses ?? 0,
    data: stability !== undefined && difficulty !== undefined ? JSON.stringify({ s: stability, d: difficulty }) : "",
  };
}

/** Every reviewed route's stops as notes. Draft routes stay out: their stops are never due here. */
export function ankiExportOf(snapshots: readonly PalaceSnapshot[], nowIso = new Date().toISOString()): AnkiExport {
  const loci = snapshots.flatMap((snap) => snap.loci);
  // Before every due day, so none counts back from it.
  const earliest = Math.min(Date.parse(nowIso), ...loci.map((locus) => Date.parse(locus.nextReviewAt ?? "")).filter((at) => !Number.isNaN(at)));
  const createdAt = (Math.floor(earliest / DAY_MS) * DAY_MS) / 1000;

  const media = new Map<string, string>();
  const fileFor = (dataUrl: string) => {
    let name = media.get(dataUrl);
    if (!name) {
      const mime = /^data:([^;,]+)/.exec(dataUrl)?.[1] ?? "";
      name = `palace-${media.size}.${EXTENSIONS[mime] ?? "bin"}`;
      media.set(dataUrl, name);
    }
    return name;
  };
  // Pictures and sounds are kept inside the note here; in Anki they are files the note names.
  const withFiles = (html: string) =>
    html
      .replace(/<p>\s*<audio\b[^>]*?\ssrc="(data:[^"]+)"[^>]*>.*?<\/audio>\s*<\/p>|<audio\b[^>]*?\ssrc="(data:[^"]+)"[^>]*>.*?<\/audio>/gis, (_, a: string | undefined, b: string | undefined) => `[sound:${fileFor((a ?? b)!)}]`)
      .replace(/(<img\b[^>]*?\ssrc=")(data:[^"]+)"/gi, (_, start: string, url: string) => `${start}${fileFor(url)}"`);

  let newCards = 0;
  const newPosition = () => ++newCards;
  const notes: AnkiExportNote[] = [];
  for (const snap of snapshots) {
    const nodes = new Map(snap.nodes.map((node) => [node.id, node]));
    for (const route of snap.routes) {
      if (route.inReview === false) continue;
      const deck = [...splitAtlasPath(snap.palace.atlasPath), snap.palace.name, route.name].map(deckPart).join("::");
      const stops = snap.loci.filter((locus) => locus.routeId === route.id).sort((a, b) => a.orderIndex - b.orderIndex);
      stops.forEach((stop, index) => {
        const node = nodes.get(stop.nodeId);
        const title = node?.title?.trim() ?? "";
        if (!title) return;
        const content = withFiles(node?.content ?? "");
        const suspended = !!stop.suspended;
        const scheduleOf = (slot: CardKey) => stop.slotSchedules?.[slot] ?? stop;
        const cloze = clozeCards(title);
        if (cloze.length > 0) {
          notes.push({
            kind: "cloze",
            deck,
            fields: [escapeHtml(title), content],
            cards: cloze.map((card) => cardOf(scheduleOf(card), Number(card.slice("cloze".length)) - 1, createdAt, newPosition, suspended)),
          });
          return;
        }
        const front = escapeHtml(stop.label.trim()) || `${escapeHtml(route.name)} · stop ${index + 1}`;
        notes.push({
          kind: stop.bothWays ? "reversed" : "basic",
          deck,
          fields: [front, content ? `${escapeHtml(title)}<br>${content}` : escapeHtml(title)],
          cards: [
            cardOf(stop, 0, createdAt, newPosition, suspended),
            ...(stop.bothWays ? [cardOf(scheduleOf("reverse"), 1, createdAt, newPosition, suspended)] : []),
          ],
        });
      });
    }
  }
  return { createdAt, notes, media: [...media].map(([dataUrl, name]) => ({ name, dataUrl })) };
}
