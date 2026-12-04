import { expect, test, type Page } from "@playwright/test";
import { addNode, addSelectedToRoute, createRoute, selectAllNodes } from "./nodeHelpers";

/** Payloads of the events of one type logged so far. */
function logged(page: Page, eventType: string): Promise<Record<string, unknown>[]> {
  return page.evaluate((type) => {
    type State = { analyticsEvents: { eventType: string; payloadJson: string }[] };
    const state = (window as { __mp_store?: { getState: () => State } }).__mp_store!.getState();
    return state.analyticsEvents.filter((event) => event.eventType === type).map((event) => JSON.parse(event.payloadJson));
  }, eventType);
}

test("a walk asks for energy as it starts and why it stopped when closed early", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /create tutorial palace/i }).click();
  await expect(page.getByRole("heading", { name: "Tutorial Palace" })).toBeVisible();
  await addNode(page);
  await addNode(page);
  await createRoute(page, "Check-in Demo");
  await selectAllNodes(page);
  await addSelectedToRoute(page);

  await page.getByRole("button", { name: "Toggle walk mode" }).click();
  const energy = page.getByTestId("walk-energy");
  await expect(energy).toBeVisible();
  await energy.getByRole("button", { name: "Energy 3 of 5" }).click();
  await expect(energy).toBeHidden();
  await expect.poll(() => logged(page, "walk_energy_rated")).toEqual([expect.objectContaining({ energy: 3 })]);

  // Closed on stop 1 of 2: the why question sits under the walk bar.
  await page.getByRole("button", { name: "Toggle walk mode" }).click();
  const quit = page.getByTestId("walk-quit");
  await expect(quit).toContainText("Stopped at 1/2. Why?");
  await quit.getByRole("button", { name: "Interrupted" }).click();
  await expect(quit).toBeHidden();
  await expect
    .poll(() => logged(page, "walk_quit_explained"))
    .toEqual([expect.objectContaining({ reason: "interrupted", stepIndex: 0, routeLength: 2, ratedCount: 0 })]);

  // A second walk within 30 minutes does not ask for energy again.
  await page.getByRole("button", { name: "Toggle walk mode" }).click();
  await expect(page.getByText("Walk active")).toBeVisible();
  await expect(energy).toBeHidden();
});
