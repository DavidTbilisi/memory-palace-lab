import { IS_MOBILE } from "../infrastructure/appUpdater";

const FULL_APP_KEY = "mp.fullAppOnPhone";

/**
 * A phone opens the light app (palaces, notes, recall) unless the user switched to the full
 * one; the choice is per device, so it lives in this webview's storage and is not synced.
 */
export function isLiteMode(): boolean {
  return IS_MOBILE && localStorage.getItem(FULL_APP_KEY) !== "1";
}

/** Switch app and restart the page, so only the chosen app's code is loaded. */
export function switchToFullApp(full: boolean): void {
  if (full) localStorage.setItem(FULL_APP_KEY, "1");
  else localStorage.removeItem(FULL_APP_KEY);
  window.location.reload();
}
