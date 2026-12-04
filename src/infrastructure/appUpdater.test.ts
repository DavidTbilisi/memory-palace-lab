import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const check = vi.fn();
vi.mock("@tauri-apps/plugin-updater", () => ({ check: () => check() }));
vi.mock("../appVersion", () => ({ APP_VERSION: "0.30.0" }));
const fetched = vi.fn();
vi.mock("@tauri-apps/plugin-http", () => ({ fetch: (url: string) => fetched(url) }));
const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  Channel: class {
    constructor(public onmessage: (message: { percent: number }) => void) {}
  },
  invoke: (command: string, args: unknown) => invoke(command, args),
}));

/** IS_TAURI_RUNTIME is read when the module loads, so load it after marking the window. */
async function loadUpdater() {
  vi.resetModules();
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  return import("./appUpdater");
}

describe("checkForUpdate", () => {
  beforeEach(() => check.mockReset());
  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  });

  it("checkForUpdate passes the release notes through, trimmed", async () => {
    check.mockResolvedValue({ version: "0.14.1", body: "\n### Updates\n\n- Notes\n" });
    const { checkForUpdate } = await loadUpdater();
    await expect(checkForUpdate()).resolves.toEqual({
      status: "available",
      version: "0.14.1",
      notes: "### Updates\n\n- Notes",
    });
  });

  it.each([undefined, null, "", "  \n"])("checkForUpdate reports no notes for a body of %j", async (body) => {
    check.mockResolvedValue({ version: "0.14.1", body });
    const { checkForUpdate } = await loadUpdater();
    await expect(checkForUpdate()).resolves.toEqual({ status: "available", version: "0.14.1", notes: undefined });
  });
});

describe("on Android", () => {
  beforeEach(() => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 14) Mobile");
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  });
  const release = (version: string, notes = "") => fetched.mockImplementation(async () => Response.json({ version, notes }));

  it.each([
    ["0.29.9", false],
    ["0.30.0", false],
    ["0.30.1", true],
    ["0.100.0", true],
    ["1.0.0", true],
  ])("v%s is newer than v0.30.0: %s", async (version, newer) => {
    release(version, "Notes\n");
    const { checkForUpdate } = await loadUpdater();
    await expect(checkForUpdate()).resolves.toEqual(
      newer ? { status: "available", version, notes: "Notes" } : { status: "up-to-date" },
    );
  });

  it("hands the release's APK to the installer and passes the progress on", async () => {
    release("0.31.0");
    invoke.mockImplementation(async (_command, args: { onProgress: { onmessage: (m: { percent: number }) => void } }) =>
      args.onProgress.onmessage({ percent: 40 }),
    );
    const { downloadAndInstallUpdate } = await loadUpdater();
    const progress = vi.fn();
    await downloadAndInstallUpdate(progress);
    expect(invoke).toHaveBeenCalledWith(
      "plugin:apk-updater|install",
      expect.objectContaining({
        url: "https://github.com/DavidTbilisi/memory-palace-lab/releases/download/v0.31.0/Memory.Palace.Lab_0.31.0_arm64.apk",
      }),
    );
    expect(progress.mock.calls).toEqual([[null], [40]]);
  });

  it("passes on why Android refused, which arrives as a plain object", async () => {
    release("0.31.0");
    invoke.mockRejectedValue({ message: "The update was cancelled." });
    const { downloadAndInstallUpdate } = await loadUpdater();
    await expect(downloadAndInstallUpdate()).rejects.toThrow("The update was cancelled.");
  });

  it("refuses a manifest whose version is not a version", async () => {
    release("../../evil");
    const { checkForUpdate } = await loadUpdater();
    await expect(checkForUpdate()).rejects.toThrow("Could not read the latest version.");
  });
});
