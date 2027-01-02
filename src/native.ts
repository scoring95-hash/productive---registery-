import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { syncMobileViewport } from './utils/mobileViewport';

const NATIVE_API_ORIGIN = 'https://productive-registry.cloud.run';
let initialized = false;

function syncStatusBar() {
  const dark =
    document.documentElement.dataset.theme === 'night' ||
    document.documentElement.classList.contains('dark');
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const color = meta?.content || (dark ? '#0B0B0E' : '#F6F4F0');
  void StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => undefined);
  void StatusBar.setBackgroundColor({ color }).catch(() => undefined);
}

export async function initNativeApp(): Promise<void> {
  if (initialized || !Capacitor.isNativePlatform()) return;
  initialized = true;
  document.documentElement.dataset.nativePlatform = Capacitor.getPlatform();

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('/api/') || url.startsWith('/mcp')) {
      const absolute = `${NATIVE_API_ORIGIN}${url}`;
      return originalFetch(typeof input === 'string' || input instanceof URL ? absolute : new Request(absolute, input), init);
    }
    return originalFetch(input, init);
  };

  // Keyboard/scroll dock state is synced by initMobileViewportSync() in
  // main.tsx for both mobile web and native; no duplicate listeners here.

  // External links open in the system browser/YouTube app, never replacing
  // the app WebView and losing the user's place.
  document.addEventListener('click', (event) => {
    const anchor = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>('a[href]');
    if (!anchor) return;
    const url = new URL(anchor.href, window.location.href);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return;
    if (url.origin === window.location.origin && anchor.target !== '_blank') return;
    event.preventDefault();
    window.open(url.href, '_system');
  }, true);

  syncStatusBar();
  new MutationObserver(syncStatusBar).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'class'],
  });

  await App.addListener('backButton', ({ canGoBack }) => {
    const overlay = Array.from(document.querySelectorAll<HTMLElement>(
      '#pr-mobile-navigation-drawer, [role="dialog"][aria-modal="true"], dialog[open]'
    )).find((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
    if (overlay) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return;
    }
    if (document.documentElement.dataset.activeTab && document.documentElement.dataset.activeTab !== 'overview') {
      window.dispatchEvent(new Event('pr-native-back-overview'));
      return;
    }
    if (canGoBack) window.history.back();
    else void App.minimizeApp();
  });

  // Resume can restore a stale status-bar/keyboard state after Android
  // recreates the WebView surface; resync instead of leaving chrome wrong.
  await App.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) return;
    syncStatusBar();
    syncMobileViewport();
  });

  // Hide splash only after first paint so Android never flashes a blank
  // WebView between the launch screen and the app shell.
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  try { await SplashScreen.hide(); } catch { /* auto-hide fallback */ }
}
