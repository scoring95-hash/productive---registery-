let initialized = false;
let syncKeyboardRef: (() => void) | null = null;

/** Re-run keyboard sync (e.g. native app resume after WebView recreation). */
export function syncMobileViewport(): void {
  syncKeyboardRef?.();
}

export function keyboardCoveredHeight(innerHeight: number, viewportHeight: number, offsetTop = 0): number {
  return Math.max(0, innerHeight - viewportHeight - offsetTop);
}

/**
 * Mobile web + native share keyboard/scroll state so the floating dock
 * hides under the on-screen keyboard and while scrolling down, instead of
 * covering inputs/content. Previously this only ran inside Capacitor.
 */
export function initMobileViewportSync(): void {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') return;
  initialized = true;

  const viewport = window.visualViewport;
  const syncKeyboard = () => {
    const covered = viewport
      ? keyboardCoveredHeight(window.innerHeight, viewport.height, viewport.offsetTop)
      : 0;
    document.documentElement.style.setProperty('--pr-keyboard-inset', `${covered}px`);
    document.body.classList.toggle('pr-keyboard-open', covered > 120);
  };
  syncKeyboardRef = syncKeyboard;
  viewport?.addEventListener('resize', syncKeyboard);
  viewport?.addEventListener('scroll', syncKeyboard);
  syncKeyboard();

  let lastScrollY = window.scrollY;
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    document.body.classList.toggle('pr-scrolling-down', y > lastScrollY + 8 && y > 160);
    if (Math.abs(y - lastScrollY) > 8) lastScrollY = y;
  }, { passive: true });
}
