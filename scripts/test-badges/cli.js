/* Writes tests.json and coverage.json (shields.io endpoint badges) into an output folder,
   and a summary to $GITHUB_STEP_SUMMARY when set.
   node scripts/test-badges/cli.js --junit junit.xml --lcov coverage/lcov.info --out <dir>
   A missing input file gives an "unknown"/"none" badge instead of failing. */
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseLcov, parseJunit, coverageBadge, testsBadge } from './lib.js';

const args = process.argv.slice(2);
const arg = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const read = (path) => (path && existsSync(path) ? readFileSync(path, 'utf8') : '');

const out = arg('out');
if (!out) throw new Error('--out <dir> is required');

const tests = testsBadge(parseJunit(read(arg('junit'))));
const coverage = coverageBadge(parseLcov(read(arg('lcov'))));

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'tests.json'), `${JSON.stringify(tests)}\n`);
writeFileSync(join(out, 'coverage.json'), `${JSON.stringify(coverage)}\n`);

const summary = `| Badge | Value |\n|---|---|\n| tests | ${tests.message} |\n| coverage | ${coverage.message} |\n`;
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
console.log(`tests: ${tests.message}; coverage: ${coverage.message}`);
