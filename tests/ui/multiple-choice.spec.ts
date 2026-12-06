/** A recall walk with choices on asks each stop with its node and others of the palace to pick from. */
import { expect, test, type Page } from "@playwright/test";

const PALACE = ["@Tutorial Palace", "", "Closure", "", "Hoisting", "", "Scope", "", "Promise", "", "/Recall Demo", "1 Closure", "2 Hoisting", "3 Scope", "4 Promise"].join("\n");

async function applyDsl(page: Page, dsl: string) {
  await page.keyboard.press("Control+E");
  await expect(page.getByTestId("palace-dsl-editor")).toBeVisible();
  await page.locator(".cm-content").first().click();
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Delete");
  await page.keyboard.insertText(dsl);
  await expect
    .poll(() => page.evaluate(() => (window as { __mp_store?: { getState: () => { loci: unknown[] } } }).__mp_store!.getState().loci.length), {
      timeout: 10_000,
    })
    .toBe(4);
  await page.locator("body").click();
  await page.keyboard.press("Control+E");
  await expect(page.getByTestId("palace-dsl-editor")).toHaveCount(0);
}

test("a recall walk with choices on is answered by picking, with keys 1-4 or a click", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await page.getByRole("button", { name: /create tutorial palace/i }).click();
  await expect(page.getByRole("heading", { name: "Tutorial Palace" })).toBeVisible();
  await applyDsl(page, PALACE);

  await page.getByRole("button", { name: "Toggle walk mode" }).click();
  await page.getByRole("button", { name: "Recall-first" }).click();
  await page.getByRole("button", { name: "Choices" }).click();
  const options = page.getByRole("button", { name: /^\d: / });
  await expect(options).toHaveCount(4);
  await expect(page.getByRole("button", { name: "Reveal answer" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/multiple-choice-walk.png" });

  // The first stop holds Closure: pick it by its key.
  const labels = await options.evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")!));
  await page.keyboard.press(String(labels.findIndex((label) => label.endsWith("Closure")) + 1));
  await expect(page.locator("#walk-answer")).toContainText("✓ Right choice");
  await page.getByRole("button", { name: "Good" }).click();

  await expect(page.getByText("Step 2/4")).toBeVisible();
  await options.filter({ hasNotText: "Hoisting" }).first().click();
  await expect(page.locator("#walk-answer")).toContainText("✗ You chose");
  await expect(page.locator("#walk-cue")).toHaveText("Hoisting");
});
