import assert from 'node:assert/strict';
import test from 'node:test';
import { guardAiAction } from '../src/utils/aiActionGuard';

test('guard caps object key count in untrusted action args', () => {
  const args: Record<string, unknown> = { title: 'Revise optics' };
  for (let i = 0; i < 200; i += 1) args[`field${i}`] = i;
  const guarded = guardAiAction('addScheduledTask', args);
  assert.equal(guarded.ok, true);
  assert.equal(Object.keys(guarded.args).length, 64);
  assert.equal(guarded.args.title, 'Revise optics');
});

test('guard strips secret-like and dangerous arg fields at any depth', () => {
  const guarded = guardAiAction('addScheduledTask', {
    title: 'Revise optics',
    apiKey: 'should-not-pass',
    nested: { user_token: 'should-not-pass', note: 'keep me' },
    moves: [{ clientSecret: 'should-not-pass', taskId: 't1' }],
  });
  assert.equal(guarded.ok, true);
  assert.equal('apiKey' in guarded.args, false);
  assert.deepEqual(guarded.args.nested, { note: 'keep me' });
  assert.deepEqual(guarded.args.moves, [{ taskId: 't1' }]);
  assert.equal(JSON.stringify(guarded.args).includes('should-not-pass'), false);
});
