/** Atlas map: palaces and the places that hold them, as a 2D map or a 3D space to fly through. */
import { expect, test, type Locator, type Page } from "@playwright/test";

async function openAtlas(page: Page) {
  await page.goto("/");
  for (const [name, path] of [
    ["Auth", "Engineering/Backend"],
    ["Cells", "Science/Biology"],
  ] as const) {
    await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
    await page.getByRole("textbox", { name: "Atlas path", exact: true }).fill(path);
    await page.getByRole("button", { name: "Create palace" }).click();
    await expect(page.getByRole("heading", { name })).toBeVisible();
  }
  await page.getByRole("button", { name: "Atlas map" }).first().click();
}

/** How far a node's middle is from the middle of the view, in pixels. */
async function offCenter(node: Locator, viewport: Locator) {
  const [a, b] = await Promise.all([node.locator("circle").first().boundingBox(), viewport.boundingBox()]);
  return Math.hypot(a!.x + a!.width / 2 - b!.x - b!.width / 2, a!.y + a!.height / 2 - b!.y - b!.height / 2);
}

const nodeWidth = async (node: Locator) => (await node.locator("circle").first().boundingBox())!.width;

test("3D: fly with the keyboard, look around, choose a node, and open it", async ({ page }) => {
  await openAtlas(page);
  const viewport = page.getByRole("group", { name: "Atlas network, 3D space" });
  const auth = page.getByRole("button", { name: "Choose palace Auth" });
  await expect(page.locator("[data-atlas-node]")).toHaveCount(6);
  const box = (await viewport.boundingBox())!;
  expect(box.height).toBeGreaterThan(300);

  const before = await nodeWidth(auth);
  await viewport.focus();
  await page.keyboard.down("w");
  await expect.poll(() => nodeWidth(auth)).toBeGreaterThan(before * 1.1);
  await page.keyboard.up("w");

  const ahead = await offCenter(auth, viewport);
  await page.mouse.move(box.x + box.width - 40, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 160, box.y + 100, { steps: 4 });
  await page.mouse.up();
  expect(Math.abs((await offCenter(auth, viewport)) - ahead)).toBeGreaterThan(10);
  await expect(page.getByRole("status")).toHaveCount(0);

  await page.getByRole("button", { name: "Show all" }).click();
  await expect.poll(() => nodeWidth(auth)).toBeCloseTo(before, 0);
  await auth.click();
  await expect(page.getByRole("status")).toContainText("Engineering/Backend");
  await expect.poll(() => offCenter(auth, viewport)).toBeLessThan(2);

  await page.getByRole("button", { name: "Open palace" }).click();
  await expect(page.getByRole("heading", { name: "Auth" })).toBeVisible();
});

test("2D: zoom to the pointer, and keep a node where it was dragged", async ({ page }) => {
  await openAtlas(page);
  await page.getByRole("button", { name: "2D", exact: true }).click();
  const cells = page.getByRole("button", { name: "Choose palace Cells" });
  const science = page.getByRole("button", { name: "Choose place Science" });
  await expect(cells).toBeVisible();
  const middle = async (node: Locator) => {
    const box = (await node.locator("circle").first().boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const gap = async () => {
    const [a, b] = [await middle(cells), await middle(science)];
    return Math.hypot(a.x - b.x, a.y - b.y) / (await nodeWidth(cells));
  };

  const at = await middle(cells);
  const width = await nodeWidth(cells);
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => nodeWidth(cells)).toBeLessThan(width * 0.9);
  const after = await middle(cells);
  expect(Math.hypot(after.x - at.x, after.y - at.y)).toBeLessThan(2);

  const gapBefore = await gap();
  const away = await middle(science);
  await page.mouse.down();
  await page.mouse.move(after.x + (after.x - away.x), after.y + (after.y - away.y), { steps: 4 });
  await page.mouse.up();
  const gapAfter = await gap();
  expect(gapAfter).toBeGreaterThan(gapBefore * 1.5);
  await expect(page.getByRole("status")).toHaveCount(0);

  await page.getByRole("button", { name: "3D", exact: true }).click();
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(cells).toBeVisible();
  expect(await gap()).toBeCloseTo(gapAfter, 1);
});

/** A palace with two imported cards, both due. */
async function openAtlasWithCards(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /create tutorial palace/i }).click();
  await expect(page.getByRole("heading", { name: "Tutorial Palace" })).toBeVisible();
  await page.getByRole("button", { name: /^import/i }).first().click();
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await page.getByLabel("Source").fill("Capital of Georgia; Tbilisi\nCapital of France; Paris");
  await page.getByLabel("Add to").selectOption({ label: "New route" });
  await page.getByRole("button", { name: "Import selected" }).click();
  await expect(page.getByLabel("Source")).toBeHidden();
  await page.getByRole("button", { name: "Atlas map" }).first().click();
}

