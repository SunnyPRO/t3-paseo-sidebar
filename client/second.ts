import { createContext, useContext, useEffect, useRef, useSyncExternalStore } from "react";
import type { View } from "react-native";

/**
 * One clock for everything that counts seconds. Paseo keeps a closed phone sidebar running and does not
 * tell a plugin that it is closed, so each second the clock looks where the sidebar is, and rests what
 * is out of sight.
 */
let node: View | null = null;
let shown = true;
/** The sidebar was seen on screen, so its place can be trusted when it says otherwise. */
let proven = false;
/** It was touched while its place said it was out of sight: this phone does not tell. */
let distrusted = false;
let timer: ReturnType<typeof setInterval> | null = null;
type Listener = { run: () => void; gated: boolean };
const listeners = new Set<Listener>();
const watchers = new Set<() => void>();

function setShown(next: boolean) {
  if (shown === next) return;
  shown = next;
  for (const watcher of [...watchers]) watcher();
}

function tick() {
  for (const listener of [...listeners]) if (!listener.gated || shown) listener.run();
  if (!node || distrusted) return setShown(true);
  node.measureInWindow((x, _y, width) => {
    const onScreen = width > 0 && x + width > 1;
    if (onScreen) proven = true;
    const before = shown;
    setShown(onScreen || !proven || distrusted);
    // Back in sight: the right time at once, not a second later.
    if (!before && shown) for (const listener of [...listeners]) if (listener.gated) listener.run();
  });
}

/** The sidebar's own box. */
export function watchSidebar(view: View | null) {
  node = view;
  if (!view) shown = true;
}

/** A touch proves that the sidebar is in sight. */
export function sidebarTouched() {
  if (shown) return;
  distrusted = true;
  setShown(true);
}

/** True inside the sidebar; the preview in the settings is seen while the sidebar is closed. */
export const InSidebarContext = createContext(false);

export function useEverySecond(run: () => void, active = true) {
  const gated = useContext(InSidebarContext);
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    if (!active) return;
    const listener = { run: () => latest.current(), gated };
    listeners.add(listener);
    timer ??= setInterval(tick, 1000);
    return () => {
      listeners.delete(listener);
      if (listeners.size > 0 || !timer) return;
      clearInterval(timer);
      timer = null;
    };
  }, [active, gated]);
}

const subscribe = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};
export const useSidebarShown = () => useSyncExternalStore(subscribe, () => shown, () => true);
