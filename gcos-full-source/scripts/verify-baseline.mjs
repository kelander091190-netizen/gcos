#!/usr/bin/env node
/**
 * verify-baseline: recompute SHA-256 for every frozen baseline file listed in
 * GCOS_M0_BASELINE_MANIFEST.md §2 table and compare. Exits non-zero on any
 * mismatch/missing. This is a READ-ONLY gate; it never modifies baseline files.
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
// Phase 9 D: the authoritative M0 package was recovered from an explicit
// founder-era documentation backup into baseline/m0/ with its original paths.
// Prefer a root manifest when present; otherwise resolve the recovered package.
// This changes ONLY where the manifest is found — all SHA-256/size checks below
// remain byte-for-byte identical and are still enforced.
const rootManifest = path.join(root, 'GCOS_M0_BASELINE_MANIFEST.md');
const recoveredRoot = path.join(root, 'baseline', 'm0');
const recoveredManifest = path.join(recoveredRoot, 'GCOS_M0_BASELINE_MANIFEST.md');
const manifestPath = existsSync(rootManifest) ? rootManifest : recoveredManifest;
const baselineRoot = manifestPath === recoveredManifest ? recoveredRoot : root;
if (!existsSync(manifestPath)) {
  console.error('[verify-baseline] MANIFEST MISSING');
  process.exit(2);
}
const manifest = readFileSync(manifestPath, 'utf8');

// Parse rows like: | 02 | `docs/02_....md` | ... | 53660 | `bc5a...` | ... |
const rowRe = /^\|\s*\d{2}\s*\|\s*`([^`]+)`\s*\|[^|]*\|[^|]*\|\s*(\d+)\s*\|\s*`([0-9a-f]{64})`/gm;
const entries = [];
for (const m of manifest.matchAll(rowRe)) {
  entries.push({ file: m[1], size: Number(m[2]), hash: m[3] });
}

// PRD DOCX / MD hashes from §1
const docx = manifest.match(/DOCX SHA-256 \| `([0-9a-f]{64})`/)?.[1];
if (docx) entries.push({ file: '01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx', hash: docx });
const md = manifest.match(
  /([0-9a-f]{64})\s+01_PRD\/GCOS_Core_Product_Production_PRD_v2\.2\.md/,
)?.[1];
if (md) entries.push({ file: '01_PRD/GCOS_Core_Product_Production_PRD_v2.2.md', hash: md });

let fail = 0;
for (const e of entries) {
  const abs = path.join(baselineRoot, e.file);
  if (!existsSync(abs)) {
    console.error(`[verify-baseline] MISSING ${e.file}`);
    fail += 1;
    continue;
  }
  const buf = readFileSync(abs);
  const hash = createHash('sha256').update(buf).digest('hex');
  const sizeOk = e.size === undefined || e.size === buf.length;
  if (hash !== e.hash || !sizeOk) {
    console.error(
      `[verify-baseline] MISMATCH ${e.file} (hash ${hash === e.hash ? 'ok' : 'BAD'}, size ${sizeOk ? 'ok' : 'BAD'})`,
    );
    fail += 1;
  }
}
if (fail > 0) {
  console.error(`[verify-baseline] FAIL: ${fail} issue(s) across ${entries.length} baseline files`);
  process.exit(1);
}
console.log(`[verify-baseline] PASS: ${entries.length} baseline files verified OK`);
