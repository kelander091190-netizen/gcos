#!/usr/bin/env node
/**
 * health-check: optional helper to probe a running API health endpoint.
 * Usage: node scripts/health-check.mjs [url]
 */
const url = process.argv[2] ?? 'http://localhost:3001/api/v1/health/live';

try {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  const body = await res.json();
  if (res.ok && body?.ok === true) {
    console.log(`[health-check] PASS ${url}`);
    process.exit(0);
  }
  console.error(`[health-check] FAIL ${url} status=${res.status} body=${JSON.stringify(body)}`);
  process.exit(1);
} catch (error) {
  console.error(`[health-check] BLOCKED ${url}: ${String(error)}`);
  process.exit(1);
}
