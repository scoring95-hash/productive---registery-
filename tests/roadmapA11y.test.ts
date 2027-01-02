import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../src/components/SyllabusRoadmapView.tsx', import.meta.url), 'utf8');
test('roadmap stage editor controls expose accessible names and state', () => {
  assert.match(src, /aria-label=\{`Stage \$\{card\.phase\} timeline label`\}/);
  assert.match(src, /aria-label=\{`Stage \$\{card\.phase\} card title`\}/);
  assert.match(src, /aria-label=\{`Stage \$\{card\.phase\} focus description`\}/);
  assert.match(src, /role="group" aria-label=\{`Stage \$\{card\.phase\} accent`\}/);
  assert.match(src, /aria-pressed=\{draftPhaseCard\.accent === opt\.id\}/);
  assert.match(src, /role="progressbar" aria-label=\{`\$\{card\.title\} completion`\}/);
});
