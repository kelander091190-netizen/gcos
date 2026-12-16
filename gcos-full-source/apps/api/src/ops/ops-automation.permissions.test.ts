import 'reflect-metadata';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLATFORM_PERMISSION } from '../platform/platform.guard';
import {
  OPS_PERMISSIONS,
  PLATFORM_ROLE_PERMISSIONS,
  PLATFORM_SRE_PERMISSIONS,
} from './ops.constants';
import { PlatformAutomationController } from './platform-automation.controller';

const repoRoot = path.resolve(__dirname, '../../../..');

function permissionOf(handler: keyof PlatformAutomationController): unknown {
  const fn = PlatformAutomationController.prototype[handler] as unknown as object;
  return Reflect.getMetadata(PLATFORM_PERMISSION, fn);
}

const OUTBOX_READ_ROUTES = ['outboxHealth', 'outboxDetail'] as const;
const OUTBOX_MUTATE_ROUTES = ['outboxRunOnce', 'outboxReplay'] as const;
const SLA_READ_ROUTES = [
  'slaRules',
  'slaSummary',
  'slaHealth',
  'slaInstances',
  'slaInstance',
] as const;
const SLA_MUTATE_ROUTES = [
  'slaRuleCreate',
  'slaRuleEnable',
  'slaRunOnce',
  'slaStart',
  'slaPause',
  'slaResume',
  'slaComplete',
] as const;

describe('platform automation route permission bits', () => {
  it('every outbox read route requires platform:ops:outbox:read', () => {
    for (const h of OUTBOX_READ_ROUTES) {
      expect(permissionOf(h), h).toBe(OPS_PERMISSIONS.OUTBOX_READ);
    }
  });

  it('every outbox mutation route requires platform:ops:outbox:manage', () => {
    for (const h of OUTBOX_MUTATE_ROUTES) {
      expect(permissionOf(h), h).toBe(OPS_PERMISSIONS.OUTBOX_MUTATE);
    }
  });

  it('every SLA read route requires platform:ops:sla:read', () => {
    for (const h of SLA_READ_ROUTES) {
      expect(permissionOf(h), h).toBe(OPS_PERMISSIONS.SLA_READ);
    }
  });

  it('every SLA mutation route requires platform:ops:sla:manage', () => {
    for (const h of SLA_MUTATE_ROUTES) {
      expect(permissionOf(h), h).toBe(OPS_PERMISSIONS.SLA_MUTATE);
    }
  });

  it('no automation route is left without an explicit permission bit', () => {
    for (const h of [
      ...OUTBOX_READ_ROUTES,
      ...OUTBOX_MUTATE_ROUTES,
      ...SLA_READ_ROUTES,
      ...SLA_MUTATE_ROUTES,
    ] as const) {
      expect(typeof permissionOf(h), h).toBe('string');
    }
  });

  it('no automation route is gated by a refund-decision bit', () => {
    for (const h of [
      ...OUTBOX_READ_ROUTES,
      ...OUTBOX_MUTATE_ROUTES,
      ...SLA_READ_ROUTES,
      ...SLA_MUTATE_ROUTES,
    ] as const) {
      expect(permissionOf(h), h).not.toBe('platform:refund:decide');
      expect(permissionOf(h), h).not.toBe('platform:refund:resolve');
    }
  });
});

const matrixSql = readFileSync(
  path.join(repoRoot, 'infrastructure/db/0065_phase_platform_media_read_permission.sql'),
  'utf8',
);

function sqlRoleArray(role: string): string[] {
  const marker = "WHEN '" + role + "' THEN ARRAY[";
  const start = matrixSql.indexOf(marker);
  if (start < 0) throw new Error('role block missing: ' + role);
  const end = matrixSql.indexOf(']', start);
  return [...matrixSql.slice(start, end).matchAll(/'([^']+)'/g)]
    .map((m) => m[1])
    .filter((v) => v !== role);
}

const staticMatrix: Record<string, readonly string[]> = {
  PLATFORM_OWNER: PLATFORM_ROLE_PERMISSIONS.PLATFORM_OWNER,
  PLATFORM_ADMIN: PLATFORM_ROLE_PERMISSIONS.PLATFORM_ADMIN,
  PLATFORM_SUPPORT: PLATFORM_ROLE_PERMISSIONS.PLATFORM_SUPPORT,
  PLATFORM_VIEWER: PLATFORM_ROLE_PERMISSIONS.PLATFORM_VIEWER,
  PLATFORM_SRE: PLATFORM_SRE_PERMISSIONS,
};

