import type { CardKey, Locus, RecallRating } from "../entities/types";
import { clozeCards } from "./cloze";

export type ImportedNodeDraft = {
  title: string;
  content: string;
  /** What a review asks, when the row is a card bound for a route. */
  cue?: string;
  /** What its stop starts with instead of a new card's schedule, for a card learned elsewhere. */
  stop?: Partial<Locus>;
  /** Reviews it had elsewhere, oldest first, for the stop's history; `slot` null is its main card. */
  history?: { at: string; rating: RecallRating; slot: CardKey | null }[];
};

export type ImportParseResult = {
  rows: ImportedNodeDraft[];
  error: string | null;
  /** Cards left out because they have no answer text, such as an answer that is only a picture. */
  skipped?: number;
  /** Pictures and sounds a deck's cards use that it does not hold, or that are over 1 MB. */
  mediaLeftOut?: number;
};

function normalizeLineBreaks(input: string) {
  return input.replace(/\r\n?/g, "\n");
}

export function parseMarkdownNodeImport(input: string): ImportParseResult {
  const rows: ImportedNodeDraft[] = [];
  const lines = normalizeLineBreaks(input).split("\n");

  for (const rawLine of lines) {
    const match = rawLine.match(/^\s*[-*]\s+(.+)$/);
    if (!match) continue;
    const value = match[1]?.trim();
    if (!value) continue;
    rows.push({
      title: value,
      content: "",
    });
  }

  return {
    rows,
    error: null,
  };
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Typed text as a node: its first line is the title, the rest its note, one paragraph a line. */
export function splitCapture(text: string): { title: string; content: string } {
  const lines = text.trim().split(/\r?\n/);
  const title = lines[0]?.trim() ?? "";
  const content = lines
    .slice(1)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
  return { title, content };
}

const ENTITIES: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

/** A field as plain text: Anki exports fields as HTML, with <br> or a <div> for a line break. */
function plainText(field: string): string {
  return field
    .replace(/<br\s*\/?>|<\/?(div|p|li)\b[^>]*>/gi, "\n")
    .replace(/<[a-z/!][^>]*>|\[sound:[^\]]*\]/gi, "")
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity)
    .trim();
}

/** A note's fields as a card: cue, answer and the rest as its note. Null when the answer has no text. */
export function cardDraft(fields: readonly string[]): ImportedNodeDraft | null {
  const sentence = plainText(fields[0] ?? "").replace(/\s+/g, " ");
  // A cloze note is its own question and answer; its other fields are the note.
  const [cue, answer, ...notes] =
    clozeCards(sentence).length > 0 ? ["", escapeHtml(sentence), ...fields.slice(1)] : fields.length === 1 ? ["", fields[0]!] : fields;
  const { title, content } = splitCapture([plainText(answer ?? ""), ...notes.map(plainText)].join("\n"));
  // A stop's label is one line.
  return title ? { cue: plainText(cue ?? "").replace(/\s+/g, " "), title, content } : null;
}

const CARD_HEADERS = new Set(["cue", "front", "question", "prompt"]);

/**
 * Cards pasted or exported as text, one a line: cue, answer and an optional note, separated by
 * tabs, else by semicolons or commas, whichever is on more lines (a cloze sentence keeps its commas). A line with one field is an
 * answer with no cue, and a line that starts with a cloze sentence is that sentence and its note. Lines starting with # are skipped: that is how Anki writes its export
 * settings, which also name the columns that are not part of the card (its id, note type, deck
 * and tags). A heading row such as "front;back" is skipped too.
 */
export function parseCardImport(input: string): ImportParseResult {
  const all = normalizeLineBreaks(input).split("\n");
  const lines = all.filter((line) => !line.startsWith("#"));
  const text = lines.join("\n");
  if (!text.trim()) return { rows: [], error: null };
  const notCard = new Set(all.map((line) => Number(/^#(?:guid|notetype|deck|tags) column:(\d+)/i.exec(line)?.[1]) - 1));
  const linesWith = (mark: string) => lines.filter((line) => line.includes(mark)).length;
  const delimiter = text.includes("\t") ? "\t" : linesWith(";") > 0 && linesWith(";") >= linesWith(",") ? ";" : clozeCards(text).length > 0 ? "\t" : ",";
  const parsed = parseCsvRows(text, delimiter).map((fields) => fields.filter((_, index) => !notCard.has(index)));
  if (parsed[0] && CARD_HEADERS.has((parsed[0][0] ?? "").toLowerCase())) parsed.shift();

  const rows = parsed.flatMap((fields) => cardDraft(fields) ?? []);
  return {
    rows,
    error: rows.length === 0 ? "No cards found. Write one a line: cue; answer" : null,
    skipped: parsed.length - rows.length,
  };
}

function parseCsvRows(input: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  const source = normalizeLineBreaks(input);

  let currentCell = "";
  let currentRow: string[] = [];
  let inQuotes = false;

  for (let index = 0; index < source.length; index += 1) {
    const ch = source[index];

    // A quote opens a field only at its start; inside one, as in 5" pipe, it is a character.
    if (ch === '"' && (inQuotes || currentCell.trim() === "")) {
      if (inQuotes && source[index + 1] === '"') {
        currentCell += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (ch === delimiter && !inQuotes) {
      currentRow.push(currentCell.trim());
      currentCell = "";
      continue;
    }

    if (ch === "\n" && !inQuotes) {
      currentRow.push(currentCell.trim());
      rows.push(currentRow);
      currentRow = [];
      currentCell = "";
      continue;
    }

    currentCell += ch;
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    rows.push(currentRow);
  }

  return rows.filter((row) => row.some((cell) => cell.length > 0));
}

export function parseCsvNodeImport(input: string): ImportParseResult {
  if (!input.trim()) {
    return { rows: [], error: null };
  }

  const rows = parseCsvRows(input);
  if (rows.length === 0) {
    return { rows: [], error: null };
  }

  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const titleIndex = header.indexOf("title");
  const contentIndex = header.indexOf("content");

  if (titleIndex < 0 || contentIndex < 0) {
    return {
      rows: [],
      error: "CSV must include a header row with title and content columns.",
    };
  }

  const parsed: ImportedNodeDraft[] = [];
  for (let index = 1; index < rows.length; index += 1) {
    const row = rows[index] ?? [];
    const title = (row[titleIndex] ?? "").trim();
    const content = (row[contentIndex] ?? "").trim();
    if (!title && !content) continue;
    parsed.push({
      title: title || `Imported node ${parsed.length + 1}`,
      content,
    });
  }

  return {
    rows: parsed,
    error: null,
  };
}
