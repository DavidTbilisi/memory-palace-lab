import type { RecallRating } from "../domain/entities/types";

export type FlightRating = { palaceId: string; palaceName: string; rating: RecallRating };

/** The rating buttons' colours, stepped so neighbours stay apart for colour-blind eyes on zinc-900. */
const RATINGS: { rating: RecallRating; label: string; color: string }[] = [
  { rating: "again", label: "Again", color: "#e11d48" },
  { rating: "hard", label: "Hard", color: "#d97706" },
  { rating: "good", label: "Good", color: "#10b981" },
  { rating: "easy", label: "Easy", color: "#0284c7" },
];

const countRatings = (ratings: readonly FlightRating[]) =>
  RATINGS.map((kind) => ({ ...kind, count: ratings.filter(({ rating }) => rating === kind.rating).length }));

function RatingBar({ name, ratings }: { name: string; ratings: readonly FlightRating[] }) {
  const parts = countRatings(ratings).filter(({ count }) => count > 0);
  const summary = parts.map(({ label, count }) => `${count} ${label}`).join(", ");
  return (
    <div role="img" aria-label={`${name}: ${summary}`} title={`${name}: ${summary}`} className="flex h-5 min-w-0 flex-1 items-center gap-0.5">
      {parts.map(({ rating, color, count }) => (
        <span key={rating} className="h-2 rounded-full" style={{ flex: `${count} 0 0`, background: color }} />
      ))}
    </div>
  );
}

/** How a finished flight went: its ratings in all, and for each palace when it crossed more than one. */
export function FlightResults({ ratings, emojis }: { ratings: readonly FlightRating[]; emojis: ReadonlyMap<string, string> }) {
  const palaces = [...new Map(ratings.map(({ palaceId, palaceName }) => [palaceId, palaceName]))];
  return (
    <div data-testid="flight-results" className="mt-2 flex flex-col gap-1 text-xs text-zinc-300">
      <ul className="flex flex-wrap gap-x-4">
        {countRatings(ratings).map(({ rating, label, color, count }) => (
          <li key={rating} className="flex items-center gap-1.5">
            <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: color }} />
            {label} {count}
          </li>
        ))}
      </ul>
      <RatingBar name="All cards" ratings={ratings} />
      {palaces.length > 1 &&
        palaces.map(([id, name]) => {
          const own = ratings.filter(({ palaceId }) => palaceId === id);
          return (
            <div key={id} className="flex items-center gap-2">
              <span className="w-32 shrink-0 truncate">
                {emojis.get(id)} {name}
              </span>
              <RatingBar name={name} ratings={own} />
              <span className="w-6 shrink-0 text-right tabular-nums text-zinc-400">{own.length}</span>
            </div>
          );
        })}
    </div>
  );
}
