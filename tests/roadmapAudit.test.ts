import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const roadmap = readFileSync('src/components/SyllabusRoadmapView.tsx', 'utf8');

test('roadmap subject filters fall back when workspace subjects change', () => {
  assert.match(roadmap, /effectiveSubjectFilter/);
  assert.match(roadmap, /ws\.subjects\.includes\(subjectFilter\) \? subjectFilter : 'All'/);
  assert.match(roadmap, /value=\{effectiveNewSubject\}/);
});

test('roadmap controls expose selected, expanded, and input labels', () => {
  assert.match(roadmap, /aria-pressed=\{state\.settings\.activePhase === phase\}/);
  assert.match(roadmap, /aria-pressed=\{effectiveSubjectFilter === subj\}/);
  assert.match(roadmap, /aria-pressed=\{active\}/);
  assert.match(roadmap, /aria-expanded=\{showAddWeek\}/);
  assert.match(roadmap, /aria-expanded=\{showAdd\}/);
  assert.match(roadmap, /aria-label=\{`Search \$\{ws\.itemPlural\}`\}/);
  assert.match(roadmap, /aria-label="Week label"/);
  assert.match(roadmap, /aria-label="Planned hours"/);
});

test('roadmap ledger announces counts, clears filters, and bounds unit steppers', () => {
  assert.match(roadmap, /Showing \{filteredChapters\.length\} of \{state\.chapters\.length\}/);
  assert.match(roadmap, /clearLedgerFilters/);
  assert.match(roadmap, /disabled=\{doneUnits <= 0\}/);
  assert.match(roadmap, /disabled=\{doneUnits >= \(ch\.totalUnits \?\? 0\)\}/);
  assert.match(roadmap, /role="progressbar"/);
});
