import { afterEach, expect, it } from "vitest";
import { usePalaceStore } from "./palaceStore";
import { loadReviewLimits, REVIEW_LIMITS_STORAGE_KEY } from "./palaceStoreHelpers";

afterEach(() => {
  localStorage.removeItem(REVIEW_LIMITS_STORAGE_KEY);
  usePalaceStore.setState({ reviewLimits: loadReviewLimits() });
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
