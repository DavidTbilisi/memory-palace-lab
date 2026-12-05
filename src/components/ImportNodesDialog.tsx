import { useEffect, useMemo, useState } from "react";
import { Upload, X } from "lucide-react";
import { createImportedMemoryNodes } from "../canvas/createMemoryShapes";
import { ankiDeckRows } from "../domain/services/ankiImport";
import { parseCardImport, parseCsvNodeImport, parseMarkdownNodeImport, type ImportParseResult } from "../domain/services/nodeImport";
import { parseDsl } from "../domain/services/palaceDsl/parser";
import { readAnkiDeck } from "../infrastructure/ankiDeck";
import { usePalaceStore } from "../store/palaceStore";
import { Button } from "./ui/button";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";

const MAX_IMPORT_ROWS = 200;
/** Decks are larger than note lists; the daily limit keeps a big one from flooding review. */
const MAX_IMPORT_CARDS = 500;

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type ImportMode = "markdown" | "csv" | "dsl" | "cards";

function parseRows(mode: ImportMode, input: string): ImportParseResult {
  if (mode === "cards") return parseCardImport(input);
  if (mode === "markdown") return parseMarkdownNodeImport(input);
  if (mode === "csv") return parseCsvNodeImport(input);
  const { snapshot, diagnostics } = parseDsl(input);
  const firstError = diagnostics.find((d) => d.severity === "error");
  return {
    rows: snapshot.nodes.map((n) => ({ title: n.title, content: n.content })),
    error: firstError ? `${firstError.code}: ${firstError.message}` : null,
  };
}

function deckSummary({ name, rows }: ImportParseResult & { name: string }): string {
  const learned = rows.filter(({ stop }) => stop?.nextReviewAt || stop?.slotSchedules).length;
  return rows.length > 0 ? `${name}\n\n${rows.length} to import, ${learned} with their schedule from Anki.` : name;
}

