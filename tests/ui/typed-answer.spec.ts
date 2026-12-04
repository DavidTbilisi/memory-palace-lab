import { expect, test } from "@playwright/test";

test("a typed answer is checked on reveal, and the whole walk runs from the keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /create tutorial palace/i }).click();
  await expect(page.getByRole("heading", { name: "Tutorial Palace" })).toBeVisible();
  await page.getByRole("button", { name: /^import/i }).first().click();
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await page.getByLabel("Source").fill("Capital of Georgia; Tbilisi\nCapital of France; Paris\nCapital of Italy; Rome\nCapital of Spain; Madrid");
  await page.getByLabel("Add to").selectOption({ label: "New route" });
  await page.getByRole("button", { name: "Import selected" }).click();
  await expect(page.getByLabel("Source")).toBeHidden();

  await page.getByLabel("Walk route").selectOption({ label: "Imported cards" });
  await page.getByRole("button", { name: "Toggle walk mode" }).click();
  await page.getByRole("button", { name: "Recall-first" }).click();
  const field = page.getByLabel(/Type the answer/);
  const answer = page.locator("#walk-answer");
  await expect(page.locator("#walk-cue")).toHaveText("Capital of Georgia");
  // With both side panels open the bar wraps; the cue used to be squeezed to no width at all.
  expect((await page.locator("#walk-cue").boundingBox())!.width).toBeGreaterThan(200);
  // Until something is typed, the walk keeps its keys: Space reveals, as before.
  await expect(field).not.toBeFocused();

  await field.click();
  await page.keyboard.type("tbilsi");
  await page.keyboard.press("Enter");
  await expect(answer).toHaveText(/You typed tbilsi → Tbilisi · Tbilisi$/);
  await page.keyboard.press("2");

  // The next field has the cursor, and the rating key did not land in it.
  await expect(page.getByText("Step 2/4")).toBeVisible();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
  await page.keyboard.type("paris");
  await page.keyboard.press("Enter");
  await expect(answer).toHaveText("✓ Correct · Paris");
  await page.keyboard.press("3");

  // Esc leaves the field without closing the walk; Space then reveals and still checks the text.
  await expect(page.getByText("Step 3/4")).toBeVisible();
  await page.keyboard.type("Rome");
  await page.keyboard.press("Escape");
  await expect(field).not.toBeFocused();
  await page.keyboard.press("Space");
  await expect(answer).toHaveText("✓ Correct · Rome");
  await page.keyboard.press("3");

  // Revealing with nothing typed checks nothing.
  await expect(page.getByText("Step 4/4")).toBeVisible();
  await page.getByRole("button", { name: "Reveal answer" }).click();
  await expect(answer).toHaveText("Madrid");
});
