export interface ShortcutKeyEvent {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  target?: EventTarget | null;
}

interface EditableTargetLike {
  tagName?: string;
  isContentEditable?: boolean;
}

/** True when a global shortcut would steal typing from a form/editor. */
export function isEditableShortcutTarget(target: EventTarget | null | undefined): boolean {
  if (!target || typeof target !== 'object') return false;
  const candidate = target as EditableTargetLike;
  const tag = candidate.tagName?.toLowerCase();
  return (
    tag === 'input' ||
    tag === 'textarea' ||
    tag === 'select' ||
    candidate.isContentEditable === true
  );
}

/**
 * Matches an exact Alt+key shortcut. Held-key repeats and IME composition
 * are ignored so toggle shortcuts do not flicker or interrupt text entry.
 */
export function isPlainAltShortcut(event: ShortcutKeyEvent, key: string): boolean {
  return (
    event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.repeat &&
    !event.isComposing &&
    event.key.toLowerCase() === key.toLowerCase() &&
    !isEditableShortcutTarget(event.target)
  );
}
