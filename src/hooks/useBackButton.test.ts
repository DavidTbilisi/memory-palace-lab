import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useBackButton } from "./useBackButton";

const popped = () => new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));

it("returns to the previous screen on Back, and adds no entry for it", async () => {
  const show = vi.fn();
  const start = window.history.length;
  const { rerender } = renderHook(({ screen }) => useBackButton("test", screen, show), {
    initialProps: { screen: { tab: "palaces", openId: null as string | null } },
  });
  expect(window.history.length).toBe(start); // the first screen reuses the page's own entry

  rerender({ screen: { tab: "palaces", openId: "p1" } });
  expect(window.history.length).toBe(start + 1);

  const back = popped();
  window.history.back();
  await back;
  expect(show).toHaveBeenCalledWith({ tab: "palaces", openId: null });

  rerender({ screen: { tab: "palaces", openId: null } });
  expect(window.history.state).toEqual({ app: "test", key: JSON.stringify({ tab: "palaces", openId: null }) });
  expect(window.history.length).toBe(start + 1);
});
