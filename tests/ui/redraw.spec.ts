import { expect, test } from "@playwright/test";
import { addNode, addSelectedToRoute, createRoute, selectAllNodes } from "./nodeHelpers";

test("redraw covers the palace, then marks each stop over it and logs the score", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /create tutorial palace/i }).click();
  await expect(page.getByRole("heading", { name: "Tutorial Palace" })).toBeVisible();
  await addNode(page);
  await addNode(page);
  await createRoute(page, "Redraw Demo");
  await selectAllNodes(page);
  await addSelectedToRoute(page);

  await page.getByRole("button", { name: "Redraw", exact: true }).click();
  const overlay = page.getByTestId("redraw-overlay");
  await expect(overlay).toContainText("draw its 2 stops from memory");

  // One stroke on the pad.
  const pad = page.getByRole("img", { name: "Redraw pad" });
  const box = await pad.boundingBox();
  if (!box) throw new Error("missing redraw pad");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 40, { steps: 5 });
  await page.mouse.up();
  await expect(pad.locator("polyline")).toHaveCount(1);

  await page.getByRole("button", { name: "Compare with the palace" }).click();
  await expect(page.getByTestId("redraw-stop")).toHaveCount(2);
  const save = page.getByRole("button", { name: "Save score" });
  await expect(save).toBeDisabled();
  await page.getByRole("group", { name: /^Stop 1/ }).getByRole("button", { name: "Right" }).click();
  await page.getByRole("group", { name: /^Stop 2/ }).getByRole("button", { name: "Missing" }).click();
  await expect(page.getByTestId("redraw-score")).toHaveText("1 of 2 right");
  await save.click();

  await expect(overlay).toBeHidden();
  await expect(page.getByTestId("redraw-result")).toContainText("Redraw of Redraw Demo: 1 of 2 right (50%).");
  const logged = await page.evaluate(() => {
    type State = { analyticsEvents: { eventType: string; payloadJson: string }[] };
    const state = (window as { __mp_store?: { getState: () => State } }).__mp_store!.getState();
    return state.analyticsEvents.filter((event) => event.eventType === "redraw_scored").map((event) => JSON.parse(event.payloadJson));
  });
  expect(logged).toEqual([expect.objectContaining({ stops: 2, right: 1, missing: 1, strokes: 1 })]);
});
