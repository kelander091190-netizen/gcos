/**
 * Tests for verify-migration-ledger.mjs
 * Uses isolated temp fixtures; never touches the real ledger or registered files.
 * Covers: normal match, missing file, SHA drift, plus parse/ledger-missing edges.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseLedger, verifyLedger } from './verify-migration-ledger.mjs';

function sha(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function makeFixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'gcos-ledger-'));
  mkdirSync(path.join(root, 'docs'), { recursive: true });
  const files = {
    'design.md': 'design content\n',
    'up.sql': 'up content\n',
    'down.sql': 'down content\n',
    'acceptance.md': 'acceptance content\n',
  };
  const entries = [
    ['design', 'design.md', files['design.md']],
    ['up', 'up.sql', files['up.sql']],
    ['down', 'down.sql', files['down.sql']],
    ['final_acceptance', 'acceptance.md', files['acceptance.md']],
  ];
  const rows = entries.map(
    ([key, file, content]) =>
      `| \`${key}\` | \`${file}\` | ${content.length} | \`${sha(Buffer.from(content))}\` |`,
  );
  const ledger =
    '# Fixture Ledger\n\n| key | file | lines | sha256 |\n|---|---|---|---|\n' +
    rows.join('\n') +
    '\n';
  writeFileSync(path.join(root, 'docs', 'ledger.md'), ledger, 'utf8');
  for (const [file, content] of Object.entries(files)) {
    writeFileSync(path.join(root, file), content, 'utf8');
  }
  return { root, ledgerPath: 'docs/ledger.md' };
}

test('normal: all files match expected SHA -> ok, all PASS', () => {
  const { root, ledgerPath } = makeFixture();
  try {
    const r = verifyLedger({ ledgerPath, rootDir: root });
    assert.equal(r.error, null);
    assert.equal(r.ok, true);
    assert.equal(r.rows.length, 4);
    assert.ok(r.rows.every((row) => row.status === 'PASS'));
    assert.ok(r.rows.every((row) => row.expected === row.actual));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('missing file: one registered file deleted -> not ok, that row FAIL/MISSING', () => {
  const { root, ledgerPath } = makeFixture();
  try {
    rmSync(path.join(root, 'down.sql'));
    const r = verifyLedger({ ledgerPath, rootDir: root });
    assert.equal(r.ok, false);
    const down = r.rows.find((row) => row.key === 'down');
    assert.equal(down.status, 'FAIL');
    assert.equal(down.actual, 'MISSING');
    assert.equal(r.rows.filter((row) => row.status === 'PASS').length, 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('SHA drift: one file content changed -> not ok, that row FAIL with changed actual', () => {
  const { root, ledgerPath } = makeFixture();
  try {
    writeFileSync(path.join(root, 'up.sql'), 'tampered up content\n', 'utf8');
    const r = verifyLedger({ ledgerPath, rootDir: root });
    assert.equal(r.ok, false);
    const up = r.rows.find((row) => row.key === 'up');
    assert.equal(up.status, 'FAIL');
    assert.notEqual(up.actual, up.expected);
    assert.equal(up.actual, sha(Buffer.from('tampered up content\n')));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('missing ledger -> not ok with LEDGER MISSING error', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'gcos-ledger-noledger-'));
  try {
    const r = verifyLedger({ ledgerPath: 'docs/nope.md', rootDir: root });
    assert.equal(r.ok, false);
    assert.match(r.error, /LEDGER MISSING/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('parseLedger ignores headings and malformed rows', () => {
  const text = [
    '# Ledger',
    '| key | file | lines | sha256 |',
    '|---|---|---|---|',
    '| `a` | `a.sql` | 3 | `' + 'a'.repeat(64) + '` |',
    '| bad row without columns |',
    '| `b` | `b.sql` | 9 | `XYZ` |',
  ].join('\n');
  const entries = parseLedger(text);
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0], { key: 'a', file: 'a.sql', sha: 'a'.repeat(64) });
});
