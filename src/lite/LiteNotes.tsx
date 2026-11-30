import { useEffect, useState } from "react";
import type { MemoryNode } from "../domain/entities/types";
import { sanitizeContentHtml } from "../components/sanitizeContentHtml";
import { loadInboxNotes } from "./inbox";
import { Loading } from "./Loading";

/** Quick capture into the Inbox palace, and what is already waiting there. */
export function LiteNotes({ version }: { version: number }) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<MemoryNode[] | null>(null);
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

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const { captureToInbox } = await import("./inboxCapture");
      await captureToInbox(text);
      setText("");
      setSaved((n) => n + 1);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="flex flex-col gap-2 border-b border-zinc-800 p-3">
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={4}
          placeholder={"First line is the title.\nThe rest is the note."}
          aria-label="New note"
          className="w-full resize-none rounded-md border border-zinc-800 bg-zinc-900 p-3 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-violet-500 focus:outline-none"
        />
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving || !text.trim()}
            className="h-11 rounded-md bg-violet-600 px-5 text-sm font-medium text-white disabled:opacity-40"
          >
            {saving ? "Saving…" : "Save to Inbox"}
          </button>
          {error ? <span className="text-sm text-red-300">{error}</span> : null}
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
            <li key={note.id} className="px-4 py-3">
              <p className="text-sm text-zinc-100">{note.title}</p>
              {note.content ? (
                <div
                  className="prose-sm mt-1 text-sm text-zinc-400"
                  dangerouslySetInnerHTML={{ __html: sanitizeContentHtml(note.content) }}
                />
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
