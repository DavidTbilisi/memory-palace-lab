import { useDeferredValue, useMemo, useState } from "react";
import { requestNavigation } from "../app/navigationEvents";
import {
  BROWSER_STATES,
  browserRows,
  filterBrowserRows,
  type BrowserRow,
  type BrowserState,
} from "../domain/services/cardBrowser";
import { formatGap } from "../domain/services/spacedRepetition";
import { usePalaceStore } from "../store/palaceStore";
import { useDueQueue } from "./hooks/useDueQueue";
import { ReviewTimePanel } from "./ReviewPage";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { MathText } from "./MathText";

const PAGE_SIZE = 200;
const SELECT = "h-9 rounded-md border border-zinc-700 bg-zinc-900 px-3 text-xs text-zinc-100";
const KIND_LABELS = { new: "New", learning: "Learning", review: "Known" } as const;

const stops = (count: number) => `${count} ${count === 1 ? "stop" : "stops"}`;

function stateOf(row: BrowserRow): string {
  const state = row.held === "suspended" ? "Suspended" : row.held === "skipped" ? "Skipped today" : row.draft ? "Not in review" : null;
  return [state ?? row.kinds.map((kind) => KIND_LABELS[kind]).join(", "), row.leech ? "Leech" : null].filter(Boolean).join(" · ");
}

function nextReviewOf(row: BrowserRow, nowIso: string): string {
  if (row.held === "suspended" || row.draft) return "–";
  return row.due ? "Due" : `in ${formatGap(nowIso, row.nextReviewAt)}`;
}

/** Open the stop's palace on the canvas, with its node selected and in view. */
async function openStop(row: BrowserRow) {
  if (usePalaceStore.getState().currentPalace?.id !== row.palaceId) {
    await usePalaceStore.getState().openPalace(row.palaceId);
  }
  usePalaceStore.getState().setRoutePanelOpen(false);
  usePalaceStore.getState().focusStop(row.locusId);
  requestNavigation("graph");
}

