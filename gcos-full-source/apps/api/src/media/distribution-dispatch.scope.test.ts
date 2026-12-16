import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import {
  CLAIM_SCOPED_SQL,
  CLAIM_SQL,
  MediaDistributionWorker,
} from './distribution.worker';
import { ChannelAdapterRegistry } from './channel-adapter/channel-adapter.registry';
import { MockChannelAdapter } from './channel-adapter/mock-channel.adapter';

const TENANT_A = '01J0000000000000000000000A';
const OTHER_TENANT = '01J0000000000000000000000B';
const NOW = new Date('2026-12-16T08:00:00.000Z');

interface Call {
  sql: string;
  params?: unknown[];
}

function recordingPool(): { pool: Pool; calls: Call[] } {
  const calls: Call[] = [];
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined,
  };
  return { pool: { connect: async () => client } as unknown as Pool, calls };
}

function makeWorker(pool: Pool): MediaDistributionWorker {
  return new MediaDistributionWorker(pool, new ChannelAdapterRegistry(new MockChannelAdapter()));
}

function claimCall(calls: Call[]): Call {
  const found = calls.find((c) => c.sql.trimStart().startsWith('WITH due AS ('));
  if (!found) throw new Error('claim query not issued');
  return found;
}

describe('R-4 merchant dispatch is tenant-scoped', () => {
  it('scoped SQL adds the tenant predicate INSIDE the LIMIT-ed due CTE', () => {
    expect(CLAIM_SCOPED_SQL).not.toBe(CLAIM_SQL);
    expect(CLAIM_SQL).not.toContain('$5');
    expect(CLAIM_SCOPED_SQL).toContain('AND tenant_id = $5::text');
    const dueEnd = CLAIM_SCOPED_SQL.indexOf('FOR UPDATE SKIP LOCKED');
    expect(dueEnd).toBeGreaterThan(0);
    expect(CLAIM_SCOPED_SQL.indexOf('tenant_id = $5::text')).toBeLessThan(dueEnd);
    expect(CLAIM_SCOPED_SQL.indexOf('tenant_id = $5::text')).toBeGreaterThan(
      CLAIM_SCOPED_SQL.indexOf('WITH due AS ('),
    );
  });

  it('claiming with a tenantId uses the scoped SQL and binds only that tenant', async () => {
    const { pool, calls } = recordingPool();
    const worker = makeWorker(pool);
    await worker.runOnce(NOW, { tenantId: TENANT_A });
    const claim = claimCall(calls);
    expect(claim.sql).toBe(CLAIM_SCOPED_SQL);
    expect(claim.params).toHaveLength(5);
    expect(claim.params?.[4]).toBe(TENANT_A);
    expect(claim.params?.[4]).not.toBe(OTHER_TENANT);
  });

  it('the platform background loop keeps the cross-tenant claim and its 4-parameter shape', async () => {
    const { pool, calls } = recordingPool();
    const worker = makeWorker(pool);
    await worker.runOnce(NOW);
    const claim = claimCall(calls);
    expect(claim.sql).toBe(CLAIM_SQL);
    expect(claim.params).toHaveLength(4);
  });

  it('the merchant controller passes the session tenant and never sets a platform GUC', () => {
    const controller = readFileSync(path.join(__dirname, 'media.controller.ts'), 'utf8');
    const start = controller.indexOf("  @Post('distributions/dispatch')");
    expect(start).toBeGreaterThan(0);
    const handler = controller.slice(start, controller.indexOf("  @Post('distributions')", start));
    expect(handler).toContain('tenantId: this.actor(req).tenantId');
    expect(handler).not.toContain('app.platform_ops_scope');
    expect(handler).not.toContain('set_config');
    expect(controller).not.toContain('app.platform_ops_scope');
    expect(controller).not.toContain('set_config');
  });

  it('the dispatch response exposes aggregate counters only, never row ids or other tenants', () => {
    const controller = readFileSync(path.join(__dirname, 'media.controller.ts'), 'utf8');
    const start = controller.indexOf("  @Post('distributions/dispatch')");
    const handler = controller.slice(start, controller.indexOf("  @Post('distributions')", start));
    expect(handler).not.toContain('results');
    expect(handler).not.toContain('tenant_id');
    expect(handler).not.toContain('summary.worker_id');
  });
});
