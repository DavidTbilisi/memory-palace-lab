import { expect, test } from "@playwright/test";

test("FSRS is turned on in Settings and schedules the next rating", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /create tutorial palace/i }).click();
  await expect(page.getByRole("heading", { name: "Tutorial Palace" })).toBeVisible();
  await page.getByRole("button", { name: /^import/i }).first().click();
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await page.getByLabel("Source").fill("Capital of Georgia; Tbilisi");
  await page.getByLabel("Add to").selectOption({ label: "New route" });
  await page.getByRole("button", { name: "Import selected" }).click();
  await expect(page.getByLabel("Source")).toBeHidden();

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByLabel("Schedule reviews with FSRS").check();
  await page.getByRole("button", { name: "Graph", exact: true }).click();

  await page.getByRole("button", { name: "Toggle walk mode" }).click();
  await page.getByRole("button", { name: "Recall-first" }).click();
  await expect(page.locator("#walk-cue")).toHaveText("Capital of Georgia");
  await page.keyboard.press("Space");
  await page.keyboard.press("4");
  // SM-2 would bring a new card rated Easy back in 2 days.
  await expect
    .poll(() =>
      page.evaluate(() => {
        type Stop = { label: string; interval?: number; stability?: number; difficulty?: number };
        const store = (window as unknown as { __mp_store: { getState: () => { loci: Stop[] } } }).__mp_store;
        const stop = store.getState().loci.find(({ label }) => label === "Capital of Georgia");
        return [stop?.interval, stop?.stability, stop?.difficulty];
      }),
    )
    .toEqual([8, 8.2956, 1]);
});