/** Every stop of every palace in one list: search, filter, and change many at once. */
export function CardBrowserPage() {
  const palaces = usePalaceStore((s) => s.palaces);
  const holdStops = usePalaceStore((s) => s.holdStops);
  const rescheduleStops = usePalaceStore((s) => s.rescheduleStops);
  const { snapshots, loading, refresh } = useDueQueue();
  const [text, setText] = useState("");
  const [palaceId, setPalaceId] = useState<string | null>(null);
  const [state, setState] = useState<BrowserState>("all");
  const [byDate, setByDate] = useState(false);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [settingTime, setSettingTime] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const rows = useMemo(() => browserRows(snapshots), [snapshots]);
  // Typing stays smooth while a long list is filtered behind it.
  const searched = useDeferredValue(text);
  const matching = useMemo(() => {
    const found = filterBrowserRows(rows, { text: searched, palaceId, state });
    return byDate ? found.sort((a, b) => Date.parse(a.nextReviewAt) - Date.parse(b.nextReviewAt)) : found;
  }, [byDate, palaceId, rows, searched, state]);
  // Only what the list shows is changed: a stop ticked earlier and filtered out since is left alone.
  const chosen = matching.filter((row) => selected.has(row.locusId));
  const nowIso = new Date().toISOString();

  const change = async (apply: (targets: { palaceId: string; locusIds: string[] }[]) => Promise<void>, done: string) => {
    setBusy(true);
    await apply(chosen.map((row) => ({ palaceId: row.palaceId, locusIds: [row.locusId] })));
    refresh();
    setBusy(false);
    setSelected(new Set());
    setSettingTime(false);
    setNotice(`${stops(chosen.length)} ${done}`);
  };
  const toggle = (locusId: string) => {
    const next = new Set(selected);
    if (!next.delete(locusId)) next.add(locusId);
    setSelected(next);
  };
  const filtered = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setShown(PAGE_SIZE);
    setNotice("");
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 pr-10">
        <Input
          type="search"
          aria-label="Search stops"
          placeholder="Search cues, answers, notes and tags"
          value={text}
          onChange={(event) => filtered(setText)(event.target.value)}
          className="min-w-52 flex-1"
        />
        <select aria-label="Palace" className={SELECT} value={palaceId ?? ""} onChange={(event) => filtered(setPalaceId)(event.target.value || null)}>
          <option value="">All palaces</option>
          {palaces.map((palace) => (
            <option key={palace.id} value={palace.id}>
              {palace.name}
            </option>
          ))}
        </select>
        <select aria-label="State" className={SELECT} value={state} onChange={(event) => filtered(setState)(event.target.value as BrowserState)}>
          {Object.entries(BROWSER_STATES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <select aria-label="Order" className={SELECT} value={byDate ? "date" : "route"} onChange={(event) => setByDate(event.target.value === "date")}>
          <option value="route">In route order</option>
          <option value="date">Next review first</option>
        </select>
      </div>

      <div className="flex min-h-8 flex-wrap items-center gap-2 text-xs text-zinc-400">
        <span aria-live="polite" data-testid="browser-count">
          {notice || (chosen.length > 0 ? `${chosen.length} of ${stops(matching.length)} selected` : loading ? "Loading…" : stops(matching.length))}
        </span>
        {chosen.length > 0 ? (
          <>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => setSettingTime(!settingTime)} aria-expanded={settingTime}>
              Set review time
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => void change((targets) => holdStops(targets, { suspended: true }), "suspended.")}
            >
              Suspend
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || !chosen.some((row) => row.held)}
              onClick={() => void change((targets) => holdStops(targets, { suspended: false, buriedUntil: null }), "back in review.")}
            >
              Resume
            </Button>
          </>
        ) : null}
      </div>
      {settingTime && chosen.length > 0 ? (
        <ReviewTimePanel
          target={stops(chosen.length)}
          onSet={(at) => change((targets) => rescheduleStops(targets, at), `up for review ${new Date(at).toLocaleString()}.`)}
          onClose={() => setSettingTime(false)}
        />
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto rounded-md border border-zinc-800">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-zinc-900 text-xs text-zinc-400">
            <tr>
              <th className="w-10 px-3 py-2">
                <input
                  type="checkbox"
                  aria-label={`Select all ${stops(matching.length)}`}
                  checked={matching.length > 0 && chosen.length === matching.length}
                  onChange={(event) => {
                    setSelected(new Set(event.target.checked ? matching.map((row) => row.locusId) : []));
                    setNotice("");
                  }}
                />
              </th>
              <th className="px-3 py-2 font-medium">Cue</th>
              <th className="px-3 py-2 font-medium">Answer</th>
              <th className="px-3 py-2 font-medium">Route</th>
              <th className="px-3 py-2 font-medium">State</th>
              <th className="px-3 py-2 font-medium">Next review</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-900">
            {matching.slice(0, shown).map((row) => (
              <tr key={row.locusId} className={selected.has(row.locusId) ? "bg-violet-950/40" : "hover:bg-zinc-900/60"}>
                <td className="px-3 py-1.5">
                  <input
                    type="checkbox"
                    aria-label={`Select ${row.cue || row.answer}`}
                    checked={selected.has(row.locusId)}
                    onChange={() => {
                      toggle(row.locusId);
                      setNotice("");
                    }}
                  />
                </td>
                <td className="max-w-64 truncate px-3 py-1.5 text-zinc-300">
                  <MathText text={row.cue || `Stop ${row.stopNumber}`} />
                </td>
                <td className="max-w-72 px-3 py-1.5">
                  <button
                    type="button"
                    title="Open it in its palace"
                    onClick={() => void openStop(row)}
                    className="block max-w-full truncate text-left text-zinc-100 underline-offset-2 hover:underline"
                  >
                    <MathText text={row.answer} />
                  </button>
                </td>
                <td className="max-w-56 truncate px-3 py-1.5 text-xs text-zinc-400">
                  {row.routeName} · {row.palaceName}
                </td>
                <td className="whitespace-nowrap px-3 py-1.5 text-xs text-zinc-400">
                  {stateOf(row)}
                  {row.cards > 1 ? ` · ${row.cards} cards` : ""}
                </td>
                <td className={`whitespace-nowrap px-3 py-1.5 text-xs ${row.due ? "text-amber-300" : "text-zinc-400"}`}>{nextReviewOf(row, nowIso)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {matching.length === 0 && !loading ? (
          <p className="p-6 text-center text-sm text-zinc-500">
            {rows.length === 0 ? "No stops yet. Put a node on a route, or import a deck." : "No stop matches."}
          </p>
        ) : null}
        {matching.length > shown ? (
          <div className="p-3 text-center">
            <Button size="sm" variant="secondary" onClick={() => setShown(shown + PAGE_SIZE)}>
              Show more ({matching.length - shown} left)
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
