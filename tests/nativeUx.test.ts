import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const native = readFileSync(new URL('../src/native.ts', import.meta.url), 'utf8');
const manifest = readFileSync(new URL('../android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
const viewport = readFileSync(new URL('../src/utils/mobileViewport.ts', import.meta.url), 'utf8');

test('Android keyboard resizes the WebView instead of covering composers', () => {
  assert.match(manifest, /android:windowSoftInputMode="adjustResize"/);
  // Keyboard inset sync lives in the shared mobile-viewport util (web+native);
  // native resume re-runs it via syncMobileViewport().
  assert.match(viewport, /--pr-keyboard-inset/);
  assert.match(native, /syncMobileViewport\(\)/);
});

test('Android back only treats visible overlays as open', () => {
  assert.match(native, /getClientRects\(\)\.length > 0/);
  assert.match(native, /pr-native-back-overview/);
});

test('native shell resyncs on resume and hides splash after first paint', () => {
  assert.match(native, /appStateChange/);
  assert.match(native, /requestAnimationFrame\(\(\) => requestAnimationFrame/);
  assert.match(native, /SplashScreen\.hide/);
});
