import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Same native check @capacitor/core uses for isNativePlatform()
// (androidBridge on Android, webkit messageHandlers.bridge on iOS),
// done without importing Capacitor so web visitors never download
// the native bridge/plugin code.
const isNativePlatform =
  typeof window !== 'undefined' &&
  Boolean(
    (window as {androidBridge?: unknown}).androidBridge ||
      (
        window as {
          webkit?: {messageHandlers?: {bridge?: unknown}};
        }
      ).webkit?.messageHandlers?.bridge
  );

void (async () => {
  if (isNativePlatform) {
    try {
      // Await only the chunk load, then start init before first render
      // (as the old static import did) so its synchronous setup — the
      // /api fetch rewrite, back-button and status-bar wiring — is in
      // place before app effects fire. The splash screen covers this.
      const {initNativeApp} = await import('./native');
      void initNativeApp();
    } catch {
      // Native setup is best-effort; render the app regardless.
    }
  }
  // On web this runs synchronously: no native import, immediate render.
  createRoot(document.getElementById('root')!).render(<App />);
})();
