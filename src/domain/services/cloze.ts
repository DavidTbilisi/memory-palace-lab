import type { ClozeCard } from "../entities/types";

/**
 * Cloze deletion, in Anki's own marks so a deck needs no translation: "{{c1::Tbilisi}} is the
 * capital of {{c2::Georgia::country}}" is two cards, one for each number, with an optional hint
 * after a second "::". Two blanks with one number are asked together.
 *
 * Pure: no React, no store.
 */

// shortcut: a cloze inside a cloze is not read, add a real parser if a deck needs it.
const CLOZE = /\{\{c([1-9]\d{0,2})::((?:(?!\}\}).)+?)(?:::((?:(?!\}\}).)*))?\}\}/g;

export function isClozeCard(card: string | null | undefined): card is ClozeCard {
  return !!card && /^cloze[1-9]\d{0,2}$/.test(card);
}

const cardOf = (number: string | undefined) => `cloze${Number(number)}` as ClozeCard;

/** The cloze cards a title holds, by number. */
export function clozeCards(title: string): ClozeCard[] {
  const numbers = new Set([...title.matchAll(CLOZE)].map((match) => Number(match[1])));
  return [...numbers].sort((a, b) => a - b).map((number) => cardOf(String(number)));
}

/** A title as it reads, with every blank filled in. */
export function withoutClozeMarks(title: string): string {
  return title.replace(CLOZE, "$2");
}

/** The words one card hides, in order. */
export function clozeAnswer(title: string, card: ClozeCard): string {
  return [...title.matchAll(CLOZE)].filter((match) => cardOf(match[1]) === card).map((match) => match[2]).join(", ");
}

/** What one cloze card asks and answers: its blanks are open, every other one is filled in. */
export function clozeCardText(card: ClozeCard, title: string, note = ""): { cue: string; prompt: string; answer: string } {
  return {
    cue: title.replace(CLOZE, (_, number: string, words: string, hint?: string) =>
      cardOf(number) === card ? `[${hint?.trim() || "…"}]` : words,
    ),
    prompt: "Fill in the blank, then reveal.",
    answer: [clozeAnswer(title, card), withoutClozeMarks(title), note].filter(Boolean).join(" — "),
  };
}
