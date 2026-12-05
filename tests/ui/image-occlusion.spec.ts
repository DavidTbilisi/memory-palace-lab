import { expect, test, type Page } from "@playwright/test";
import { applyInspector, openNodeTab, openRoutesTab, savedNodes } from "./nodeHelpers";

const HEART_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#fde68a"/>' +
  '<text x="250" y="205" font-size="28">Aorta</text><text x="60" y="80" font-size="28">Vena cava</text></svg>';

type Shape = { id: string; type: string; opacity: number; meta: { mpTitle?: string; mpNodeId?: string }; props: { fill?: string; growY?: number } };
type Editor = {
  putExternalContent: (content: unknown) => Promise<void>;
  getCurrentPageShapes: () => Shape[];
  getViewportPageBounds: () => { center: { x: number; y: number } };
  select: (id: string) => void;
  updateShape: (shape: { id: string; type: string; x?: number; y?: number }) => void;
};
type State = {
  editorRef: Editor;
  routes: { id: string; name: string }[];
  loci: { routeId: string; nodeId: string; nextReviewAt: string; step?: number }[];
};
type StoreWindow = { __mp_store: { getState: () => State } };

const shapes = (page: Page) =>
  page.evaluate(() => (window as unknown as StoreWindow).__mp_store.getState().editorRef.getCurrentPageShapes());
const select = (page: Page, id: string) =>
  page.evaluate((shape) => {
    (window as unknown as StoreWindow).__mp_store.getState().editorRef.select(shape);
  }, id);

test("parts of a picture are hidden, and the walk asks them with the picture in view", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("textbox", { name: "Name", exact: true }).fill("Anatomy");
  await page.getByRole("button", { name: "Create palace" }).click();
  await expect(page.getByRole("heading", { name: "Anatomy" })).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => !!(window as unknown as StoreWindow).__mp_store.getState().editorRef))
    .toBe(true);
  await page.evaluate(async (svg) => {
    const editor = (window as unknown as StoreWindow).__mp_store.getState().editorRef;
    const file = new File([svg], "Heart.svg", { type: "image/svg+xml" });
    await editor.putExternalContent({ type: "files", files: [file], point: editor.getViewportPageBounds().center });
  }, HEART_SVG);
  await expect.poll(async () => (await shapes(page)).filter((shape) => shape.type === "image").length).toBe(1);
  const picture = (await shapes(page))[0]!;
  await select(page, picture.id);
  await openNodeTab(page);

  // The name field is ready as soon as the part is made, so parts are made one after another.
  const title = page.locator("#mp-title");
  await page.getByRole("button", { name: "Hide a part" }).click();
  await expect(title).toHaveValue("Part");
  await expect(title).toBeFocused();
  await page.keyboard.type("Aorta");
  await page.getByRole("button", { name: "Hide another part" }).click();
  await expect(title).toHaveValue("Part");
  await expect(title).toBeFocused();
  await page.keyboard.type("Vena cava");
  await applyInspector(page);
  await expect
    .poll(async () => (await savedNodes(page)).map((node) => node.title).sort())
    .toEqual(["Aorta", "Heart", "Vena cava"]);

  // Both are see-through, due cards on one route named after the picture.
  const parts = (await shapes(page)).filter((shape) => shape.type === "geo");
  expect(parts.map((shape) => [shape.props.fill, shape.props.growY])).toEqual([["none", 0], ["none", 0]]);
  const cards = await page.evaluate(() => {
    const { routes, loci } = (window as unknown as StoreWindow).__mp_store.getState();
    return loci.map((stop) => [routes.find((route) => route.id === stop.routeId)?.name, stop.step, Date.parse(stop.nextReviewAt) <= Date.now()]);
  });
  expect(cards).toEqual([["Heart", 0, true], ["Heart", 0, true]]);

  // Put the second part over its own words.
  await page.evaluate((id) => {
    const { editorRef } = (window as unknown as StoreWindow).__mp_store.getState();
    const image = editorRef.getCurrentPageShapes().find((shape) => shape.type === "image") as unknown as { x: number; y: number };
    editorRef.updateShape({ id, type: "geo", x: image.x + 50, y: image.y + 50 });
  }, parts.find((shape) => shape.meta.mpTitle === "Vena cava")!.id);

  await openRoutesTab(page);
  await page.getByRole("button", { name: "Toggle walk mode" }).click();
  await page.getByRole("button", { name: "Recall-first" }).click();
  const covers = page.getByTestId("walk-node-cover");
  await expect(covers).toHaveCount(2);
  // The picture is not faded with the rest, and all of it is in view.
  expect((await shapes(page)).find((shape) => shape.type === "image")!.opacity).toBe(1);
  await page.getByLabel(/Type the answer/).fill("aorta");
  await page.keyboard.press("Enter");
  await expect(page.locator("#walk-answer")).toContainText("Correct");
  await expect(covers).toHaveCount(1);
});
