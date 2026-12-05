import { Volume2 } from "lucide-react";
import { useRef } from "react";
import { noteSounds } from "../domain/services/noteSounds";
import { Button } from "./ui/button";

/** A revealed note's sounds; the first plays by itself. Give it a `key` per card, so the next card's plays too. */
export function NoteSounds({ html, className }: { html: string | undefined; className?: string }) {
  return noteSounds(html).map((src, index) => (
    <audio key={index} controls autoPlay={index === 0} src={src} aria-label="Sound in the note" className={className} />
  ));
}

/** The same, as one small button that plays them again, for a bar with no room for a player. */
export function NoteSoundButton({ html }: { html: string | undefined }) {
  const first = useRef<HTMLAudioElement>(null);
  const sounds = noteSounds(html);
  if (sounds.length === 0) return null;
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      aria-label="Play the sound again"
      className="shrink-0"
      onClick={() => {
        if (!first.current) return;
        first.current.currentTime = 0;
        void first.current.play();
      }}
    >
      <Volume2 className="h-4 w-4" />
      <audio ref={first} autoPlay src={sounds[0]} aria-label="Sound in the note" />
    </Button>
  );
}
