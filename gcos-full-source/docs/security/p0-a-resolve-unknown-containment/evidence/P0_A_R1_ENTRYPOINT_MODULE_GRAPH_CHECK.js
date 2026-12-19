const fs = require('fs');
const path = require('path');

const root = path.resolve(process.argv[2] || 'apps/api/dist');
const entry = path.join(root, 'main.js');
const seen = new Set();
const queue = [entry];

function resolveLocalRequire(fromFile, specifier) {
  if (!specifier.startsWith('.')) return null;
  let resolved = path.resolve(path.dirname(fromFile), specifier);
  if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
    resolved = path.join(resolved, 'index.js');
  }
  if (!resolved.endsWith('.js')) resolved += '.js';
  return fs.existsSync(resolved) ? resolved : null;
}

while (queue.length > 0) {
  const current = queue.shift();
  if (seen.has(current)) continue;
  seen.add(current);
  const source = fs.readFileSync(current, 'utf8');
  const requires = source.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g);
  for (const match of requires) {
    const resolved = resolveLocalRequire(current, match[1]);
    if (resolved && !seen.has(resolved)) queue.push(resolved);
  }
}

const oldBranchPattern =
  /providerFundSource:\s*input\.resolution\s*===\s*["']SUCCEEDED["']\s*\?\s*["']GCOS_CASH_CLEARING["']/;
const oldBranchFiles = [];
for (const file of seen) {
  const source = fs.readFileSync(file, 'utf8');
  if (oldBranchPattern.test(source)) {
    oldBranchFiles.push(path.relative(root, file).replace(/\\/g, '/'));
  }
}

const hasLocal = (relativePath) => seen.has(path.join(root, relativePath));
const result = {
  status: 'PENDING',
  entry: 'dist/main.js',
  entry_exists: fs.existsSync(entry),
  dist_module_count: seen.size,
  loads_refund_service: hasLocal('refund/refund.service.js'),
  loads_fail_closed_adapter: hasLocal('refund/adapters/fail-closed-unknown-recovery-evidence.adapter.js'),
  loads_order_binding_adapter: hasLocal('refund/adapters/order-binding-unknown-recovery.adapter.js'),
  reachable_old_gcc_recovery_branch_files: oldBranchFiles,
};
const pass =
  result.entry_exists &&
  result.loads_refund_service &&
  result.loads_fail_closed_adapter &&
  result.loads_order_binding_adapter &&
  oldBranchFiles.length === 0;
result.status = pass ? 'PASS' : 'FAIL';
console.log(JSON.stringify(result, null, 2));
if (!pass) process.exit(1);
