import type { CardKey } from "../domain/entities/types";
import { checkTypedAnswer, type TypedPart } from "../domain/services/typedAnswer";

/** Props for a field an answer is typed into: the keyboard must not suggest or correct it. */
export const TYPED_ANSWER_FIELD = {
  type: "text",
  name: "answer",
  "aria-label": "Type the answer (optional)",
  placeholder: "Type the answer (optional)",
  maxLength: 500,
  autoComplete: "off",
  autoCorrect: "off",
  autoCapitalize: "off",
  spellCheck: false,
} as const;

function Marked({ parts, wrong }: { parts: TypedPart[]; wrong: string }) {
  return parts.map((part, at) => (
    <span key={at} className={part.same ? undefined : wrong}>
      {part.text}
    </span>
  ));
}

/** What was typed against the answer: letters that do not belong struck out, missed ones underlined. */
export function TypedAnswerResult({ typed, expected, slot }: { typed: string; expected: string; slot: CardKey | null }) {
  const check = checkTypedAnswer(typed, expected, slot);
  if (check.correct) return <span className="font-medium text-emerald-300">✓ Correct</span>;
  return (
    <span data-testid="typed-answer-diff">
      <span className="font-medium text-rose-300">✗ You typed </span>
      <Marked parts={check.typed} wrong="text-rose-300 line-through" />
      {" → "}
      <Marked parts={check.expected} wrong="text-amber-300 underline" />
    </span>
  );
}
