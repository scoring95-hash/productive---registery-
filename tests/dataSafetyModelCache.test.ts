import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  MAX_MODEL_BYTES,
  sanitizeSavedModelRecords,
  sanitizeSavedModelSourceUrl,
} from '../src/utils/modelFileCache';

test('saved model source URLs never persist credentials or signed queries', () => {
  assert.equal(
    sanitizeSavedModelSourceUrl(
      'https://user:secret@huggingface.co/org/model/resolve/main/m.litertlm?token=abc#frag'
    ),
    'https://huggingface.co/org/model/resolve/main/m.litertlm'
  );
  assert.equal(sanitizeSavedModelSourceUrl('javascript:alert(1)'), undefined);
  assert.equal(sanitizeSavedModelSourceUrl('not a url'), undefined);
  assert.equal(sanitizeSavedModelSourceUrl(42), undefined);
});

test('saved model metadata is bounded, deduped, and path-safe on read', () => {
  const records = sanitizeSavedModelRecords([
    {
      key: ' gemma ',
      label: 'Gemma',
      fileName: 'GEMMA.LITERTLM',
      sourceUrl: 'https://example.com/m.litertlm?signature=secret',
      bytes: 123.9,
      savedAt: '2027-01-03T00:00:00.000Z',
    },
    // Duplicate key and duplicate file are dropped.
    { key: 'gemma', label: 'Dupe', fileName: 'other.litertlm', bytes: 1 },
    { key: 'dupe-file', label: 'Dupe', fileName: 'gemma.litertlm', bytes: 1 },
    // Path traversal / non-model names never reach OPFS handles.
    { key: 'evil', label: 'Evil', fileName: '../secret.litertlm', bytes: 1 },
    { key: 'evil2', label: 'Evil', fileName: 'a/b.litertlm', bytes: 1 },
    { key: 'evil3', label: 'Evil', fileName: 'model.exe', bytes: 1 },
    // Impossible sizes are dropped instead of trusted.
    { key: 'nan', label: 'NaN', fileName: 'nan.litertlm', bytes: Number.NaN },
    { key: 'huge', label: 'Huge', fileName: 'huge.litertlm', bytes: MAX_MODEL_BYTES + 1 },
    null,
    'junk',
  ]);
  assert.deepEqual(records, [
    {
      key: 'gemma',
      label: 'Gemma',
      fileName: 'gemma.litertlm',
      sourceUrl: 'https://example.com/m.litertlm',
      bytes: 123,
      savedAt: '2027-01-03T00:00:00.000Z',
    },
  ]);
  assert.equal(sanitizeSavedModelRecords('nope').length, 0);
  const many = Array.from({ length: 30 }, (_, i) => ({
    key: `m${i}`,
    label: `M${i}`,
    fileName: `m${i}.litertlm`,
    bytes: 1,
  }));
  assert.equal(sanitizeSavedModelRecords(many).length, 20);
});

test('model download/save paths enforce credential, empty, and size guards', () => {
  const src = readFileSync('src/utils/modelFileCache.ts', 'utf8');
  assert.match(src, /parsedUrl\.username \|\| parsedUrl\.password/);
  assert.match(src, /sourceUrl: sanitizeSavedModelSourceUrl\(url\)/);
  assert.doesNotMatch(src, /sourceUrl: url,/);
  assert.match(src, /Downloaded model file was empty/);
  assert.match(src, /inputFile\.size > MAX_MODEL_BYTES/);
  assert.match(src, /copied > MAX_MODEL_BYTES/);
});
