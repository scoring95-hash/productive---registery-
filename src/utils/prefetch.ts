/**
 * Idle prefetch for the three overlays users open most (Quick Log,
 * Command Palette, Focus Mode) so their first open does not wait on a
 * chunk download. Deliberately NOT used for YouTube/Notebook/Assistant
 * tabs: those are heavy and should load only on intent, especially on
 * mobile first load.
 *
 * Respectful by default: skipped entirely when the user enabled
 * Data Saver or is on a slow (2g/slow-2g) connection, and scheduled
 * during idle time so it never competes with first paint or input.
 */
export interface PrefetchConnectionLike {
  saveData?: boolean;
  effectiveType?: string;
}

export function shouldPrefetch(
  connection: PrefetchConnectionLike | undefined | null,
): boolean {
  if (!connection) return true;
  if (connection.saveData) return false;
  const type = connection.effectiveType;
  return type !== 'slow-2g' && type !== '2g';
}

type IdleWindow = Window & {
  requestIdleCallback?: (
    callback: () => void,
    options?: { timeout: number },
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
};

/** Schedule `load` at idle time; returns a cancel function. */
export function scheduleIdlePrefetch(
  load: () => void,
  win: IdleWindow | undefined = typeof window !== 'undefined'
    ? (window as IdleWindow)
    : undefined,
): () => void {
  if (!win) return () => undefined;
  const connection = (
    win.navigator as Navigator & { connection?: PrefetchConnectionLike }
  ).connection;
  if (!shouldPrefetch(connection)) return () => undefined;
  if (typeof win.requestIdleCallback === 'function') {
    const handle = win.requestIdleCallback(load, { timeout: 4000 });
    return () => win.cancelIdleCallback?.(handle);
  }
  const handle = win.setTimeout(load, 1500);
  return () => win.clearTimeout(handle);
}
