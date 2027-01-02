import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getProfileUsage,
  getQuickProfileIds,
  recordProfileUsage,
  setQuickStartDismissed,
} from '../src/utils/profilePrefs';

const USAGE_KEY = 'productive_registry_profile_usage_v1';
const DISMISSED_KEY = 'productive_registry_quick_start_dismissed_v1';

function installStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const events: string[] = [];
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      dispatchEvent: (event: Event) => {
        events.push(event.type);
        return true;
      },
    },
  });
  return { values, events };
}

test('onboarding profile usage rejects corrupted and dangerous entries', () => {
  installStorage({
    [USAGE_KEY]: JSON.stringify({
      ' jee-prep ': 2.9,
      'jee-prep': 4,
      '__proto__': 999,
      constructor: 999,
      '': 10,
      'school-middle': -1,
      'skilled-worker': '3',
      'coding-career': 100_000,
    }),
  });

  assert.deepEqual(getProfileUsage(), {
    'coding-career': 10_000,
    'jee-prep': 4,
  });
  assert.deepEqual(recordProfileUsage('__proto__'), {
    'coding-career': 10_000,
    'jee-prep': 4,
  });
});

test('quick onboarding profiles are personalized, deduplicated, and bounded', () => {
  installStorage({
    [USAGE_KEY]: JSON.stringify({
      'coding-career': 5,
      'jee-prep': 5,
      'unknown-profile': 100,
    }),
  });

  assert.deepEqual(
    getQuickProfileIds(
      ['jee-prep', 'jee-prep', 'coding-career', 'school-middle', ''],
      3
    ),
    ['coding-career', 'jee-prep', 'school-middle']
  );
  assert.deepEqual(getQuickProfileIds(['jee-prep'], 0), []);
  assert.deepEqual(getQuickProfileIds(['jee-prep'], Number.NaN), ['jee-prep']);
});

test('quick-start dismissal still notifies views when storage fails', () => {
  const { events } = installStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => null,
      setItem: () => {
        throw new Error('storage unavailable');
      },
      removeItem: () => {
        throw new Error('storage unavailable');
      },
    },
  });

  setQuickStartDismissed(true);
  setQuickStartDismissed(false);
  assert.deepEqual(events, [
    'pr-quick-start-updated',
    'pr-quick-start-updated',
  ]);
  assert.equal(DISMISSED_KEY, 'productive_registry_quick_start_dismissed_v1');
});
