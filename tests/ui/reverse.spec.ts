import { expect, test } from "@playwright/test";
import { openRoutesTab } from "./nodeHelpers";

test("a route asked both ways shows the answer and asks for the cue, and new cards follow", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /create tutorial palace/i }).click();
  await expect(page.getByRole("heading", { name: "Tutorial Palace" })).toBeVisible();
  await page.getByRole("button", { name: /^import/i }).first().click();
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await page.getByLabel("Source").fill("Capital of Georgia; Tbilisi");
  await page.getByLabel("Add to").selectOption({ label: "New route" });
  await page.getByRole("button", { name: "Import selected" }).click();
  await expect(page.getByLabel("Source")).toBeHidden();

  await openRoutesTab(page);
  await page.getByLabel("Walk route").selectOption({ label: "Imported cards" });
  const menu = page.getByRole("button", { name: "More actions for Imported cards" });
  const bothWays = page.getByRole("menuitemcheckbox", { name: "Ask both ways" });
  await menu.click();
  await expect(bothWays).not.toBeChecked();
  await bothWays.click();
  await menu.click();
  await expect(bothWays).toBeChecked();
  await page.keyboard.press("Escape");

  const cue = page.locator("#walk-cue");
  const panel = page.getByTestId("routes-panel");
  const walk = page.getByRole("button", { name: "Toggle walk mode" });
  await walk.click();
  await page.getByRole("button", { name: "Recall-first" }).click();
  await expect(cue).toHaveText("Capital of Georgia");
  await page.keyboard.press("Space");
  await page.keyboard.press("4");
  const summary = page.getByText("Session Summary");
  await expect(summary).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(summary).toBeHidden();

  // The cue's own card is known for now, so the next walk asks the other way.
  await walk.click();
  await expect(page.getByTestId("walk-slot")).toHaveText("Answer → cue");
  await expect(cue).toHaveText("Tbilisi");
  await expect(panel.getByText("Capital of Georgia")).toHaveCount(0);
  await expect(page.getByText("Locus:")).toHaveCount(0);
  await page.getByLabel(/Type the answer/).fill("capital of georgia");
  await page.keyboard.press("Enter");
  await expect(page.locator("#walk-answer")).toHaveText("✓ Correct · Capital of Georgia");
  await page.keyboard.press("4");
  await expect(summary).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByPlaceholder(/cue/i).first().fill("Capital of France");
  await page.getByPlaceholder(/answer/i).first().fill("Paris");
  await page.keyboard.press("Enter");
  const followed = () =>
    page.evaluate(() => {
      type Stop = { label: string; bothWays?: boolean };
      const store = (window as unknown as { __mp_store: { getState: () => { loci: Stop[] } } }).__mp_store;
      return store.getState().loci.find((stop) => stop.label === "Capital of France")?.bothWays;
    });
  await expect.poll(followed).toBe(true);
});
