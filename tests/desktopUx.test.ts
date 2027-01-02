import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
test('desktop settings controls reach 40px without touching dense matrices', () => {
  assert.match(css, /@media \(min-width:1024px\) and \(pointer:fine\)/);
  assert.match(css, /main \.pr-control\{min-height:40px\}/);
});
test('desktop sidebar subtitles wrap and chrome focus is visible', () => {
  assert.match(css, /\.pr-sidebar nav \.truncate\{white-space:normal/);
  assert.match(css, /\.pr-sidebar :where\(a,button\):focus-visible/);
});
