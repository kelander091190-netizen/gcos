// Phase16 final acceptance verifier (read-only).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'docs/internal-readiness/phase16');
const REQUIRED = [
  'P16_FINAL_AUDIT_REPORT.md',
  'P16_REQUIREMENT_TRACEABILITY_MATRIX.md',
  'P16_HISTORY_VERIFICATION.md',
  'P16_THREE_SIDE_E2E_AUDIT.md',
  'P16_SECURITY_DB_AUDIT.md',
  'P16_ARCHITECTURE_DEBT_REPORT.md',
  'P16_W3_PRODUCT_VISUAL_AUDIT.md',
  'P16_F_COMPLETION_RATE_REPORT.md',
  'P16_RISK_GAP_REGISTER.md',
  'P16_ROADMAP.md',
  'P16_A_SPEC_INVENTORY.md',
  'P16_EVIDENCE_INDEX.md',
];
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

let pass = true;
for (const name of REQUIRED) {
  const fp = path.join(OUT, name);
  if (!fs.existsSync(fp)) { console.log('MISSING', name); pass = false; continue; }
  const txt = fs.readFileSync(fp, 'utf8');
  const placeholders = (txt.match(/TODO|TBD|待补充|PLACEHOLDER|FIXME/gi) || []).length;
  console.log(name, txt.length + ' chars', 'sha=' + sha(fp).slice(0, 12), 'placeholders=' + placeholders);
  if (placeholders > 0) pass = false;
}

// Matrix integrity
const matrix = JSON.parse(fs.readFileSync(path.join(OUT, 'P16_REQUIREMENT_TRACEABILITY_MATRIX.json'), 'utf8'));
const allowed = new Set(['DONE','PARTIAL','NOT_IMPLEMENTED','BLOCKED_EXTERNAL','BLOCKED_AUTHORIZATION','NOT_VERIFIED']);
const badStatus = matrix.filter((r) => !allowed.has(r.status));
const ids = matrix.map((r) => r.id);
const dupIds = ids.filter((id, i) => ids.indexOf(id) !== i);
console.log('MATRIX rows=' + matrix.length, 'badStatus=' + badStatus.length, 'dupIds=' + dupIds.length);
if (matrix.length !== 136 || badStatus.length || dupIds.length) pass = false;

// Frozen guards
const frozen = {
  'apps/api/src/auth/session.guard.ts': 'ae4ce7cd',
  'apps/api/src/platform/platform.guard.ts': '1f2cf6c2',
};
for (const [rel, prefix] of Object.entries(frozen)) {
  const h = sha(path.join(ROOT, rel));
  const ok = h.startsWith(prefix);
  console.log('FROZEN', rel, h.slice(0, 12), ok ? 'OK' : 'CHANGED');
  if (!ok) pass = false;
}

console.log('PHASE16_ACCEPTANCE', pass ? 'PASS' : 'FAIL');
process.exit(pass ? 0 : 1);
