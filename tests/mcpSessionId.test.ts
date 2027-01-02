import assert from 'node:assert/strict';
import test from 'node:test';
import { sanitizeMcpSessionId } from '../server/sessionId.mjs';

const mint = () => 'minted-id';

test('well-formed MCP session ids are echoed unchanged', () => {
  assert.equal(sanitizeMcpSessionId('abc-123_XYZ.9', mint), 'abc-123_XYZ.9');
  assert.equal(sanitizeMcpSessionId('a'.repeat(128), mint), 'a'.repeat(128));
});

test('oversized or header-unsafe MCP session ids are replaced', () => {
  assert.equal(sanitizeMcpSessionId('a'.repeat(129), mint), 'minted-id');
  assert.equal(sanitizeMcpSessionId('bad id with spaces', mint), 'minted-id');
  assert.equal(sanitizeMcpSessionId('bad\r\nInjected: 1', mint), 'minted-id');
  assert.equal(sanitizeMcpSessionId('-leading-dash', mint), 'minted-id');
  assert.equal(sanitizeMcpSessionId('', mint), 'minted-id');
  assert.equal(sanitizeMcpSessionId(undefined, mint), 'minted-id');
  assert.equal(sanitizeMcpSessionId(['a', 'b'], mint), 'minted-id');
});
