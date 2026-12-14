#!/usr/bin/env node
/**
 * verify-migration-ledger: recompute SHA-256 for the Migration files registered
 * in docs/MIGRATION_EXECUTION_LEDGER.md and compare against the recorded
 * expected hashes. READ-ONLY gate: never writes, updates or overrides the
 * ledger or any verified file. Exits non-zero on any missing/unreadable file
 * or hash mismatch, so it can block execution preparation.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_LEDGER = 'docs/MIGRATION_EXECUTION_LEDGER.md';

/**
 * Parse ledger rows of the form:
 * | `key` | `path/to/file` | 123 | `64hexsha` |
 * Ignores headings, comments and any row that does not match exactly.
 */
export function parseLedger(text) {
  const rowRe = /^\|\s*`([^`]+)`\s*\|\s*`([^`]+)`\s*\|\s*\d+\s*\|\s*`([0-9a-f]{64})`\s*\|\s*$/gm;
  const entries = [];
  for (const m of text.matchAll(rowRe)) {
    entries.push({ key: m[1], file: m[2], sha: m[3] });
  }
  return entries;
}

/**
 * Verify every registered file against its expected SHA-256.
 * @param {{ ledgerPath: string, rootDir: string }} opts
 * @returns {{ ok: boolean, rows: Array, error: string|null }}
 */
export function verifyLedger({ ledgerPath, rootDir }) {
  const absLedger = path.isAbsolute(ledgerPath) ? ledgerPath : path.join(rootDir, ledgerPath);
  if (!existsSync(absLedger)) {
    return { ok: false, rows: [], error: `LEDGER MISSING: ${absLedger}` };
  }
  let text;
  try {
    text = readFileSync(absLedger, 'utf8');
  } catch {
    return { ok: false, rows: [], error: `LEDGER UNREADABLE: ${absLedger}` };
  }
  const entries = parseLedger(text);
  if (entries.length === 0) {
    return { ok: false, rows: [], error: `NO VALID ENTRIES PARSED: ${absLedger}` };
  }

  let fail = 0;
  const rows = entries.map((e) => {
    const abs = path.isAbsolute(e.file) ? e.file : path.join(rootDir, e.file);
    let actual;
    let status;
    if (!existsSync(abs)) {
      actual = 'MISSING';
      status = 'FAIL';
      fail += 1;
    } else {
      try {
        actual = createHash('sha256').update(readFileSync(abs)).digest('hex');
        status = actual === e.sha ? 'PASS' : 'FAIL';
        if (status === 'FAIL') fail += 1;
      } catch {
        actual = 'UNREADABLE';
        status = 'FAIL';
        fail += 1;
      }
    }
    return { key: e.key, file: e.file, expected: e.sha, actual, status };
  });

  return { ok: fail === 0, rows, error: null };
}

function main() {
  const rootDir = process.cwd();
  const result = verifyLedger({ ledgerPath: DEFAULT_LEDGER, rootDir });
  if (result.error) {
    console.error(`[verify-migration-ledger] ${result.error}`);
    process.exit(2);
  }
  for (const r of result.rows) {
    console.log(`[verify-migration-ledger] ${r.status} ${r.key} ${r.file}`);
    console.log(`  expected: ${r.expected}`);
    console.log(`  actual:   ${r.actual}`);
  }
  if (!result.ok) {
    const failed = result.rows.filter((r) => r.status === 'FAIL').length;
    console.error(
      `[verify-migration-ledger] FAIL: ${failed} of ${result.rows.length} file(s) mismatch/missing`,
    );
    process.exit(1);
  }
  console.log(`[verify-migration-ledger] PASS: ${result.rows.length} migration files verified OK`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