describe('static role projection is tied to the DB matrix (0062 + 0065)', () => {
  it('matches gcos_platform_role_permissions() exactly for all five roles', () => {
    for (const role of Object.keys(staticMatrix)) {
      expect(staticMatrix[role], role).toEqual(sqlRoleArray(role));
    }
  });

  it('DB end-state sizes are OWNER 21 / ADMIN 20 / SUPPORT 13 / VIEWER 8 / SRE 7', () => {
    expect(sqlRoleArray('PLATFORM_OWNER')).toHaveLength(21);
    expect(sqlRoleArray('PLATFORM_ADMIN')).toHaveLength(20);
    expect(sqlRoleArray('PLATFORM_SUPPORT')).toHaveLength(13);
    expect(sqlRoleArray('PLATFORM_VIEWER')).toHaveLength(8);
    expect(sqlRoleArray('PLATFORM_SRE')).toHaveLength(7);
  });

  it('every role holds platform:ops:media:read', () => {
    for (const role of Object.keys(staticMatrix)) {
      expect(staticMatrix[role], role).toContain('platform:ops:media:read');
    }
    expect(OPS_PERMISSIONS.MEDIA_READ).toBe('platform:ops:media:read');
  });

  it('VIEWER has no automation manage bit; SUPPORT is read-only', () => {
    expect(staticMatrix.PLATFORM_VIEWER).not.toContain(OPS_PERMISSIONS.OUTBOX_MUTATE);
    expect(staticMatrix.PLATFORM_VIEWER).not.toContain(OPS_PERMISSIONS.SLA_MUTATE);
    expect(staticMatrix.PLATFORM_SUPPORT).toContain(OPS_PERMISSIONS.OUTBOX_READ);
    expect(staticMatrix.PLATFORM_SUPPORT).toContain(OPS_PERMISSIONS.SLA_READ);
    expect(staticMatrix.PLATFORM_SUPPORT).not.toContain(OPS_PERMISSIONS.OUTBOX_MUTATE);
    expect(staticMatrix.PLATFORM_SUPPORT).not.toContain(OPS_PERMISSIONS.SLA_MUTATE);
  });

  it('OWNER, ADMIN and SRE can manage both automation domains', () => {
    for (const role of ['PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_SRE']) {
      for (const bit of [
        OPS_PERMISSIONS.OUTBOX_READ,
        OPS_PERMISSIONS.OUTBOX_MUTATE,
        OPS_PERMISSIONS.SLA_READ,
        OPS_PERMISSIONS.SLA_MUTATE,
      ]) {
        expect(staticMatrix[role], role + ' ' + bit).toContain(bit);
      }
    }
  });
});

/**
 * Database-side regression. Migration 0062 is owned by db-lead. If it is absent the block is skipped
 * instead of pretending the matrix exists.
 */
const migrationPath = path.join(repoRoot, 'infrastructure/db/0062_phase_platform_ops_permissions.sql');
const hasMigration = existsSync(migrationPath);
const describeDb = hasMigration ? describe : describe.skip;

describeDb('0062 role matrix grants the automation bits', () => {
  // readFileSync runs inside the body, so a missing migration can never throw
  // at collection time; describeDb is already skipped in that case.
  let sql = '';
  const load = (): string => {
    if (!sql) sql = readFileSync(migrationPath, 'utf8');
    return sql;
  };

  function roleBlock(role: string): string {
    const source = load();
    const start = source.indexOf(`WHEN '${role}' THEN ARRAY[`);
    if (start < 0) throw new Error(`role block missing: ${role}`);
    return source.slice(start, source.indexOf(']', start));
  }

  it('OWNER / ADMIN / SRE hold all four bits', () => {
    for (const role of ['PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_SRE']) {
      const block = roleBlock(role);
      for (const bit of [
        OPS_PERMISSIONS.OUTBOX_READ,
        OPS_PERMISSIONS.OUTBOX_MUTATE,
        OPS_PERMISSIONS.SLA_READ,
        OPS_PERMISSIONS.SLA_MUTATE,
      ]) {
        expect(block, `${role} ${bit}`).toContain(`'${bit}'`);
      }
    }
  });

  it('SUPPORT holds only the read bits', () => {
    const block = roleBlock('PLATFORM_SUPPORT');
    expect(block).toContain(`'${OPS_PERMISSIONS.OUTBOX_READ}'`);
    expect(block).toContain(`'${OPS_PERMISSIONS.SLA_READ}'`);
    expect(block).not.toContain(`'${OPS_PERMISSIONS.OUTBOX_MUTATE}'`);
    expect(block).not.toContain(`'${OPS_PERMISSIONS.SLA_MUTATE}'`);
  });

  it('VIEWER holds none of the four bits', () => {
    const block = roleBlock('PLATFORM_VIEWER');
    for (const bit of [
      OPS_PERMISSIONS.OUTBOX_READ,
      OPS_PERMISSIONS.OUTBOX_MUTATE,
      OPS_PERMISSIONS.SLA_READ,
      OPS_PERMISSIONS.SLA_MUTATE,
    ]) {
      expect(block, bit).not.toContain(`'${bit}'`);
    }
  });
});
