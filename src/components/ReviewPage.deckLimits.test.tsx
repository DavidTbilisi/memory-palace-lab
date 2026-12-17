import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { GlobalDueItem } from "../domain/services/dueQueue";
import { usePalaceStore } from "../store/palaceStore";
import { DECK_LIMITS_STORAGE_KEY, loadDeckLimits } from "../store/palaceStoreHelpers";
import { ReviewPage } from "./ReviewPage";

const item: GlobalDueItem = {
  palaceId: "p-law",
  palaceName: "Law",
  routeId: "r1",
  routeName: "Books",
  nodeId: "n1",
  locusId: "l1",
  locusLabel: "Genesis",
  nodeTitle: "First book",
  nextReviewAt: "2026-12-01T00:00:00.000Z",
  slot: null,
  dueCards: 1,
  stopNumber: 0,
  kind: "new",
};

vi.mock("./hooks/useDueQueue", () => ({
  useDueQueue: () => ({
    items: [item],
    pausedItems: [],
    heldNew: 0,
    heldReviews: 0,
    loading: false,
    streak: 0,
    reviewedToday: 0,
    dailyReviewGoal: 20,
    goalProgress: 0,
    refresh: () => {},
  }),
}));
vi.mock("./Interventions", () => ({ TopIntervention: () => null }));

afterEach(() => {
  localStorage.removeItem(DECK_LIMITS_STORAGE_KEY);
  usePalaceStore.setState({ deckLimits: loadDeckLimits() });
});

it("sets a deck's daily limit from its row, and gives it back to the device's", () => {
  usePalaceStore.setState({
    palaces: [{ id: "p-law", name: "Law", atlasPath: "Bible" }] as never,
    reviewLimits: { newPerDay: 20, reviewsPerDay: 200 },
  });
  render(<ReviewPage onOpenPalaceWorkspace={() => {}} />);

  fireEvent.click(screen.getByRole("button", { name: "Daily limit of Bible deck" }));
  const form = screen.getByRole("form", { name: "Daily limit of Bible deck" });
  // Empty fields show the device's limits, which is what an empty field keeps.
  expect(within(form).getByLabelText("Reviews a day")).toHaveAttribute("placeholder", "200");
  fireEvent.change(within(form).getByLabelText("New stops a day"), { target: { value: "5" } });
  fireEvent.click(within(form).getByRole("button", { name: "Save" }));

  expect(loadDeckLimits()).toEqual({ Bible: { newPerDay: 5, reviewsPerDay: 200 } });
  screen.getByText("5 new · 200 reviews a day");

  fireEvent.click(screen.getByRole("button", { name: "Daily limit of Bible deck" }));
  fireEvent.click(screen.getByRole("button", { name: "Use the device's limits" }));
  expect(loadDeckLimits()).toEqual({});
  screen.getByText("Bible follows the device's daily limits.");
});
