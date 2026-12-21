import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLcov, parseJunit, coverageBadge, testsBadge, coverageColor, badgeMarkdown } from '../../scripts/test-badges/lib.js';

test('parseLcov sums LF and LH over files, with CRLF or LF', () => {
  const lcov = 'TN:\r\nSF:a.js\r\nLF:10\r\nLH:7\r\nend_of_record\r\nSF:b.js\nLF:30\nLH:30\nend_of_record\n';
  assert.deepEqual(parseLcov(lcov), { found: 40, hit: 37 });
  assert.deepEqual(parseLcov(''), { found: 0, hit: 0 });
  assert.deepEqual(parseLcov(null), { found: 0, hit: 0 });
});

test('parseJunit counts testcases: passed, failed (failure or error) and skipped', () => {
  const xml = `<?xml version="1.0"?>
<testsuites name="vitest" tests="5" failures="1">
  <testsuite name="a" tests="5">
    <testcase name="ok 1" time="0.1"/>
    <testcase name="ok 2" time="0.1"></testcase>
    <testcase name="bad"><failure message="x">stack</failure></testcase>
    <testcase name="boom"><error message="y"/></testcase>
    <testcase name="later"><skipped/></testcase>
  </testsuite>
</testsuites>`;
  assert.deepEqual(parseJunit(xml), { total: 5, failed: 2, skipped: 1, passed: 2 });
  assert.deepEqual(parseJunit(''), { total: 0, failed: 0, skipped: 0, passed: 0 });
});

test('parseJunit reads nested suites (node --test junit reporter)', () => {
  const xml = '<testsuites><testsuite name="file"><testsuite name="describe"><testcase name="a"/><testcase name="b"/></testsuite><testcase name="c"/></testsuite></testsuites>';
  assert.deepEqual(parseJunit(xml), { total: 3, failed: 0, skipped: 0, passed: 3 });
});

test('parseJunit keeps counting when a name holds a raw ">"', () => {
  const xml = '<testsuites><testcase name="posts to &lt;uid>/a.jpg"/><testcase name="b"/><testcase name="c"><failure/></testcase></testsuites>';
  assert.deepEqual(parseJunit(xml), { total: 3, failed: 1, skipped: 0, passed: 2 });
});

test('coverageBadge rounds down to one decimal and picks a color', () => {
  assert.deepEqual(coverageBadge({ found: 1000, hit: 695 }), { schemaVersion: 1, label: 'coverage', message: '69.5%', color: 'yellow' });
  assert.equal(coverageBadge({ found: 3, hit: 2 }).message, '66.6%');
  assert.equal(coverageBadge({ found: 10, hit: 10 }).color, 'brightgreen');
  assert.deepEqual(coverageBadge({ found: 0, hit: 0 }), { schemaVersion: 1, label: 'coverage', message: 'unknown', color: 'lightgrey' });
  assert.deepEqual([90, 80, 70, 60, 50, 49.9].map(coverageColor), ['brightgreen', 'green', 'yellowgreen', 'yellow', 'orange', 'red']);
});

test('testsBadge is red as soon as one test fails, grey without tests', () => {
  assert.deepEqual(testsBadge({ total: 3, failed: 0, skipped: 0, passed: 3 }), { schemaVersion: 1, label: 'tests', message: '3 passed', color: 'brightgreen' });
  assert.deepEqual(testsBadge({ total: 16, failed: 3, skipped: 1, passed: 12 }), { schemaVersion: 1, label: 'tests', message: '12 passed, 3 failed, 1 skipped', color: 'red' });
  assert.equal(testsBadge({ total: 0, failed: 0, skipped: 0, passed: 0 }).message, 'none');
});

test('badgeMarkdown points shields.io at the raw files of the badges branch', () => {
  const md = badgeMarkdown('tdouillard', 'tetris-js');
  assert.ok(md.includes('https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2Ftdouillard%2Ftetris-js%2Fbadges%2Ftests.json'));
  assert.ok(md.includes('%2Fbadges%2Fcoverage.json'));
});