test("a palace with cards due glows, and its review starts from the map", async ({ page }) => {
  await openAtlasWithCards(page);
  await expect(page.getByTestId("atlas-due")).toHaveCount(1);
  await page.getByRole("button", { name: "Choose palace Tutorial Palace, 2 due" }).click();
  await expect(page.getByRole("status").filter({ hasText: "2 due" })).toBeVisible();
  await page.getByRole("button", { name: "Review now" }).click();
  await expect(page.locator("#walk-cue")).toHaveText("Capital of Georgia");
});

test("a palace shows its memory nodes up close, and one can be chosen and opened", async ({ page }) => {
  await openAtlasWithCards(page);
  const palace = page.getByRole("button", { name: /^Choose palace Tutorial Palace/ });
  const inside = page.getByTestId("atlas-inside");
  const paris = page.getByRole("button", { name: "Choose node Paris" });

  // 2D: zooming in opens the palace, and a drag in there moves the view, not the palace.
  await page.getByRole("button", { name: "2D", exact: true }).click();
  await expect(palace).toBeVisible();
  await expect(inside).toHaveCount(0);
  const viewport = (await page.getByRole("group", { name: "Atlas network, 2D map" }).boundingBox())!;
  await page.mouse.move(viewport.x + viewport.width / 2, viewport.y + viewport.height / 2);
  await expect(async () => {
    await page.mouse.wheel(0, -300);
    await expect(paris).toBeVisible({ timeout: 300 });
  }).toPass();
  const before = (await paris.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(viewport.x + viewport.width / 2 + 60, viewport.y + viewport.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await paris.boundingBox())!.x - before.x).toBeCloseTo(60, 0);
  expect(await page.evaluate(() => window.localStorage.getItem("mp-atlas-graph-positions"))).toBeNull();

  // 3D: go in with the button, choose a node, and open it.
  await page.getByRole("button", { name: "3D", exact: true }).click();
  await palace.click();
  await page.getByRole("button", { name: "Go inside" }).click();
  await paris.click();
  await expect(page.getByRole("combobox", { name: "Node in Tutorial Palace" })).toHaveValue(/.+/);
  await expect.poll(async () => Math.round((await paris.locator("rect").boundingBox())!.width)).toBeGreaterThan(200);
  await page.getByRole("button", { name: "Open node" }).click();
  await expect(page.locator("#mp-title")).toHaveValue("Paris");
});

test("the review flight visits each due card, hides it until Reveal, and saves the ratings", async ({ page }) => {
  await openAtlasWithCards(page);
  await page.getByRole("button", { name: "Fly my reviews (2)" }).click();
  const flight = page.getByRole("region", { name: "Review flight" });
  const asked = page.locator("[data-testid=atlas-cover][data-asked]");
  for (const [cue, answer] of [
    ["Capital of Georgia", "Tbilisi"],
    ["Capital of France", "Paris"],
  ] as const) {
    await expect(page.getByTestId("flight-cue")).toHaveText(cue);
    // The camera arrives in front of the covered node, and nothing on the map names it.
    await expect.poll(async () => Math.round((await asked.locator("rect").boundingBox())?.width ?? 0)).toBeGreaterThan(200);
    await expect(page.getByTestId("atlas-inside")).not.toContainText(answer);
    await page.keyboard.press("Space");
    await expect(page.getByTestId("flight-answer")).toContainText(answer);
    await expect(page.getByRole("button", { name: `Choose node ${answer}` })).toBeVisible();
    await page.keyboard.press("4");
  }
  await expect(flight).toContainText("Done: 2 cards reviewed");
  await expect(flight.getByRole("img", { name: "All cards: 2 Easy" })).toBeVisible();
  await flight.getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("atlas-due")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Fly my reviews/ })).toHaveCount(0);
});

test("an emoji picked for a palace shows in the sidebar and on the map, and survives a reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Cells");
  await page.getByRole("button", { name: "Create palace" }).click();
  await expect(page.getByRole("heading", { name: "Cells" })).toBeVisible();
  await page.getByText("Current palace", { exact: true }).click();
  await page.getByRole("button", { name: "Use 🧬" }).click();
  await page.getByRole("button", { name: "Save details" }).click();
  await expect(page.getByRole("button", { name: "🧬 Cells" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "🧬 Cells" })).toBeVisible();
  await page.getByRole("button", { name: "Atlas map" }).first().click();
  await expect(page.getByRole("button", { name: "Choose palace Cells" })).toContainText("🧬");
});
