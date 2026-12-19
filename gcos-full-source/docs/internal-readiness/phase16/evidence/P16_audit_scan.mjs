// Phase16 independent audit scanner. Read-only: verifies referenced paths exist
// and re-scans source symbols for requirements previously marked NOT_IMPLEMENTED.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const matrix = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/prd-audit/matrix_136.json'), 'utf8'));

// Collect all source/test file paths once.
function walk(dir, out = []) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '.next' || e.name === 'dist' || e.name === '.git') continue;
      walk(full, out);
    } else if (/\.(ts|tsx|js|mjs|sql|json)$/.test(e.name)) {
      out.push(path.relative(ROOT, full).replace(/\\/g, '/'));
    }
  }
  return out;
}

const allFiles = [
  ...walk(path.join(ROOT, 'apps/api/src')),
  ...walk(path.join(ROOT, 'apps/web/src')),
  ...walk(path.join(ROOT, 'apps/worker/src')),
  ...walk(path.join(ROOT, 'packages')),
  ...walk(path.join(ROOT, 'infrastructure')),
  ...walk(path.join(ROOT, 'tests')),
  ...walk(path.join(ROOT, 'baseline')),
];
const fileSet = new Set(allFiles);

function extractPaths(text) {
  // Matrix code/test cells mix full paths, bare basenames and prose. Capture any
  // token that looks like a source file (with optional :line suffix).
  const re = /[\w.\[\]@-]+\.(?:tsx|ts|mjs|js|sql|json)(?::\d+)?/g;
  return [...new Set((text.match(re) || []).map((p) => p.replace(/:\d+$/, '')))];
}

function resolvePath(p) {
  if (fileSet.has(p)) return true;
  return allFiles.some((f) => f === p || f.endsWith('/' + p));
}

// Keyword map for a semantic re-scan of previously NOT_IMPLEMENTED requirements.
const RESCAN = {
  'AUTH-002': ['verifyEmail', 'emailVerification', 'verification', 'verify-email'],
  'AUTH-004': ['mfaEnrollment', 'mfa', 'Mfa', 'MFa', 'recovery-code', 'recoveryCode'],
  'AUTH-005': ['resetPassword', 'requestPasswordReset', 'password-reset', 'passwordReset'],
  'AUTH-008': ['requestIdentityExport', 'export', 'closeAccount', 'deleteAccount'],
  'TEN-007': ['tenant.*export', 'tenant.*close', 'archiveTenant'],
  'ORD-007': ['autoComplete', 'auto-complete', 'acceptance', 'fulfill.*complete'],
  'FEE-007': ['fee.*simulat', 'simulate.*fee', 'fee.*audit'],
  'FIN-005': ['finance.*export', 'period.*lock', 'periodClose', 'fiscal'],
  'SUB-001': ['subscription', 'entitlement', 'plan'],
  'SUB-002': ['subscription', 'billing', 'invoice'],
  'SUB-003': ['subscription', 'upgrade', 'downgrade'],
  'SUB-004': ['entitlement', 'plan.*permission', 'feature.*flag'],
  'USAGE-001': ['usageEvent', 'metering', 'quota', 'usage'],
  'USAGE-002': ['quota', 'usage.*limit', 'overage', 'warning'],
  'USAGE-003': ['usage.*bill', 'metering.*charge', 'usage'],
  'NOT-003': ['notification.*preference', 'unsubscribe', 'optOut', 'preference'],
  'GEO-001': ['countryPolicy', 'geoPolicy', 'corridor', 'country'],
  'GEO-003': ['countryPolicy', 'merchant.*eligib', 'market.*eligib'],
  'GEO-004': ['price.*disclos', 'fee.*disclos', 'corridor'],
  'GEO-005': ['taxPolicy', 'tax.*responsib', 'tax'],
  'OPS-003': ['incident', '事故'],
  'OPS-005': ['disaster', 'recovery', 'backup', 'failover'],
  'OPS-006': ['capacity', 'cost.*manage', 'budget'],
};

function rescan(kws) {
  const hits = [];
  for (const f of allFiles) {
    let content;
    try { content = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { continue; }
    for (const kw of kws) {
      let re;
      try { re = new RegExp(kw, 'i'); } catch { continue; }
      if (re.test(content)) { hits.push({ file: f, kw }); break; }
    }
  }
  return hits;
}

const results = [];
for (const r of matrix) {
  const codePaths = extractPaths(r.code || '');
  const testPaths = extractPaths(r.test || '');
  const codeResolved = codePaths.filter(resolvePath);
  const testResolved = testPaths.filter(resolvePath);
  const rec = {
    id: r.id,
    title: r.title,
    priority: r.priority,
    histStatus: r.status,
    codePaths,
    codeResolved,
    testPaths,
    testResolved,
  };
  if (RESCAN[r.id]) rec.rescanHits = rescan(RESCAN[r.id]).slice(0, 30);
  results.push(rec);
}

fs.writeFileSync(
  path.join(ROOT, 'docs/internal-readiness/phase16/evidence/P16_path_verification.json'),
  JSON.stringify(results, null, 2),
);

console.log('total', results.length);
const noCodePath = results.filter((r) => r.codePaths.length === 0);
const pathMismatch = results.filter((r) => r.codePaths.length > 0 && r.codeResolved.length < r.codePaths.length);
console.log('noCodePath', noCodePath.length, noCodePath.map((r) => r.id).join(','));
console.log('pathMismatch', pathMismatch.length, pathMismatch.map((r) => r.id).join(','));
const rescanned = results.filter((r) => r.rescanHits && r.rescanHits.length > 0);
console.log('NOT_IMPL_with_source_hits', rescanned.length);
rescanned.forEach((r) => console.log('  ' + r.id + ' (' + r.title + '): ' + r.rescanHits.length + ' files e.g. ' + r.rescanHits[0].file));
