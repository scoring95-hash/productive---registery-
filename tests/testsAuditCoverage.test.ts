import assert from 'node:assert/strict';
import test from 'node:test';
import { secureRandomInt, secureRandomToken } from '../src/utils/secureRandom';
import {
  getProfileUsage,
  getQuickProfileIds,
  isQuickStartDismissed,
  recordProfileUsage,
  setQuickStartDismissed,
} from '../src/utils/profilePrefs';

function installLocalStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  const previous = (globalThis as { localStorage?: Storage }).localStorage;
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
  return {
    store,
    restore() {
      if (previous === undefined) {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      } else {
        (globalThis as { localStorage?: Storage }).localStorage = previous;
      }
    },
  };
}

test('secure random helpers return bounded values and reject invalid ranges', () => {
  assert.equal(secureRandomToken(12).length, 12);
  assert.match(secureRandomToken(16), /^[0-9a-z]+$/);
  assert.equal(secureRandomInt(1), 0);
  assert.equal(secureRandomInt(0), 0);
  assert.equal(secureRandomInt(-3), 0);
  assert.equal(secureRandomInt(2.5), 0);
  for (let i = 0; i < 100; i += 1) {
    const value = secureRandomInt(7);
    assert.ok(Number.isInteger(value) && value >= 0 && value < 7);
  }
});

test('profile usage sanitizes stored data and ranks quick profiles', () => {
  const storage = installLocalStorage({
    productive_registry_profile_usage_v1: JSON.stringify({
      ' jee-prep ': 4,
      '__proto__': 99,
      constructor: 99,
      broken: 'many',
      negative: -1,
      huge: 999999,
    }),
  });
  try {
    assert.deepEqual(getProfileUsage(), { 'jee-prep': 4, huge: 10000 });
    assert.deepEqual(recordProfileUsage('school-middle'), {
      huge: 10000,
      'jee-prep': 4,
      'school-middle': 1,
    });
    assert.deepEqual(
      getQuickProfileIds(['jee-prep', 'school-middle', 'skilled-worker', 'jee-prep'], 2),
      ['jee-prep', 'school-middle'],
    );
    assert.deepEqual(getQuickProfileIds(['jee-prep'], 0), []);
  } finally {
    storage.restore();
  }
});

test('quick start dismissal persists only the explicit flag', () => {
  const storage = installLocalStorage();
  try {
    assert.equal(isQuickStartDismissed(), false);
    setQuickStartDismissed(true);
    assert.equal(isQuickStartDismissed(), true);
    setQuickStartDismissed(false);
    assert.equal(isQuickStartDismissed(), false);
    assert.equal(storage.store.size, 0);
  } finally {
    storage.restore();
  }
});
