import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const freefall = readFileSync('src/components/FreefallAIView.tsx', 'utf8');
const css = readFileSync('src/index.css', 'utf8');

test('assistant section request survives remount before effects run', () => {
  // Drawer/sidebar YouTube, Notebook and Setup set pr-ai-section then
  // mount this view. The state initializer must only peek; the mount
  // effect consumes it, otherwise a remount lands on Assistant chat.
  const initializer = freefall.slice(
    freefall.indexOf('useState<HubMode>'),
    freefall.indexOf('const [briefingSignal')
  );
  assert.ok(!initializer.includes("removeItem('pr-ai-section')"));
  assert.ok(freefall.includes('onNav(); // consume a section requested before this view mounted'));
});

test('glass chrome stays legible over dense dark cards', () => {
  assert.match(css, /\.pr-ios-drawer\{[^}]*97%/);
  assert.match(css, /dialog\.pr-dialog>\.pr-panel,\.pr-ios-sheet\{\s*background:var\(--bg-surface\)!important;/);
  assert.match(css, /@media \(max-width:1023px\)\{\s*\.pr-floating-actions\{\s*background:color-mix\(in oklab,var\(--bg-surface\) 96%,transparent\);/);
});
