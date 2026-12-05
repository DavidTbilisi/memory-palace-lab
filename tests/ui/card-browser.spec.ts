import { expect, test } from "@playwright/test";

test("the card browser searches every stop, changes many at once, and opens one in its palace", async ({ page }) => {
  await page.goto("/");
  // A second palace, to prove that a stop outside the open one is listed, changed and opened too.
  for (const [palace, cards] of [
    ["Capitals", "Capital of Georgia; Tbilisi; on the Kura\nCapital of France; Paris"],
    ["Bones", "Upper arm; Humerus"],
  ] as const) {
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(palace);
    await page.getByRole("button", { name: "Create palace" }).click();
    await expect(page.getByRole("heading", { name: palace })).toBeVisible();
    await page.getByRole("button", { name: /^import/i }).first().click();
    await page.getByRole("button", { name: "Cards", exact: true }).click();
    await page.getByLabel("Source").fill(cards);
    await page.getByLabel("Add to").selectOption({ label: "New route" });
    await page.getByRole("button", { name: "Import selected" }).click();
    await expect(page.getByLabel("Source")).toBeHidden();
    await page.getByRole("button", { name: /^Save/ }).first().click();
  }

  await page.locator('[data-nav-primary="review"]').click();
  await page.getByRole("tab", { name: "Cards" }).click();
  const rows = page.locator("tbody tr");
  const count = page.getByTestId("browser-count");
  await expect(rows).toHaveCount(3);
  await page.screenshot({ path: test.info().outputPath("browser.png") });

  const search = page.getByLabel("Search stops");
  await search.fill("kura capital");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Tbilisi");
  await search.fill("capital");
  await expect(rows).toHaveCount(2);
  await page.getByLabel("Select all 2 stops").check();
  await expect(count).toHaveText("2 of 2 stops selected");
  await page.getByRole("button", { name: "Suspend" }).click();
  await expect(count).toHaveText("2 stops suspended.");
  await expect(rows.filter({ hasText: "Suspended" })).toHaveCount(2);

  await search.fill("");
  await page.getByLabel("State").selectOption({ label: "Suspended or skipped" });
  await expect(rows).toHaveCount(2);
  await page.getByLabel("Select Capital of France").check();
  await page.getByRole("button", { name: "Resume" }).click();
  await expect(count).toHaveText("1 stop back in review.");
  await expect(rows).toHaveCount(1);

  await page.getByLabel("State").selectOption({ label: "Every stop" });
  await page.getByLabel("Select Upper arm").check();
  await page.getByRole("button", { name: "Set review time" }).click();
  await page.getByRole("button", { name: "+3 days" }).click();
  await expect(rows.filter({ hasText: "Humerus" })).toContainText("in 3d");

  await page.getByRole("button", { name: "Tbilisi" }).click();
  await expect(page.getByRole("heading", { name: "Capitals" })).toBeVisible();
  await expect(page.locator("#mp-title")).toHaveValue("Tbilisi");
  await page.screenshot({ path: test.info().outputPath("opened.png") });
});
