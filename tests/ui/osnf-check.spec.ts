/**
 * The OSNF check: the inspector lists what a node lacks, a complete node can be checked in 24 hours,
 * and the Review page then asks the five questions, logs the answers and leads back to the node.
 */
import { expect, test } from "@playwright/test";
import { addNode, applyInspector, editSelectedNode, openNodeTab } from "./nodeHelpers";
import { openTutorialPalace } from "./routeHelpers";

const PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

test("a fully encoded node is checked with five questions a day later", async ({ page }) => {
  test.setTimeout(120_000);
  await page.clock.install();
  await openTutorialPalace(page);
  await addNode(page);
  await editSelectedNode(page, { title: "Mutex" });
  await openNodeTab(page);

  const slots = page.getByRole("region", { name: "NEDF slots" });
  await slots.getByRole("button", { name: /NEDF/ }).click();
  const status = slots.getByRole("group", { name: "OSNF check" });
  await expect(status).toContainText("Missing: Picture, Name-hook, Essence, Distinguisher, Failure.");
  await expect(status.getByRole("button", { name: "Check me in 24 hours" })).toBeDisabled();

  await slots.getByLabel("Name-hook").fill("Mute-X: a gagged guard at the door");
  await slots.getByLabel("Essence").fill("Lets one thread in at a time");
  await slots.getByLabel("Distinguisher question").fill("One key, or a bowl of keys?");
  await slots.getByLabel("Distinguisher reason").fill("A mutex has one owner");
  await slots.getByLabel("Failure scenario").fill("Threads hang after an exception");
  await slots.getByLabel("Failure correction").fill("Release it in finally");
  await applyInspector(page);
  await expect(status).toContainText("Missing: Picture.");

  await page.evaluate((url) => {
    type Shape = { id: string; type: string; meta: { mpTitle?: string } };
    type Editor = { getCurrentPageShapes: () => Shape[]; updateShape: (shape: object) => void };
    const store = (window as { __mp_store?: { getState: () => { editorRef: Editor } } }).__mp_store!;
    const editor = store.getState().editorRef;
    const shape = editor.getCurrentPageShapes().find((candidate) => candidate.meta.mpTitle === "Mutex")!;
    editor.updateShape({ id: shape.id, type: shape.type, meta: { ...shape.meta, mpImageUrl: url } });
  }, PIXEL);
  await expect(status).toContainText("Nothing missing");
  await status.getByRole("button", { name: "Check me in 24 hours" }).click();
  await expect(status).toContainText("Five questions from");

  // Not before the day has passed.
  await page.getByRole("button", { name: /^Review$/ }).click();
  await expect(page.getByText("Global Review Queue")).toBeVisible();
  const check = page.getByRole("region", { name: "OSNF check" });
  await expect(check).toHaveCount(0);
  await page.getByRole("button", { name: "Back to palace" }).click();
  await page.clock.fastForward("25:00:00");
  await page.getByRole("button", { name: /^Review/ }).first().click();

  await expect(check).toContainText("Mutex");
  await check.getByRole("button", { name: "Start" }).click();
  const answers = [null, "Mute-X", "A mutex has one owner", "Release it in finally", "Lets one thread in"];
  for (const [index, text] of answers.entries()) {
    await expect(check).toContainText(`Question ${index + 1} of 5`);
    await expect(check.getByTestId("osnf-answer")).toHaveCount(0);
    await check.getByRole("button", { name: "Show answer" }).click();
    if (text) await expect(check.getByTestId("osnf-answer")).toContainText(text);
    else await expect(check.getByRole("img", { name: "Picture for Mutex" })).toHaveAttribute("src", PIXEL);
    await check.getByRole("button", { name: index === 1 ? "Missed or slow" : "Got it" }).click();
  }
  await expect(check.getByRole("status")).toHaveText("4 of 5 recalled.");
  await expect(check).toContainText("Rework the Name-hook");

  await check.getByRole("button", { name: "Open node" }).click();
  await expect(page.locator("#mp-title")).toHaveValue("Mutex");
  await expect(status).toContainText("missed Scene.");
  await expect(status.getByRole("button", { name: "Check again in 24 hours" })).toBeEnabled();
});