export function ImportNodesDialog({ open, onOpenChange }: Props) {
  const editorRef = usePalaceStore((s) => s.editorRef);
  const currentPalace = usePalaceStore((s) => s.currentPalace);
  const saveCurrent = usePalaceStore((s) => s.saveCurrent);
  const routes = usePalaceStore((s) => s.routes);
  const walkRouteId = usePalaceStore((s) => s.walkRouteId);

  const [mode, setMode] = useState<ImportMode>("markdown");
  const [rawInput, setRawInput] = useState("");
  const [selectedIndexes, setSelectedIndexes] = useState<Set<number>>(new Set());
  const [importing, setImporting] = useState(false);
  /** Where cards go; null until picked, "" for a new route. */
  const [pickedRoute, setPickedRoute] = useState<string | null>(null);
  /** An Anki deck file, in place of the text in Source. It shrinks as it is imported. */
  const [deck, setDeck] = useState<(ImportParseResult & { name: string }) | null>(null);
  const [noRoom, setNoRoom] = useState(false);
  const cardRoute = pickedRoute ?? (routes.find((route) => route.id === walkRouteId) ?? routes[0])?.id ?? "";
  const maxRows = mode === "cards" ? MAX_IMPORT_CARDS : MAX_IMPORT_ROWS;

  const openDeck = mode === "cards" ? deck : null;
  const parsed = useMemo(() => openDeck ?? parseRows(mode, rawInput), [openDeck, mode, rawInput]);
  const previewRows = useMemo(() => parsed.rows.slice(0, maxRows), [maxRows, parsed.rows]);
  const overLimitCount = Math.max(0, parsed.rows.length - maxRows);

  useEffect(() => {
    if (!open) return;
    setNoRoom(false);
    setSelectedIndexes(new Set(previewRows.map((_, index) => index)));
  }, [open, previewRows]);

  useEffect(() => {
    if (!open) {
      setRawInput("");
      setSelectedIndexes(new Set());
      setImporting(false);
      setMode("markdown");
      setPickedRoute(null);
      setDeck(null);
    }
  }, [open]);

  const selectedRows = previewRows.filter((_, index) => selectedIndexes.has(index));
  const canImport = !!currentPalace && !!editorRef && selectedRows.length > 0 && !parsed.error;

  const importNodes = async () => {
    if (!canImport || !editorRef || !currentPalace) return;
    setImporting(true);
    try {
      if (mode === "dsl") {
        const { snapshot } = parseDsl(rawInput);
        usePalaceStore.getState().applyDslSnapshot(snapshot);
      } else if (mode === "cards") {
        if (!usePalaceStore.getState().importCards(cardRoute || null, selectedRows)) {
          setNoRoom(true);
          return;
        }
      } else {
        const normalized = selectedRows.map((row) => ({
          title: row.title.trim() || "Imported node",
          content: row.content,
        }));
        createImportedMemoryNodes(editorRef, currentPalace.id, normalized);
      }
      await saveCurrent();
      if (openDeck && overLimitCount > 0) {
        setDeck({ ...openDeck, rows: openDeck.rows.slice(maxRows), skipped: 0, mediaLeftOut: 0 });
        // A new route is the active one now, so the rest of the deck goes there too.
        if (!cardRoute) setPickedRoute(null);
        return;
      }
      onOpenChange(false);
    } finally {
      setImporting(false);
    }
  };

  const onFileSelected = async (file: File | null) => {
    if (!file) return;
    if (/\.(apkg|colpkg)$/i.test(file.name)) {
      setMode("cards");
      try {
        setDeck({ name: file.name, ...ankiDeckRows(await readAnkiDeck(file)) });
      } catch (error) {
        setDeck({ name: file.name, rows: [], error: error instanceof Error ? error.message : String(error) });
      }
      return;
    }
    setDeck(null);
    const text = await file.text();
    // Anki exports .txt; a .csv holds cards only when the Cards tab is open.
    if (mode !== "cards") setMode(/\.csv$/i.test(file.name) ? "csv" : "cards");
    setRawInput(text);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 px-4">
      <div className="w-full max-w-3xl rounded-3xl border border-zinc-700 bg-zinc-950 p-5 shadow-[0_32px_120px_rgba(0,0,0,0.55)]">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-lg font-semibold text-zinc-100">Import notes</div>
            <div className="mt-1 text-xs text-zinc-500">Paste Markdown bullets, upload CSV with title/content headers, or add cards from Anki to a route.</div>
          </div>
          <Button size="icon" variant="ghost" type="button" onClick={() => onOpenChange(false)}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button size="sm" variant={mode === "markdown" ? "default" : "secondary"} type="button" onClick={() => setMode("markdown")}>
            Markdown list
          </Button>
          <Button size="sm" variant={mode === "csv" ? "default" : "secondary"} type="button" onClick={() => setMode("csv")}>
            CSV
          </Button>
          <Button size="sm" variant={mode === "dsl" ? "default" : "secondary"} type="button" onClick={() => setMode("dsl")}>
            DSL
          </Button>
          <Button size="sm" variant={mode === "cards" ? "default" : "secondary"} type="button" onClick={() => setMode("cards")}>
            Cards
          </Button>
          <Label htmlFor="import-csv-file" className="ml-auto inline-flex cursor-pointer items-center gap-2 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200">
            <Upload className="h-3.5 w-3.5" />
            Upload file
          </Label>
          <input
            id="import-csv-file"
            type="file"
            accept=".csv,.txt,.tsv,.apkg,.colpkg,text/csv,text/plain"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              void onFileSelected(file);
              event.currentTarget.value = "";
            }}
          />
        </div>

        <div className="mt-3 grid gap-3 lg:grid-cols-[1fr_1fr]">
          <div>
            <Label htmlFor="import-input">Source</Label>
            <Textarea
              id="import-input"
              value={openDeck ? deckSummary(openDeck) : rawInput}
              readOnly={!!openDeck}
              onChange={(event) => setRawInput(event.target.value)}
              className="mt-1 min-h-[280px]"
              placeholder={
                mode === "markdown"
                  ? "Example — type or paste your own bullet list here:\n\n- Hippocampus\n- Mitochondria\n- Krebs cycle"
                  : mode === "csv"
                    ? "Example — type or paste your own CSV here (keep the title,content header):\n\ntitle,content\nHippocampus,Memory formation\nATP,Energy currency"
                    : mode === "cards"
                      ? "Example — one card a line, cue then answer:\n\nCapital of Georgia; Tbilisi\nCapital of France; Paris; A note about it\n\nFrom Anki: File › Export, choose Anki Deck Package (.apkg), tick Include scheduling information, then Upload file here."
                      : "Example — type or paste your own palace DSL here:\n\n# Palace: Demo\n\n== Hippocampus\n  > Memory formation\n  -> ATP  ::1010\n\n== ATP\n  > Energy currency"
              }
            />
            {parsed.error ? <div className="mt-2 text-xs text-amber-300">{parsed.error}</div> : null}
            {openDeck ? (
              <button type="button" className="mt-2 text-xs text-zinc-400 underline" onClick={() => setDeck(null)}>
                Remove file
              </button>
            ) : null}
            {overLimitCount > 0 ? (
              <div className="mt-2 text-xs text-amber-300">
                {openDeck
                  ? `Import is limited to ${maxRows} cards at a time. This stays open for the other ${overLimitCount}.`
                  : `Import is limited to ${maxRows} nodes at a time. ${overLimitCount} additional rows are excluded: import them after this, without the rows above.`}
              </div>
            ) : null}
            {parsed.skipped ? (
              <div className="mt-2 text-xs text-amber-300">
                {parsed.skipped} {parsed.skipped === 1 ? "card has" : "cards have"} no answer text (a picture or a sound) and will be left out.
              </div>
            ) : null}
            {parsed.mediaLeftOut ? (
              <div className="mt-2 text-xs text-amber-300">
                {parsed.mediaLeftOut} {parsed.mediaLeftOut === 1 ? "picture or sound is" : "pictures or sounds are"} left out:
                not in the file (export it with Include media), over 1 MB, or a video.
              </div>
            ) : null}
            {noRoom ? (
              <div role="alert" className="mt-2 text-xs text-amber-300">
                This palace's canvas has no room for that many nodes. Nothing was imported: select fewer, or use another palace.
              </div>
            ) : null}
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label>Preview ({previewRows.length})</Label>
              {previewRows.length > 0 ? (
                <button
                  type="button"
                  className="text-xs text-zinc-400 underline"
                  onClick={() => {
                    const allSelected = selectedIndexes.size === previewRows.length;
                    if (allSelected) {
                      setSelectedIndexes(new Set());
                    } else {
                      setSelectedIndexes(new Set(previewRows.map((_, index) => index)));
                    }
                  }}
                >
                  {selectedIndexes.size === previewRows.length ? "Clear all" : "Select all"}
                </button>
              ) : null}
            </div>
            <div className="mt-1 max-h-[300px] overflow-y-auto rounded-md border border-zinc-800 bg-zinc-900/40 p-2">
              {previewRows.length === 0 ? (
                <div className="px-2 py-6 text-sm text-zinc-500">Paste or upload notes to preview imported nodes.</div>
              ) : (
                <div className="space-y-1">
                  {previewRows.map((row, index) => (
                    <label key={`${row.title}-${index}`} className="flex cursor-pointer items-start gap-2 rounded-md border border-zinc-800 bg-zinc-950/40 px-2 py-2">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={selectedIndexes.has(index)}
                        onChange={(event) => {
                          setSelectedIndexes((current) => {
                            const next = new Set(current);
                            if (event.target.checked) {
                              next.add(index);
                            } else {
                              next.delete(index);
                            }
                            return next;
                          });
                        }}
                      />
                      <div className="min-w-0">
                        {row.cue ? <div className="truncate text-xs text-zinc-400">{row.cue}</div> : null}
                        <div className="truncate text-sm text-zinc-100">{row.title}</div>
                        {row.content.trim() ? <div className="mt-0.5 truncate text-xs text-zinc-500">{mode === "cards" ? row.content.replace(/<[^>]+>/g, " ") : row.content}</div> : null}
                      </div>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-zinc-800 pt-3">
          <div className="text-xs text-zinc-500">
            {currentPalace ? `Import target: ${currentPalace.name}` : "Open a palace to import nodes."}
            {selectedRows.length > 0 ? ` Selected: ${selectedRows.length}` : ""}
          </div>
          <div className="flex items-center gap-2">
            {mode === "cards" ? (
              <label className="flex items-center gap-2 text-xs text-zinc-400">
                Add to
                <select
                  value={cardRoute}
                  onChange={(event) => setPickedRoute(event.target.value)}
                  className="h-8 max-w-44 truncate rounded-md border border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-100"
                >
                  {routes.map((route) => (
                    <option key={route.id} value={route.id}>
                      {route.name}
                    </option>
                  ))}
                  <option value="">New route</option>
                </select>
              </label>
            ) : null}
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="button" disabled={!canImport || importing} onClick={() => void importNodes()}>
              {importing ? "Importing..." : "Import selected"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
