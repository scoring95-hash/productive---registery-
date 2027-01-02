import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  isEditableShortcutTarget,
  isPlainAltShortcut,
  type ShortcutKeyEvent,
} from '../src/utils/keyboardShortcuts';

const event = (partial: Partial<ShortcutKeyEvent> = {}): ShortcutKeyEvent => ({
  key: 'l',
  altKey: true,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  target: { tagName: 'BODY' } as unknown as EventTarget,
  ...partial,
});

test('plain Alt shortcut matches only the exact chord', () => {
  assert.equal(isPlainAltShortcut(event(), 'l'), true);
  assert.equal(isPlainAltShortcut(event({ key: 'L' }), 'l'), true);
  assert.equal(isPlainAltShortcut(event({ altKey: false }), 'l'), false);
  assert.equal(isPlainAltShortcut(event({ ctrlKey: true }), 'l'), false);
  assert.equal(isPlainAltShortcut(event({ metaKey: true }), 'l'), false);
  assert.equal(isPlainAltShortcut(event({ shiftKey: true }), 'l'), false);
  assert.equal(isPlainAltShortcut(event({ key: 'k' }), 'l'), false);
});

test('held-key repeats and IME composition do not retrigger toggles', () => {
  assert.equal(isPlainAltShortcut(event({ repeat: true }), 'l'), false);
  assert.equal(isPlainAltShortcut(event({ isComposing: true }), 'l'), false);
});

test('shortcuts pause in editable targets', () => {
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT']) {
    assert.equal(isEditableShortcutTarget({ tagName } as unknown as EventTarget), true);
    assert.equal(
      isPlainAltShortcut(event({ target: { tagName } as unknown as EventTarget }), 'l'),
      false
    );
  }
  assert.equal(
    isEditableShortcutTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget),
    true
  );
  assert.equal(isEditableShortcutTarget({ tagName: 'BUTTON' } as unknown as EventTarget), false);
  assert.equal(isEditableShortcutTarget(null), false);
});

test('Alt+L Quick Log uses the shared guard and stays shut while vault-locked', () => {
  const context = readFileSync(
    new URL('../src/context/StudyContext.tsx', import.meta.url),
    'utf8'
  );
  assert.match(context, /isVaultLocked\(\) \|\| !isPlainAltShortcut\(e, 'l'\)/);
});
