import assert from 'node:assert/strict';
import test from 'node:test';
import { validateBackupCandidate } from '../src/utils/backup';
import {
  isSecretLikeKey,
  redactCredentialText,
  stripSecretFields,
} from '../src/utils/privacy';

const fakeGoogleKey = ['AIza', '1234567890abcdefghij'].join('');

test('secret field detection covers suffixed variants without matching benign counters', () => {
  for (const key of [
    'apiKey',
    'apiKeyValue',
    'user_token',
    'token',
    'clientSecret',
    'geminiKeyBackup',
    'refreshTokenValue',
    'authorization',
  ]) {
    assert.equal(isSecretLikeKey(key), true, key);
  }
  for (const key of ['tokenCount', 'author', 'secretaryNote', 'title']) {
    assert.equal(isSecretLikeKey(key), false, key);
  }
});

test('backup stripping removes secret fields and redacts keys pasted into free text', () => {
  const cleaned = stripSecretFields({
    title: 'Physics',
    contact: 'person@example.com',
    note: `remember ${fakeGoogleKey}`,
    nested: { apiKeyValue: 'hidden', user_token: 'hidden', minutes: 25 },
  });
  assert.deepEqual(cleaned, {
    title: 'Physics',
    contact: 'person@example.com',
    note: 'remember [redacted API key]',
    nested: { minutes: 25 },
  });
});

test('backup stripping fails closed beyond the depth limit', () => {
  let deep: Record<string, unknown> = { apiKey: 'hidden', title: 'leaf' };
  for (let i = 0; i < 16; i += 1) deep = { next: deep };
  const cleaned = JSON.stringify(stripSecretFields({ settings: deep }));
  assert.doesNotMatch(cleaned, /hidden|apiKey|leaf/);
});

test('credential redaction covers JWTs and private-key blocks', () => {
  const jwt = ['eyJabcdefghij', 'abcdefghij', 'abcdefghij'].join('.');
  assert.equal(redactCredentialText(jwt), '[redacted token]');
  assert.equal(
    redactCredentialText('-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----'),
    '[redacted private key]'
  );
});

test('backup validation rejects non-string credential fields too', () => {
  const candidate = {
    version: 1,
    settings: { clientSecret: { value: 'hidden' } },
    chapters: [],
    dailyLogs: {},
    tests: [],
    errorLog: [],
  };
  assert.equal(validateBackupCandidate(candidate, 99).ok, false);
});
