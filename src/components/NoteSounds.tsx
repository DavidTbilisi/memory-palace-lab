import { noteSounds } from "../domain/services/noteSounds";

/** A revealed note's sounds; the first plays by itself. Give it a `key` per card, so the next card's plays too. */
export function NoteSounds({ html, className }: { html: string | undefined; className?: string }) {
  return noteSounds(html).map((src, index) => (
    <audio key={index} controls autoPlay={index === 0} src={src} aria-label="Sound in the note" className={className} />
  ));
}
