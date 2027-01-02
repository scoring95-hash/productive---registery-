#!/usr/bin/env node
// Chunk budget guard for Productive Registry production build.
// Usage: node scripts/check-chunk-budget.mjs [distDir]   (default: dist)
// Exit 1 when a budget is breached. Budgets are raw bytes with ~5-10% headroom
// over the 2027-01-03 overnight build (main 494.46kB/gzip149.17, CSS 199.75/gzip32.12,
// Overview 116.52). Raise a budget only with a deliberate, reviewed reason.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

export const BUDGETS = [
  { name: 'main JS (index-*.js)', pattern: /^index-.*\.js$/, maxBytes: 520_000, maxGzip: 165_000 },
  { name: 'main CSS (index-*.css)', pattern: /^index-.*\.css$/, maxBytes: 215_000, maxGzip: 36_000 },
  { name: 'Overview chunk', pattern: /^OverviewView-.*\.js$/, maxBytes: 130_000, maxGzip: 34_000 },
  { name: 'any single asset', pattern: /.*/, maxBytes: 520_000, maxGzip: 165_000 },
];
export const TOTAL_ASSETS_MAX = 1_800_000;

export function evaluateBudgets(files) {
  // files: [{ name, bytes, gzip }]
  const failures = [];
  for (const budget of BUDGETS) {
    for (const file of files.filter((f) => budget.pattern.test(f.name))) {
      if (file.bytes > budget.maxBytes) {
        failures.push(`${budget.name}: ${file.name} ${file.bytes}B > ${budget.maxBytes}B`);
      }
      if (file.gzip > budget.maxGzip) {
        failures.push(`${budget.name}: ${file.name} gzip ${file.gzip}B > ${budget.maxGzip}B`);
      }
    }
  }
  const total = files.reduce((sum, f) => sum + f.bytes, 0);
  if (total > TOTAL_ASSETS_MAX) failures.push(`total assets ${total}B > ${TOTAL_ASSETS_MAX}B`);
  return { failures, total };
}

function main() {
  const distDir = process.argv[2] ?? 'dist';
  const assetsDir = join(distDir, 'assets');
  let names;
  try {
    names = readdirSync(assetsDir);
  } catch {
    console.error(`chunk-budget: no assets dir at ${assetsDir} — run npm run build first`);
    process.exit(2);
  }
  const files = names
    .filter((name) => /\.(js|css)$/.test(name))
    .map((name) => {
      const path = join(assetsDir, name);
      return { name, bytes: statSync(path).size, gzip: gzipSync(readFileSync(path)).length };
    })
    .sort((a, b) => b.bytes - a.bytes);
  const { failures, total } = evaluateBudgets(files);
  console.log(`chunk-budget: ${files.length} js/css assets, total ${total}B`);
  for (const file of files.slice(0, 8)) {
    console.log(`  ${file.name} ${file.bytes}B gzip ${file.gzip}B`);
  }
  if (failures.length) {
    for (const failure of failures) console.error(`  FAIL ${failure}`);
    process.exit(1);
  }
  console.log('chunk-budget: all budgets pass');
}

if (import.meta.url === `file://${process.argv[1]}`) main();
