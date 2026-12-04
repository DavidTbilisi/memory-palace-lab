import { APP_VERSION } from "../appVersion";

/**
 * Self-update: on the desktop via tauri-plugin-updater, on Android by handing the release's APK
 * to the system installer. Web builds report "not supported" instead of throwing so Settings can
 * render a plain message.
 */
export const IS_TAURI_RUNTIME = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
export const IS_MOBILE = typeof navigator !== "undefined" && /Android|iPhone|iPad/i.test(navigator.userAgent);

/** The mobile build leaves the desktop updater out; an iPhone could not install an app this way. */
const IS_ANDROID = IS_MOBILE && /Android/i.test(navigator.userAgent);

const RELEASES = "https://github.com/DavidTbilisi/memory-palace-lab/releases";

export type UpdateCheckResult =
  | { status: "unsupported" }
  | { status: "up-to-date" }
  | { status: "available"; version: string; notes?: string };

/** Whether version `a` is newer than `b`, both like "0.30.0". */
function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((version) => version.split(".").map(Number));
  const at = x!.findIndex((part, index) => part !== y![index]);
  return at >= 0 && x![at]! > (y![at] ?? 0);
}

/** The newest release, from the manifest the desktop updater reads. */
async function latestRelease(): Promise<{ version: string; notes?: string }> {
  const { fetch } = await import("@tauri-apps/plugin-http");
  const response = await fetch(`${RELEASES}/latest/download/latest.json`);
  if (!response.ok) throw new Error(`Could not check for updates (${response.status}).`);
  const { version, notes } = (await response.json()) as { version?: unknown; notes?: unknown };
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Could not read the latest version.");
  return { version, notes: typeof notes === "string" ? notes.trim() || undefined : undefined };
}

export async function checkForUpdate(): Promise<UpdateCheckResult> {
  if (!IS_TAURI_RUNTIME || (IS_MOBILE && !IS_ANDROID)) return { status: "unsupported" };
  if (IS_ANDROID) {
    const latest = await latestRelease();
    return isNewer(latest.version, APP_VERSION) ? { status: "available", ...latest } : { status: "up-to-date" };
  }
  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check();
  if (!update) return { status: "up-to-date" };
  return { status: "available", version: update.version, notes: update.body?.trim() || undefined };
}

/**
 * Download, install, and relaunch. `onProgress` receives a percentage when
 * the server reports a content length, otherwise `null`. On Android the system asks before it
 * installs, and closes the app to do it.
 */
export async function downloadAndInstallUpdate(onProgress?: (percent: number | null) => void): Promise<void> {
  if (!IS_TAURI_RUNTIME || (IS_MOBILE && !IS_ANDROID)) throw new Error("Updates are only available in the desktop and Android apps.");
  if (IS_ANDROID) {
    const { version } = await latestRelease();
    const { Channel, invoke } = await import("@tauri-apps/api/core");
    onProgress?.(null);
    await invoke("plugin:apk-updater|install", {
      url: `${RELEASES}/download/v${version}/Memory.Palace.Lab_${version}_arm64.apk`,
      onProgress: new Channel<{ percent: number }>(({ percent }) => onProgress?.(percent)),
    }).catch((error: unknown) => {
      // A Kotlin command rejects with a plain object, not an Error.
      throw new Error((error as { message?: string } | null)?.message ?? String(error));
    });
    return;
  }
  const { check } = await import("@tauri-apps/plugin-updater");
  const update = await check();
  if (!update) throw new Error("Update no longer available.");
  onProgress?.(null);
  let total = 0;
  let received = 0;
  await update.downloadAndInstall((event) => {
    if (event.event === "Started") {
      total = event.data.contentLength ?? 0;
    } else if (event.event === "Progress") {
      received += event.data.chunkLength;
      onProgress?.(total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null);
    }
  });
  const { relaunch } = await import("@tauri-apps/plugin-process");
  await relaunch();
}
