import { expect, test } from "@playwright/test";

test("a cloze sentence is asked one blank at a time, each on its own schedule", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /create tutorial palace/i }).click();
  await expect(page.getByRole("heading", { name: "Tutorial Palace" })).toBeVisible();
  await page.getByRole("button", { name: /^import/i }).first().click();
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await page.getByLabel("Source").fill("{{c1::Tbilisi}} is the capital of {{c2::Georgia::country}}");
  await page.getByLabel("Add to").selectOption({ label: "New route" });
  await page.getByRole("button", { name: "Import selected" }).click();
  await expect(page.getByLabel("Source")).toBeHidden();

  const cue = page.locator("#walk-cue");
  const answer = page.locator("#walk-answer");
  const walk = page.getByRole("button", { name: "Toggle walk mode" });
  await page.getByLabel("Walk route").selectOption({ label: "Imported cards" });
  await walk.click();
  await page.getByRole("button", { name: "Recall-first" }).click();
  await expect(cue).toHaveText("[…] is the capital of Georgia");
  await expect(page.getByTestId("walk-slot")).toHaveText("Cloze");
  await page.getByLabel(/Type the answer/).fill("tbilisi");
  await page.keyboard.press("Enter");
  await expect(answer).toHaveText("✓ Correct · Tbilisi — Tbilisi is the capital of Georgia");
  await page.keyboard.press("4");

  const schedules = () =>
    page.evaluate(() => {
      type Stop = { slotSchedules?: Record<string, unknown> };
      const store = (window as unknown as { __mp_store: { getState: () => { loci: Stop[] } } }).__mp_store;
      return store.getState().loci.flatMap((stop) => Object.keys(stop.slotSchedules ?? {}));
    });
  await expect.poll(schedules).toEqual(["cloze1"]);
});
