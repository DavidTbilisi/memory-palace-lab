export type ImportedNodeDraft = {
  title: string;
  content: string;
  /** What a review asks, when the row is a card bound for a route. */
  cue?: string;
};

export type ImportParseResult = {
  rows: ImportedNodeDraft[];
  error: string | null;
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

function escapeHtml(text: string): string {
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

/** A field as plain text: Anki exports fields as HTML, with <br> for line breaks. */
function plainText(field: string): string {
  return field
    .replace(/<br\s*\/?>|<\/(div|p)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, (entity) => ENTITIES[entity] ?? entity)
    .trim();
}

const CARD_HEADERS = new Set(["cue", "front", "question", "prompt"]);

/**
 * Cards pasted or exported as text, one a line: cue, answer and an optional note, separated by
 * tabs, else semicolons, else commas (the first that the text uses). A line with one field is
 * an answer with no cue. Lines starting with # are skipped, which is how Anki writes its
 * export settings, and so is a heading row such as "front;back".
 */
export function parseCardImport(input: string): ImportParseResult {
  const lines = normalizeLineBreaks(input)
    .split("\n")
    .filter((line) => !line.startsWith("#"));
  const text = lines.join("\n");
  if (!text.trim()) return { rows: [], error: null };
  const delimiter = text.includes("\t") ? "\t" : text.includes(";") ? ";" : ",";
  const parsed = parseCsvRows(text, delimiter);
  if (parsed[0] && CARD_HEADERS.has(parsed[0][0]!.toLowerCase())) parsed.shift();

  const rows: ImportedNodeDraft[] = [];
  for (const fields of parsed) {
    const [cue, answer, ...notes] = fields.length === 1 ? ["", fields[0]!] : fields;
    const { title, content } = splitCapture([plainText(answer ?? ""), ...notes.map(plainText)].join("\n"));
    if (title) rows.push({ cue: plainText(cue ?? ""), title, content });
  }
  return { rows, error: rows.length === 0 ? "No cards found. Write one a line: cue; answer" : null };
}

function parseCsvRows(input: string, delimiter = ","): string[][] {
  const rows: string[][] = [];
  const source = normalizeLineBreaks(input);

  let currentCell = "";
  let currentRow: string[] = [];
  let inQuotes = false;

  for (let index = 0; index < source.length; index += 1) {
    const ch = source[index];

    if (ch === '"') {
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
