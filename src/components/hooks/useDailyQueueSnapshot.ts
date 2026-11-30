import { useEffect } from "react";
import { hasQueueSnapshotOn, localDayKey, queueSnapshotPayload } from "../../domain/services/reviewHabits";
import { usePalaceStore } from "../../store/palaceStore";
import type { DueQueueState } from "./useDueQueue";

// Stops a second record in the same run before the first one lands in the event list.
let recordedDay: string | null = null;

/**
 * Once a local day, when every palace is loaded, log the queue's size and lateness as a
 * `review_queue_snapshot` (backlog 21). The app keeps only today's schedule; these make the history.
 */
export function useDailyQueueSnapshot({ items, pausedItems, snapshots, loading }: DueQueueState) {
  const palaces = usePalaceStore((s) => s.palaces);
  const analyticsLoaded = usePalaceStore((s) => s.analyticsLoaded);
  const analyticsEvents = usePalaceStore((s) => s.analyticsEvents);
  const recordAnalyticsEvent = usePalaceStore((s) => s.recordAnalyticsEvent);

  useEffect(() => {
    if (!analyticsLoaded || loading || palaces.length === 0 || snapshots.length < palaces.length) return;
    const nowIso = new Date().toISOString();
    const day = localDayKey(nowIso);
    if (recordedDay === day || hasQueueSnapshotOn(analyticsEvents, day)) return;
    recordedDay = day;
    void recordAnalyticsEvent({
      eventType: "review_queue_snapshot",
      eventGroup: "review",
      palaceId: null,
      payload: queueSnapshotPayload({ items, pausedItems, snapshots, nowIso }),
    });
  }, [analyticsEvents, analyticsLoaded, items, loading, palaces.length, pausedItems, recordAnalyticsEvent, snapshots]);
}
