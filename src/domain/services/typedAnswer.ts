import type { CardKey } from "../entities/types";
import { clozeAnswer, isClozeCard, withoutClozeMarks } from "./cloze";
import { parseTimelineDate } from "./timeline";

/**
 * Typing an answer before revealing it: what a card expects, and how what was typed differs from
 * it. The check only shows the difference; the learner still rates the card.
 *
 * Pure: no React, no store.
 */

/** A run of characters that are, or are not, in both what was typed and the answer. */
export type TypedPart = { text: string; same: boolean };

export type TypedCheck = {
  correct: boolean;
  /** What was typed; a part that is not `same` does not belong. */
  typed: TypedPart[];
  /** The answer; a part that is not `same` was left out. */
  expected: TypedPart[];
};

/**
 * What to type for a card: the node's title, the date for an Event → date card, the missing
 * words of a cloze card, or the stop's label for a reverse card. Null when there is nothing to
 * compare with: a node without a title, or a Failure card, whose answer is an explanation.
 */
export function typedAnswerFor(slot: CardKey | null, title: string, date?: string | null, label = ""): string | null {
  if (slot === "failure") return null;
  if (slot === "reverse") return label.trim() || null;
  if (isClozeCard(slot)) return clozeAnswer(title, slot) || null;
  return (slot === "eventToDate" && date?.trim()) || withoutClozeMarks(title).trim() || null;
}

/** One spelling for what a keyboard varies on its own: spacing, curly quotes, composed accents. */
function tidy(text: string): string {
  return text.normalize("NFC").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
}

function parts(chars: readonly string[], same: readonly boolean[]): TypedPart[] {
  const runs: TypedPart[] = [];
  chars.forEach((char, at) => {
    const last = runs[runs.length - 1];
    if (last && last.same === same[at]) last.text += char;
    else runs.push({ text: char, same: same[at]! });
  });
  return runs;
}

/**
 * Compare what was typed with the answer. Capitals, spacing and curly quotes do not count as
 * mistakes; accents and punctuation do, since in a word or a formula they are the answer. A date
 * is right however it is written: "490 bc" is "490 BCE".
 */
export function checkTypedAnswer(typed: string, expected: string, slot: CardKey | null = null): TypedCheck {
  const a = Array.from(tidy(typed));
  const b = Array.from(tidy(expected));
  const lower = (char: string) => char.toLowerCase();
  const x = a.map(lower);
  const y = b.map(lower);
  const date = slot === "eventToDate" ? parseTimelineDate(typed)?.label : undefined;
  if (x.join("") === y.join("") || (date && date === parseTimelineDate(expected)?.label)) {
    const whole = (chars: string[]) => [{ text: chars.join(""), same: true }];
    return { correct: true, typed: whole(a), expected: whole(b) };
  }

  // Longest common subsequence: common[i][j] is its length for x from i and y from j.
  const common = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      common[i]![j] = x[i] === y[j] ? common[i + 1]![j + 1]! + 1 : Math.max(common[i + 1]![j]!, common[i]![j + 1]!);
    }
  }
  const sameA = x.map(() => false);
  const sameB = y.map(() => false);
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    if (x[i] === y[j]) {
      sameA[i++] = true;
      sameB[j++] = true;
    } else if (common[i + 1]![j]! >= common[i]![j + 1]!) i++;
    else j++;
  }
  return { correct: false, typed: parts(a, sameA), expected: parts(b, sameB) };
}
