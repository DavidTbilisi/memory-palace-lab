import { expect, test, type Page } from "@playwright/test";
import { openRoutesTab } from "./nodeHelpers";

type Stop = { routeId: string; nodeId: string; label: string; step?: number; nextReviewAt: string };
type State = { routes: { id: string; name: string }[]; loci: Stop[]; nodes: { id: string; title: string; content: string }[] };

/** The stops of a route as [cue, answer, note], from the saved palace. */
function stopsOf(page: Page, routeName: string) {
  return page.evaluate((name) => {
    const state = (window as unknown as { __mp_store: { getState: () => State } }).__mp_store.getState();
    const route = state.routes.find((candidate) => candidate.name === name);
    return state.loci
      .filter((stop) => stop.routeId === route?.id)
      .map((stop) => {
        const node = state.nodes.find((candidate) => candidate.id === stop.nodeId);
        return { cue: stop.label, answer: node?.title, note: node?.content, due: Date.parse(stop.nextReviewAt) <= Date.now(), step: stop.step };
      });
  }, routeName);
}

async function openImport(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /create tutorial palace/i }).click();
  await expect(page.getByRole("heading", { name: "Tutorial Palace" })).toBeVisible();
  await page.getByRole("button", { name: /^import/i }).first().click();
  await expect(page.getByLabel("Source")).toBeVisible();
}

test("an Anki export becomes a route whose cards are due", async ({ page }) => {
  await openImport(page);
  await page.locator("#import-csv-file").setInputFiles({
    name: "Geography.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "#separator:tab\n#html:true\n#tags column:3\nCapital of Georgia\tTbilisi<br>On the Kura\tgeo\nCapital of France\tParis\tgeo\nFlag?\t<img src=x.png>\t\n",
    ),
  });
  await expect(page.getByText("Preview (2)")).toBeVisible();
  await expect(page.getByText(/1 card has no answer text/)).toBeVisible();
  await page.getByLabel("Add to").selectOption({ label: "New route" });
  await page.getByRole("button", { name: "Import selected" }).click();
  await expect(page.getByLabel("Source")).toBeHidden();

  await expect.poll(() => stopsOf(page, "Imported cards")).toEqual([
    { cue: "Capital of Georgia", answer: "Tbilisi", note: "<p>On the Kura</p>", due: true, step: 0 },
    { cue: "Capital of France", answer: "Paris", note: "", due: true, step: 0 },
  ]);
  await openRoutesTab(page);
  await expect(page.getByTestId("routes-panel")).toContainText("Capital of Georgia");
});

test("a deck of 200 cards imports whole, in order, without redrawing the app for each card", async ({ page }) => {
  await openImport(page);
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await page.getByLabel("Source").fill(Array.from({ length: 200 }, (_, i) => `Cue ${i}; Answer ${i}`).join("\n"));
  await page.getByLabel("Add to").selectOption({ label: "New route" });
  await page.getByRole("button", { name: "Import selected" }).click();
  // Took over 40 seconds when each new node was logged with a store update of its own.
  await expect(page.getByLabel("Source")).toBeHidden({ timeout: 25_000 });
  const stops = await stopsOf(page, "Imported cards");
  expect(stops).toHaveLength(200);
  expect(stops[199]).toMatchObject({ cue: "Cue 199", answer: "Answer 199" });
  // All due at the same moment, they are asked in the route's order.
  await expect(page.getByText(/Imported cards · Cue 0 ·/)).toBeVisible();
});

test("a deck file uploaded in the browser says what to export instead", async ({ page }) => {
  await openImport(page);
  await page.locator("#import-csv-file").setInputFiles("src-tauri/fixtures/anki-deck.apkg");
  await expect(page.getByText(/Only the desktop app can open a deck file/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Import selected" })).toBeDisabled();
});
