#!/usr/bin/env node
/**
 * Verify a Phase30 E2E MANIFEST.sha256 against real local files and, optionally,
 * real GitHub raw files. The script fails closed on duplicate paths, missing
 * files, byte-count drift, SHA-256 drift, or remote mismatch.
 *
 * Usage:
 *   node scripts/verify-phase30-screenshot-manifest.mjs \
 *     --manifest docs/internal-readiness/phase30-final-closure/evidence/e2e-run/MANIFEST.sha256 \
 *     --dir docs/internal-readiness/phase30-final-closure/evidence/e2e-run \
 *     --raw-base https://raw.githubusercontent.com/<owner>/<repo>/<ref>/phase30/final-closure/evidence/e2e-run/
 *
 * Exit code 0 means every manifest row is unique and matches every requested target.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token.startsWith('--')) throw new Error(`BAD_ARG: ${token}`);
    const key = token.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    const next = argv[i + 1];
    out[key] = next !== undefined && !next.startsWith('--') ? argv[++i] : 'true';
  }
  return out;
}

function digest(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

const args = parseArgs(process.argv.slice(2));
if (!args.manifest || !args.dir) {
  throw new Error('REQUIRED: --manifest <file> --dir <evidence directory>');
}

const manifestPath = path.resolve(args.manifest);
const baseDir = path.resolve(args.dir);
const rawBase = args.rawBase ? String(args.rawBase).replace(/\/+$/, '') + '/' : null;
const text = readFileSync(manifestPath, 'utf8');
const rows = [];
for (const rawLine of text.split(/\r?\n/)) {
  const line = rawLine.trim();
  if (!line || line.startsWith('#')) continue;
  const parts = line.split(/\s{2,}/);
  if (parts.length < 3) throw new Error(`BAD_MANIFEST_LINE: ${line}`);
  rows.push({ sha256: parts[0], file: parts[1], bytes: Number(parts[2]), generatedAt: parts[3] ?? '' });
}

const seen = new Map();
const duplicates = [];
for (const row of rows) {
  if (seen.has(row.file)) duplicates.push(row.file);
  else seen.set(row.file, row);
}

const results = [];
for (const row of rows) {
  const result = { file: row.file, manifestBytes: row.bytes, manifestSha256: row.sha256 };
  const localPath = path.join(baseDir, row.file);
  try {
    const buf = readFileSync(localPath);
    result.local = {
      present: true,
      bytes: buf.length,
      sha256: digest(buf),
      match: buf.length === row.bytes && digest(buf) === row.sha256,
    };
  } catch {
    result.local = { present: false, bytes: 0, sha256: '', match: false };
  }
  if (rawBase) {
    try {
      const response = await fetch(rawBase + row.file.split(path.sep).join('/'));
      if (!response.ok) {
        result.remote = { present: false, status: response.status, match: false };
      } else {
        const buf = Buffer.from(await response.arrayBuffer());
        const remoteSha = digest(buf);
        result.remote = {
          present: true,
          status: response.status,
          bytes: buf.length,
          sha256: remoteSha,
          match: buf.length === row.bytes && remoteSha === row.sha256,
        };
      }
    } catch (error) {
      result.remote = { present: false, error: String(error?.message ?? error), match: false };
    }
  }
  results.push(result);
}

// Distinct screenshot files must also carry distinct content hashes. This
// catches copied/duplicated evidence that a path-only check would miss.
const screenshotHashBuckets = new Map();
for (const result of results) {
  if (!result.file.startsWith('screenshots/') || !result.file.endsWith('.png')) continue;
  const hash = result.local?.sha256;
  if (!hash) continue;
  if (!screenshotHashBuckets.has(hash)) screenshotHashBuckets.set(hash, []);
  screenshotHashBuckets.get(hash).push(result.file);
}
const duplicateHashes = [...screenshotHashBuckets.values()].filter((files) => files.length > 1);

const summary = {
  manifest: manifestPath,
  dir: baseDir,
  rawBase,
  rows: rows.length,
  screenshots: rows.filter((r) => r.file.startsWith('screenshots/') && r.file.endsWith('.png')).length,
  duplicatePaths: [...new Set(duplicates)],
  duplicateHashes,
  localMatch: results.filter((r) => r.local?.match).length,
  localMismatch: results.filter((r) => !r.local?.match).map((r) => r.file),
  remoteChecked: Boolean(rawBase),
  remoteMatch: rawBase ? results.filter((r) => r.remote?.match).length : null,
  remoteMismatch: rawBase ? results.filter((r) => !r.remote?.match).map((r) => r.file) : [],
};
summary.status =
  summary.duplicatePaths.length === 0 &&
  summary.duplicateHashes.length === 0 &&
  summary.localMismatch.length === 0 &&
  (!rawBase || summary.remoteMismatch.length === 0)
    ? 'PASS'
    : 'FAIL';

console.log(JSON.stringify(summary, null, 2));
if (summary.status !== 'PASS') process.exit(1);
