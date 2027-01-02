import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';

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

  // Keyboard-aware layout: expose the covered height to CSS and let the
  // dock/composers react instead of being trapped under the keyboard.
  const viewport = window.visualViewport;
  const syncKeyboard = () => {
    const covered = viewport
      ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
      : 0;
    document.documentElement.style.setProperty('--pr-keyboard-inset', `${covered}px`);
    document.body.classList.toggle('pr-keyboard-open', covered > 120);
  };
  viewport?.addEventListener('resize', syncKeyboard);
  viewport?.addEventListener('scroll', syncKeyboard);
  syncKeyboard();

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

  let lastScrollY = window.scrollY;
  window.addEventListener('scroll', () => {
    const y = window.scrollY;
    document.body.classList.toggle('pr-scrolling-down', y > lastScrollY + 8 && y > 160);
    if (Math.abs(y - lastScrollY) > 8) lastScrollY = y;
  }, { passive: true });

  syncStatusBar();
  new MutationObserver(syncStatusBar).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'class'],
  });

  await App.addListener('backButton', ({ canGoBack }) => {
    const overlay = document.querySelector<HTMLElement>(
      '#pr-mobile-navigation-drawer, [role="dialog"][aria-modal="true"], dialog[open]'
    );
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

  try { await SplashScreen.hide(); } catch { /* auto-hide fallback */ }
}
