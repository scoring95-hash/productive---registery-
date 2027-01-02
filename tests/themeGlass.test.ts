import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const linear = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('boards accent text meets WCAG AA on soft tint and with its ink in every theme', () => {
  for (const theme of ['calm', 'paper', 'cyan', 'magenta', 'lime']) {
    const block = css.match(new RegExp(`\\[data-theme="${theme}"\\] \\{([\\s\\S]*?)\\n\\}`))?.[1] ?? '';
    const boards = block.match(/--accent-boards: (#[0-9A-Fa-f]{6});/)?.[1];
    const soft = block.match(/--accent-boards-soft: (#[0-9A-Fa-f]{6});/)?.[1];
    const ink = block.match(/--accent-boards-ink: (#[0-9A-Fa-f]{6});/)?.[1];
    assert.ok(boards && soft && ink, `${theme} boards tokens present`);
    assert.ok(contrast(boards, soft) >= 4.5, `${theme} boards on soft ${contrast(boards, soft).toFixed(2)}`);
    assert.ok(contrast(ink, boards) >= 4.5, `${theme} boards ink ${contrast(ink, boards).toFixed(2)}`);
  }
});

test('reduced transparency covers composer, focus, tiles, and backdrops', () => {
  const block = css.match(/@media \(prefers-reduced-transparency:reduce\)\{([\s\S]*?)\n\}/)?.[1] ?? '';
  for (const selector of ['.pr-ios-composer', '.pr-ios-focus-shell', '.pr-easy-tile', 'dialog.pr-dialog::backdrop', '.pr-mobile-drawer-backdrop']) {
    assert.ok(block.includes(selector), selector);
  }
  assert.match(block, /backdrop-filter:none!important/);
});

test('frosted finish drops per-panel blur on coarse pointers', () => {
  assert.match(css, /@media \(pointer:coarse\)\{\s*:root\[data-finish="frosted"\] \.pr-panel/);
});
