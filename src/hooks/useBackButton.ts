import { useEffect } from "react";

type Entry = { app: string; key: string };

function entryOf(app: string): Entry | null {
  const state = window.history.state as Entry | null;
  return state?.app === app && typeof state.key === "string" ? state : null;
}

/**
 * Gives each screen its own browser-history entry. A phone's Back button goes back in that
 * history and closes the app only when there is nothing left, so this is what makes Back
 * return to the previous screen. `screen` must survive JSON; `show` must keep its identity.
 */
export function useBackButton<T>(app: string, screen: T, show: (screen: T) => void): void {
  const key = JSON.stringify(screen);

  useEffect(() => {
    const here = entryOf(app);
    if (here?.key === key) return; // arrived by Back, or already recorded
    // The first screen takes over the entry the page loaded in; later ones add their own.
    if (here) window.history.pushState({ app, key }, "");
    else window.history.replaceState({ app, key }, "");
  }, [app, key]);

  useEffect(() => {
    const onPop = () => {
      const back = entryOf(app);
      if (back) show(JSON.parse(back.key) as T);
      // An entry the other app left before a switch reloaded the page: step over it.
      // shortcut: the last of those cannot be stepped over, so after switching apps one Back
      // press does nothing before the next closes the app; unwind history on switch if it bothers.
      else window.history.back();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [app, show]);
}
