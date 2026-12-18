import { afterEach, expect, it } from "vitest";
import { usePalaceStore } from "./palaceStore";
import { DECK_LIMITS_STORAGE_KEY, loadDeckLimits, loadReviewLimits, REVIEW_LIMITS_STORAGE_KEY } from "./palaceStoreHelpers";

afterEach(() => {
  localStorage.removeItem(REVIEW_LIMITS_STORAGE_KEY);
  localStorage.removeItem(DECK_LIMITS_STORAGE_KEY);
  usePalaceStore.setState({ reviewLimits: loadReviewLimits(), deckLimits: loadDeckLimits() });
});

it("starts from 20 new stops and 200 reviews a day, and keeps a change on this device", () => {
  expect(usePalaceStore.getState().reviewLimits).toEqual({ newPerDay: 20, reviewsPerDay: 200 });
  usePalaceStore.getState().setReviewLimits({ newPerDay: 5 });
  expect(loadReviewLimits()).toEqual({ newPerDay: 5, reviewsPerDay: 200 });
});

it("clamps a limit to 0–9999 and reads a damaged setting as the default", () => {
  usePalaceStore.getState().setReviewLimits({ newPerDay: -3, reviewsPerDay: 1e9 });
  expect(usePalaceStore.getState().reviewLimits).toEqual({ newPerDay: 0, reviewsPerDay: 9999 });
  localStorage.setItem(REVIEW_LIMITS_STORAGE_KEY, "{not json");
  expect(loadReviewLimits()).toEqual({ newPerDay: 20, reviewsPerDay: 200 });
});

it("keeps a deck's own limits on this device, clamped, until they are taken away", () => {
  const { setDeckLimit } = usePalaceStore.getState();
  setDeckLimit("Bible / OT", { newPerDay: 5, reviewsPerDay: 1e9 });
  setDeckLimit("", { newPerDay: 1, reviewsPerDay: 2 });
  expect(loadDeckLimits()).toEqual({ "Bible/OT": { newPerDay: 5, reviewsPerDay: 9999 }, "": { newPerDay: 1, reviewsPerDay: 2 } });
  setDeckLimit("Bible/OT", null);
  expect(usePalaceStore.getState().deckLimits).toEqual({ "": { newPerDay: 1, reviewsPerDay: 2 } });
  localStorage.setItem(DECK_LIMITS_STORAGE_KEY, "[1]");
  expect(loadDeckLimits()).toEqual({});
});
