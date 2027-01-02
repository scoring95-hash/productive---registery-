import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const script = new URL('../scripts/check-chunk-budget.mjs', import.meta.url).pathname;

function runBudget(distDir: string): { status: number; output: string } {
  try {
    const output = execFileSync('node', [script, distDir], { encoding: 'utf8' });
    return { status: 0, output };
  } catch (error) {
    const err = error as { status?: number; stdout?: string; stderr?: string };
    return { status: err.status ?? 1, output: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
}

function fixture(files: Record<string, number>): string {
  const dist = mkdtempSync(join(tmpdir(), 'pr-chunk-budget-'));
  mkdirSync(join(dist, 'assets'));
  for (const [name, bytes] of Object.entries(files)) {
    // Incompressible-ish filler so gzip budgets are exercised too.
    let seed = 42;
    const chars = new Array(bytes);
    for (let i = 0; i < bytes; i += 1) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      chars[i] = String.fromCharCode(33 + (seed % 90));
    }
    writeFileSync(join(dist, 'assets', name), chars.join(''));
  }
  return dist;
}

test('chunk budget passes a build within budgets', () => {
  const dist = fixture({ 'index-abc.js': 400_000, 'index-abc.css': 150_000, 'OverviewView-x.js': 100_000 });
  const { status, output } = runBudget(dist);
  assert.equal(status, 0, output);
  assert.match(output, /all budgets pass/);
});

test('chunk budget fails an oversized main chunk', () => {
  const dist = fixture({ 'index-abc.js': 600_000 });
  const { status, output } = runBudget(dist);
  assert.equal(status, 1, output);
  assert.match(output, /FAIL main JS/);
});

test('chunk budget fails when total assets balloon', () => {
  const files: Record<string, number> = {};
  for (let i = 0; i < 10; i += 1) files[`chunk-${i}.js`] = 200_000;
  const { status, output } = runBudget(fixture(files));
  assert.equal(status, 1, output);
  assert.match(output, /total assets/);
});

test('current dist build is within chunk budgets when present', (t) => {
  const dist = new URL('../dist', import.meta.url).pathname;
  if (!existsSync(join(dist, 'assets'))) {
    t.skip('dist not built');
    return;
  }
  const { status, output } = runBudget(dist);
  assert.equal(status, 0, output);
});
