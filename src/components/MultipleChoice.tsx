import { useState } from "react";
import type { Choice } from "../domain/services/multipleChoice";

const STORAGE_KEY = "mp-multiple-choice";

/** Whether this device asks with 4 answers to pick from instead of a free recall. Off unless turned on. */
export function useMultipleChoice(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === "on";
    } catch {
      return false;
    }
  });
  const save = (next: boolean) => {
    setOn(next);
    try {
      if (next) localStorage.setItem(STORAGE_KEY, "on");
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Private mode: the choice lasts for this visit.
    }
  };
  return [on, save];
}

/** The answers to pick from, numbered: on the desktop the keys 1-4 pick them too. */
export function ChoiceButtons({
  choices,
  onPick,
  compact = false,
}: {
  choices: Choice[];
  onPick: (choice: Choice, at: number) => void;
  compact?: boolean;
}) {
  return (
    <div className={compact ? "flex min-w-0 flex-1 flex-wrap justify-end gap-1" : "grid grid-cols-2 gap-2"}>
      {choices.map((choice, at) => (
        <button
          key={choice.locusId}
          type="button"
          title={choice.text}
          aria-label={`${at + 1}: ${choice.text || "picture"}`}
          onClick={(event) => onPick(choice, event.timeStamp)}
          className={
            compact
              ? "flex h-8 max-w-40 min-w-0 items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-100 hover:bg-zinc-800"
              : "flex min-h-14 flex-col items-center justify-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 p-2 text-base text-zinc-100"
          }
        >
          {compact ? <span className="text-zinc-500">{at + 1}</span> : null}
          {choice.image ? (
            <img src={choice.image} alt="" className={compact ? "h-6 w-6 object-contain" : "max-h-24 object-contain"} />
          ) : null}
          {choice.text ? <span className={compact ? "truncate" : undefined}>{choice.text}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Whether the pick was right, and which one it was when not. */
export function ChoiceResult({ picked, rightId }: { picked: Choice; rightId: string }) {
  if (picked.locusId === rightId) return <span className="font-medium text-emerald-300">✓ Right choice</span>;
  return <span className="font-medium text-rose-300">✗ You chose {picked.text || "another picture"}</span>;
}
