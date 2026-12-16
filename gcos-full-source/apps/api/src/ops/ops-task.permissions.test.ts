import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLATFORM_PERMISSION } from '../platform/platform.guard';
import { OPS_PERMISSIONS } from './ops.constants';
import { PlatformOpsController } from './platform-ops.controller';

const repoRoot = path.resolve(__dirname, '../../../..');

function permissionOf(handler: keyof PlatformOpsController): unknown {
  const fn = PlatformOpsController.prototype[handler] as unknown as object;
  return Reflect.getMetadata(PLATFORM_PERMISSION, fn);
}

function roleBlock(sql: string, role: string): string {
  const start = sql.indexOf(`WHEN '${role}' THEN ARRAY[`);
  if (start < 0) throw new Error(`role block missing: ${role}`);
  const end = sql.indexOf(']', start);
  return sql.slice(start, end);
}

describe('Platform task centre route permissions (server-side decorators)', () => {
  it('reads require DISPUTE_READ = platform:order:read', () => {
    expect(permissionOf('tasks')).toBe(OPS_PERMISSIONS.DISPUTE_READ);
    expect(permissionOf('taskDetail')).toBe(OPS_PERMISSIONS.DISPUTE_READ);
    expect(OPS_PERMISSIONS.DISPUTE_READ).toBe('platform:order:read');
  });

  it('writes require PLATFORM_DECIDE = platform:refund:resolve', () => {
    for (const h of ['assignTask', 'startTask', 'completeTask', 'cancelTask'] as const) {
      expect(permissionOf(h)).toBe(OPS_PERMISSIONS.PLATFORM_DECIDE);
    }
    expect(OPS_PERMISSIONS.PLATFORM_DECIDE).toBe('platform:refund:resolve');
  });

  it('no task-centre route is left without an explicit permission bit', () => {
    for (const h of ['tasks', 'taskDetail', 'assignTask', 'startTask', 'completeTask', 'cancelTask'] as const) {
      expect(typeof permissionOf(h)).toBe('string');
    }
  });
});

describe('0057 permission matrix matches task-centre route requirements', () => {
  const sql = readFileSync(
    path.join(repoRoot, 'infrastructure/db/0057_phase_unified_platform_permission_restore.sql'),
    'utf8',
  );
  const read = OPS_PERMISSIONS.DISPUTE_READ;
  const write = OPS_PERMISSIONS.PLATFORM_DECIDE;

  it('OWNER and ADMIN can read and decide', () => {
    for (const role of ['PLATFORM_OWNER', 'PLATFORM_ADMIN']) {
      const block = roleBlock(sql, role);
      expect(block).toContain(`'${read}'`);
      expect(block).toContain(`'${write}'`);
    }
  });

  it('SUPPORT and VIEWER can read but cannot decide', () => {
    for (const role of ['PLATFORM_SUPPORT', 'PLATFORM_VIEWER']) {
      const block = roleBlock(sql, role);
      expect(block).toContain(`'${read}'`);
      expect(block).not.toContain(`'${write}'`);
    }
  });

  it('SRE has neither task-centre bit (least privilege, fixed 2-bit set)', () => {
    const block = roleBlock(sql, 'PLATFORM_SRE');
    expect(block).not.toContain(`'${read}'`);
    expect(block).not.toContain(`'${write}'`);
    expect(block).toContain("'platform:dashboard:read'");
    expect(block).toContain("'platform:role:manage'");
  });
});

describe('platform automation no longer borrows refund-decision rights', () => {
  it('outbox and SLA use their own bits', () => {
    expect(OPS_PERMISSIONS.OUTBOX_READ).toBe('platform:ops:outbox:read');
    expect(OPS_PERMISSIONS.OUTBOX_MUTATE).toBe('platform:ops:outbox:manage');
    expect(OPS_PERMISSIONS.SLA_READ).toBe('platform:ops:sla:read');
    expect(OPS_PERMISSIONS.SLA_MUTATE).toBe('platform:ops:sla:manage');
  });

  it('the refund-decision bit is kept only as a deprecated historical alias', () => {
    expect(OPS_PERMISSIONS.LEGACY_OUTBOX_MUTATE).toBe('platform:refund:decide');
    expect(OPS_PERMISSIONS.LEGACY_OUTBOX_READ).toBe('platform:dashboard:read');
    expect(OPS_PERMISSIONS.OUTBOX_MUTATE).not.toBe('platform:refund:decide');
  });

  it('no live permission constant in this file equals the deprecated aliases', () => {
    const live = [
      OPS_PERMISSIONS.OUTBOX_READ,
      OPS_PERMISSIONS.OUTBOX_MUTATE,
      OPS_PERMISSIONS.SLA_READ,
      OPS_PERMISSIONS.SLA_MUTATE,
    ];
    expect(live).not.toContain('platform:refund:decide');
    expect(live).not.toContain('platform:dashboard:read');
  });
});
