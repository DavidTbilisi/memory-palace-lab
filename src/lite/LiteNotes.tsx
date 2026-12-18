import { useEffect, useRef, useState } from "react";
import { sanitizeContentHtml } from "../components/sanitizeContentHtml";
import { loadCaptureRoutes, loadInboxNotes, type CaptureRoute } from "./inbox";
import { Loading } from "./Loading";
import { SwipeToDelete } from "./SwipeToDelete";

const ROUTE_KEY = "mp.liteAddRoute";
const FIELD =
  "w-full rounded-md border border-zinc-800 bg-zinc-900 p-3 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500 focus:outline-none";

/**
 * Quick add: a card goes straight onto a route as its next stop, a plain note into the Inbox
 * palace. The form stays put after a save, ready for the next one.
 */
export function LiteNotes({ version }: { version: number }) {
  const [routes, setRoutes] = useState<CaptureRoute[]>([]);
  // The last route used, so a run of cards for one route needs no picking. "" is the Inbox.
  const [routeId, setRouteId] = useState(() => localStorage.getItem(ROUTE_KEY) ?? "");
  const [search, setSearch] = useState("");
  const [cue, setCue] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const cueRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Awaited<ReturnType<typeof loadInboxNotes>> | null>(null);
  const [saved, setSaved] = useState(0);

  useEffect(() => {
    // Warm the capture code while the note is being typed, so Save is instant.
    void import("./inboxCapture");
  }, []);

  useEffect(() => {
    let live = true;
    void loadInboxNotes().then((loaded) => live && setNotes(loaded));
    return () => {
      live = false;
    };
  }, [version, saved]);

  useEffect(() => {
    let live = true;
    void loadCaptureRoutes().then((loaded) => live && setRoutes(loaded));
    return () => {
      live = false;
    };
  }, [version]);

  // A remembered route that has since been deleted falls back to the Inbox.
  const route = routes.find((candidate) => candidate.routeId === routeId) ?? null;
  const pickRoute = (id: string) => {
    setRouteId(id);
    localStorage.setItem(ROUTE_KEY, id);
  };
  const matching = (value: string) => {
    const q = value.trim().toLowerCase();
    return routes.filter((candidate) => `${candidate.palaceName} › ${candidate.routeName}`.toLowerCase().includes(q));
  };
  const matches = matching(search);
  // The picked route stays listed, so the picker never shows a route it is not set to.
  const listed = route && !matches.includes(route) ? [route, ...matches] : matches;
  const searchFor = (value: string) => {
    setSearch(value);
    const found = matching(value);
    // One match is picked straight away: no second tap into the list.
    if (value.trim() && found.length === 1) pickRoute(found[0]!.routeId);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setDone(null);
    try {
      const { captureToInbox, captureStop } = await import("./inboxCapture");
      if (route) {
        const number = await captureStop(text, cue, route);
        setDone(`Added as stop ${number} of ${route.routeName}.`);
      } else await captureToInbox(text);
      setText("");
      setCue("");
      setSaved((n) => n + 1);
      cueRef.current?.focus();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="flex flex-col gap-2 border-b border-zinc-800 p-3">
        {routes.length > 0 ? (
          <input
            type="search"
            value={search}
            onChange={(event) => searchFor(event.target.value)}
            placeholder={`Find a route (${routes.length})`}
            aria-label="Find a route"
            className={FIELD}
          />
        ) : null}
        <select
          value={route ? route.routeId : ""}
          onChange={(event) => pickRoute(event.target.value)}
          aria-label="Add to"
          className={FIELD}
        >
          <option value="">Inbox: a note to place later</option>
          {listed.map((candidate) => (
            <option key={candidate.routeId} value={candidate.routeId}>
              {candidate.palaceName} › {candidate.routeName}
            </option>
          ))}
        </select>
        {route ? (
          <input
            ref={cueRef}
            value={cue}
            onChange={(event) => setCue(event.target.value)}
            placeholder="Cue: the question, or the place"
            aria-label="Cue"
            className={FIELD}
          />
        ) : null}
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={4}
          placeholder={
            route ? "First line is the answer.\nThe rest is its note." : "First line is the title.\nThe rest is the note."
          }
          aria-label={route ? "Answer" : "New note"}
          className={`${FIELD} resize-none`}
        />
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving || !text.trim()}
            className="h-11 rounded-md bg-violet-600 px-5 text-sm font-medium text-white disabled:opacity-40"
          >
            {saving ? "Saving…" : route ? "Add stop" : "Save to Inbox"}
          </button>
          {error ? (
            <span className="text-sm text-red-300">{error}</span>
          ) : done ? (
            <span className="text-sm text-emerald-300">{done}</span>
          ) : null}
        </div>
      </div>
      <h2 className="px-4 pt-3 text-xs uppercase tracking-wide text-zinc-500">In the Inbox</h2>
      {!notes ? (
        <Loading />
      ) : notes.length === 0 ? (
        <p className="px-4 py-3 text-sm text-zinc-500">Nothing yet. Notes wait here until you place them on the desktop.</p>
      ) : (
        <ul className="divide-y divide-zinc-900">
          {notes.map((note) => (
            <SwipeToDelete
              key={note.id}
              name={note.title}
              onDelete={async () => {
                const { deleteInboxNote } = await import("./inboxCapture");
                await deleteInboxNote(note.palaceId, note.id);
                setSaved((n) => n + 1);
              }}
            >
              <div className="px-4 py-3">
                <p className="text-sm text-zinc-100">{note.title}</p>
                {note.content ? (
                  <div
                    className="prose-sm mt-1 text-sm text-zinc-400"
                    dangerouslySetInnerHTML={{ __html: sanitizeContentHtml(note.content) }}
                  />
                ) : null}
              </div>
            </SwipeToDelete>
          ))}
        </ul>
      )}
    </div>
  );
}
