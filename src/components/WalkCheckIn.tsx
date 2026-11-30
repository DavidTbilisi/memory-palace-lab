import { X } from "lucide-react";
import { energyIsFresh, QUIT_REASON_LABELS, QUIT_REASONS } from "../domain/services/reviewHabits";
import { usePalaceStore } from "../store/palaceStore";
import { Button } from "./ui/button";

const ROW = "flex min-w-0 flex-wrap items-center gap-2 border-b border-sky-800/50 bg-sky-950/30 px-2 py-1 text-xs text-sky-100";

function SkipButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      size="sm"
      variant="ghost"
      type="button"
      aria-label={label}
      title={label}
      className="h-7 w-7 shrink-0 px-0 text-sky-200/80"
      onClick={onClick}
    >
      <X className="h-3.5 w-3.5" />
    </Button>
  );
}

/**
 * Two one-tap questions around a walk (backlog 21): energy as it starts, and why it stopped when
 * it is closed early. Neither blocks anything; skipping logs nothing.
 */
export function WalkCheckIn() {
  const walkOpen = usePalaceStore((s) => s.walkOpen);
  const walkEnergy = usePalaceStore((s) => s.walkEnergy);
  const quitPrompt = usePalaceStore((s) => s.walkQuitPrompt);
  const rateWalkEnergy = usePalaceStore((s) => s.rateWalkEnergy);
  const explainWalkQuit = usePalaceStore((s) => s.explainWalkQuit);

  if (walkOpen && !energyIsFresh(walkEnergy)) {
    return (
      <div role="region" aria-label="Energy check-in" data-testid="walk-energy" className={ROW}>
        <span>Energy right now?</span>
        {[1, 2, 3, 4, 5].map((value) => (
          <Button
            key={value}
            size="sm"
            variant="outline"
            type="button"
            className="h-7 w-7 px-0 text-xs"
            aria-label={`Energy ${value} of 5`}
            onClick={() => rateWalkEnergy(value)}
          >
            {value}
          </Button>
        ))}
        <span className="text-sky-200/60">1 drained · 5 sharp</span>
        <SkipButton label="Skip the energy question" onClick={() => rateWalkEnergy(null)} />
      </div>
    );
  }

  if (!walkOpen && quitPrompt) {
    return (
      <div role="region" aria-label="Why the walk stopped" data-testid="walk-quit" className={ROW}>
        <span>
          Stopped at {quitPrompt.stepIndex + 1}/{quitPrompt.routeLength}. Why?
        </span>
        {QUIT_REASONS.map((reason) => (
          <Button
            key={reason}
            size="sm"
            variant="ghost"
            type="button"
            className="h-7 px-2 text-xs text-sky-100"
            onClick={() => explainWalkQuit(reason)}
          >
            {QUIT_REASON_LABELS[reason]}
          </Button>
        ))}
        <SkipButton label="Dismiss" onClick={() => explainWalkQuit(null)} />
      </div>
    );
  }

  return null;
}
