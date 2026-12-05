import { expect, test } from "@playwright/test";

/** A quiet tone as a WAV file, long enough to be caught playing. */
function wav(seconds: number): Buffer {
  const rate = 8000;
  const samples = Buffer.from(Array.from({ length: rate * seconds }, (_, i) => 128 + Math.round(20 * Math.sin(i / 3))));
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + samples.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write("data", 36);
  head.writeUInt32LE(samples.length, 40);
  return Buffer.concat([head, samples]);
}

test("a sound added to a note plays when the review reveals it, not before", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /create tutorial palace/i }).click();
  await page.getByRole("button", { name: /^import/i }).first().click();
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await page.getByLabel("Source").fill("Hello in Georgian; gamarjoba; said to anyone");
  await page.getByLabel("Add to").selectOption({ label: "New route" });
  await page.getByRole("button", { name: "Import selected" }).click();
  await expect(page.getByLabel("Source")).toBeHidden();
  await page.getByRole("button", { name: /^Save/ }).first().click();
  await page.locator('[data-nav-primary="review"]').click();
  await page.getByRole("tab", { name: "Cards" }).click();
  await page.getByRole("button", { name: "gamarjoba" }).click();

  const note = page.locator("#mp-content");
  await expect(note).toContainText("said to anyone");
  const file = page.getByLabel("Sound file");
  await file.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  await expect(page.getByRole("alert")).toHaveText("That is not a sound file.");
  await file.setInputFiles({ name: "long.wav", mimeType: "audio/wav", buffer: wav(140) });
  await expect(page.getByRole("alert")).toContainText("over 1 MB");

  // Typed and not saved yet: the sound goes after it.
  await note.click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(", any time");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add a sound" }).click();
  await (await chooser).setFiles({ name: "hello.wav", mimeType: "audio/wav", buffer: wav(20) });
  await expect(note.locator("audio")).toHaveCount(1);
  await expect(note).toContainText("said to anyone, any time");
  await page.screenshot({ path: test.info().outputPath("note.png") });

  // Wide enough for the walk bar's progress bar, which once left a sound's player no room for the cue.
  await page.setViewportSize({ width: 2048, height: 900 });
  await page.getByRole("button", { name: "Toggle walk mode" }).click();
  await page.getByRole("button", { name: "Recall-first" }).click();
  const sound = page.getByLabel("Sound in the note");
  await expect(page.getByRole("button", { name: "Reveal answer" })).toBeVisible();
  await expect(sound).toHaveCount(0);
  await page.getByRole("button", { name: "Reveal answer" }).click();
  // The cue keeps its room beside the sound.
  await expect(sound).toHaveCount(1);
  expect(await page.locator("#walk-cue").evaluate((cue) => cue.getBoundingClientRect().width)).toBeGreaterThan(50);
  await expect(page.getByRole("button", { name: "Play the sound again" })).toBeVisible();
  await expect.poll(() => sound.evaluate((audio: HTMLAudioElement) => !audio.paused && audio.currentTime > 0)).toBe(true);
  await page.screenshot({ path: test.info().outputPath("walk.png") });

  await page.getByRole("button", { name: "Remove sounds" }).click();
  await expect(note.locator("audio")).toHaveCount(0);
  await expect(note).toContainText("said to anyone, any time");
  await expect(sound).toHaveCount(0);
});
