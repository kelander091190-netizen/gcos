#!/usr/bin/env node
/**
 * Phase33 source manifest generator.
 * Produces docs/internal-readiness/phase33/PHASE33_SOURCE_MANIFEST.sha256
 * over ALL Phase33-owned source, migrations, scripts, reports and evidence.
 * Re-runnable: always recomputes from current bytes (no stale hashes).
 */
import { createHash } from 'node:crypto';
import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = process.cwd();
const P33 = join(ROOT, 'docs', 'internal-readiness', 'phase33');
const OUT = join(P33, 'PHASE33_SOURCE_MANIFEST.sha256');

// Directories / globs that are Phase33 deliverables. All paths workspace-relative.
const INCLUDE_DIRS = [
  'apps/api/src/fees',
  'docs/internal-readiness/phase33',
];
const INCLUDE_FILES_EXACT = [
  'apps/api/src/app.module.ts',
  'apps/api/src/financial-ledger/observation/financial-observation.module.ts',
  'apps/api/src/financial-ledger/observation/reconciliation-difference.service.ts',
  'apps/api/src/financial-ledger/observation/reconciliation-difference.types.ts',
  'apps/api/src/financial-ledger/observation/reconciliation-difference.test.ts',
  'apps/api/src/financial-ledger/observation/reconciliation-differences.controller.ts',
  'apps/api/src/payment-intake/in-memory-payment-intake.store.ts',
  'apps/api/src/payment-intake/index.ts',
  'apps/api/src/payment-intake/payment-core-phase33.test.ts',
  'apps/api/src/payment-intake/payment-intake.module.ts',
  'apps/api/src/payment-intake/payment-intake.store.ts',
  'apps/api/src/payment-intake/payment-query.controller.test.ts',
  'apps/api/src/payment-intake/payment-query.controller.ts',
  'apps/api/src/payment-intake/payment-query.dto.ts',
  'apps/api/src/payment-intake/payment-query.service.test.ts',
  'apps/api/src/payment-intake/payment-query.service.ts',
  'apps/api/src/payment-intake/postgres-payment-intake.store.ts',
  'apps/api/src/providers/adapters/in-memory-webhook-audit.store.ts',
  'apps/api/src/providers/adapters/mock-sandbox.adapter.ts',
  'apps/api/src/providers/capability-declaration.test.ts',
  'apps/api/src/providers/capability-declaration.ts',
  'apps/api/src/providers/mock-sandbox.adapter.test.ts',
  'apps/api/src/providers/provider-binding.store.ts',
  'apps/api/src/providers/provider-error-mapping.test.ts',
  'apps/api/src/providers/provider-error-mapping.ts',
  'apps/api/src/providers/provider-registry.ts',
  'apps/api/src/providers/provider-webhook-security.test.ts',
  'apps/api/src/providers/provider-webhook.service.ts',
  'apps/api/src/providers/provider.types.ts',
  'apps/api/src/providers/providers.module.ts',
  'apps/api/src/refund/refund-buyer.controller.ts',
  'apps/api/src/unified/fee-simulation.ts',
  'apps/api/src/unified/postgres-unified.repository.ts',
  'apps/api/src/unified/reconciliation.ts',
  'apps/api/src/unified/subscription-lifecycle.test.ts',
  'apps/api/src/unified/subscription.controller.ts',
  'apps/api/src/unified/subscription.dto.ts',
  'apps/api/src/unified/subscription.service.ts',
  'apps/api/src/unified/subscription.ts',
  'apps/web/src/__tests__/phase33-frontend.test.ts',
  'apps/web/src/app/(buyer)/notifications/page.tsx',
  'apps/web/src/app/dashboard/settings/subscription/page.tsx',
  'apps/web/src/app/dashboard/settlement/page.tsx',
  'apps/web/src/app/dashboard/transactions/page.tsx',
  'apps/web/src/app/platform/(console)/reconciliation/page.tsx',
  'apps/web/src/app/platform/(console)/settings/page.tsx',
  'apps/web/src/components/domain/PlatformCapabilityPanels.tsx',
  'apps/web/src/components/domain/SimpleTablePageView.tsx',
  'apps/web/src/components/domain/SubscriptionLifecycleActions.tsx',
  'apps/web/src/components/domain/TransactionLedgerView.tsx',
  'apps/web/src/lib/api-endpoints.ts',
  'apps/web/src/lib/capability.ts',
  'apps/web/src/lib/phase33-facts.ts',
  'apps/web/src/lib/use-api-list.ts',
  'infrastructure/db/0052_phase33_fee_rules.sql',
  'infrastructure/db/0052_phase33_fee_rules.down.sql',
  'infrastructure/db/0053_phase33_subscription_lifecycle.sql',
  'infrastructure/db/0053_phase33_subscription_lifecycle.down.sql',
  'scripts/phase33_isolated_verify.sh',
  'scripts/phase33-generate-manifest.mjs',
];

const SKIP = new Set(['node_modules', '.git', '.next', '__pycache__']);

function walk(dir, acc) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return acc; }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) walk(full, acc);
    } else if (e.isFile()) {
      acc.add(relative(ROOT, full).split(sep).join('/'));
    }
  }
  return acc;
}

const files = new Set(INCLUDE_FILES_EXACT.filter((f) => statSync(join(ROOT, f), { throwIfNoEntry: false })?.isFile()));
for (const d of INCLUDE_DIRS) walk(join(ROOT, d), files);
files.delete(relative(P33, OUT).split(sep).join('/')); // never self-hash
files.delete('docs/internal-readiness/phase33/PHASE33_SOURCE_MANIFEST.sha256');

const lines = [];
let ok = 0, missing = 0;
for (const f of [...files].sort()) {
  const abs = join(ROOT, f);
  if (!statSync(abs, { throwIfNoEntry: false })?.isFile()) { missing++; continue; }
  const hash = createHash('sha256').update(readFileSync(abs)).digest('hex');
  lines.push(`${hash}  ${f}`);
  ok++;
}
const header = [
  '# Phase33 source manifest — SHA-256 (files hashed from current bytes)',
  `# generated: ${new Date().toISOString()}`,
  `# files: ${ok} (missing: ${missing})`,
  '# format: <sha256>  <workspace-relative-path>',
  '',
].join('\n');
writeFileSync(OUT, header + lines.join('\n') + '\n', 'utf8');
console.log(`MANIFEST_WRITTEN=${OUT}`);
console.log(`FILES_HASHED=${ok} MISSING=${missing}`);
if (missing > 0) process.exitCode = 1;
