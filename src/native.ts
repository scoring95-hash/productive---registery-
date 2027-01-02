import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';

const NATIVE_API_ORIGIN = 'https://productive-registry.cloud.run';
let initialized = false;

/**
 * Native shell setup for Android/iOS.
 * Web/PWA behavior is unchanged: this is a no-op in a browser.
 */
export async function initNativeApp(): Promise<void> {
  if (initialized || !Capacitor.isNativePlatform()) return;
  initialized = true;
  document.documentElement.dataset.nativePlatform = Capacitor.getPlatform();

  // The bundled app has no same-origin server. Route only Productive
  // Registry API calls to the production origin; local-first data and
  // Private Mode behavior remain inside the app.
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith('/api/') || url.startsWith('/mcp')) {
      const absolute = `${NATIVE_API_ORIGIN}${url}`;
      return originalFetch(typeof input === 'string' || input instanceof URL ? absolute : new Request(absolute, input), init);
    }
    return originalFetch(input, init);
  };

  try {
    await StatusBar.setStyle({ style: Style.Light });
    await StatusBar.setBackgroundColor({ color: '#F6F4F0' });
  } catch {
    // Status bar styling is cosmetic; never block app startup.
  }

  // Android hardware back: close the topmost dialog/drawer if one is open,
  // otherwise let the OS background the app instead of destroying state.
  await App.addListener('backButton', ({ canGoBack }) => {
    const openDialog = document.querySelector<HTMLElement>('[role="dialog"][aria-modal="true"]');
    if (openDialog) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return;
    }
    if (canGoBack) window.history.back();
    else void App.minimizeApp();
  });

  try {
    await SplashScreen.hide();
  } catch {
    // Splash auto-hides from config as a fallback.
  }
}
