import { NoteSoundButton, NoteSounds } from "./NoteSounds";

/** The pictures kept inside HTML. Only `data:` ones: a review never fetches anything. */
function pictures(html: string): string[] {
  return [...html.matchAll(/<img\b[^>]*?\ssrc="(data:image\/[^"]+)"/gi)].map((match) => match[1]!);
}

/**
 * Pictures and sounds asked with a stop's cue (`Locus.cueMedia`); the first sound plays by itself.
 * Give it a `key` per card, so the next card's plays too. `compact` fits a bar: a thumbnail and a
 * button to play again.
 */
export function CueMedia({ html, compact = false }: { html: string | undefined; compact?: boolean }) {
  if (!html) return null;
  return (
    <div className={compact ? "flex shrink-0 items-center gap-1" : "flex flex-col items-start gap-2"}>
      {pictures(html).map((src, index) => (
        <img
          key={index}
          src={src}
          alt="Asked with the cue"
          className={compact ? "h-10 w-auto rounded" : "max-h-64 max-w-full rounded"}
        />
      ))}
      {compact ? <NoteSoundButton html={html} /> : <NoteSounds html={html} className="w-full" />}
    </div>
  );
}
