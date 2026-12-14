import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { WebsiteController } from './website.controller';
import {
  MerchantRoleGuard,
  MERCHANT_PERMISSION,
} from '../auth/merchant-role.guard';
import {
  MerchantPermission,
  type MerchantPermissionValue,
} from '../auth/merchant-permissions';

/**
 * Phase31 WS-B Fix #1: every website WRITE handler must declare a merchant
 * capability bit and be gated by MerchantRoleGuard, so FINANCE (READ +
 * SETTLEMENT only) can no longer publish / rollback / delete pages.
 * This test reads the REAL decorator metadata and runs the REAL guard.
 */
const TENANT = '01J00000000000000000000001';
const USER = '01J00000000000000000000002';

function ctx(handlerName: string) {
  const req = {
    auth: { tenantId: TENANT, userId: USER, role: 'MERCHANT_STAFF', sessionId: 's' },
    requestId: 'r-website',
    cookies: {},
  };
  return {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => ({ clearCookie: () => undefined }),
    }),
    getHandler: () => (WebsiteController.prototype as unknown as Record<string, unknown>)[handlerName],
    getClass: () => WebsiteController,
  } as never;
}

function makeGuard(role: string): MerchantRoleGuard {
  const client = {
    async query(sql: string) {
      if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql.trim())) return { rowCount: 0, rows: [] };
      if (sql.includes('FROM membership')) {
        return { rowCount: 1, rows: [{ role, tenant_status: 'active' }] };
      }
      if (sql.includes('merchant_permission_audit')) return { rowCount: 1, rows: [] };
      return { rowCount: 0, rows: [] };
    },
    release: () => undefined,
  };
  const pool = {
    connect: async () => client,
    query: async () => ({ rowCount: 0, rows: [] }),
  } as unknown as Pool;
  return new MerchantRoleGuard(pool, new Reflector());
}

const WRITE_HANDLERS: Array<[string, MerchantPermissionValue]> = [
  ['create', MerchantPermission.CREATE],
  ['update', MerchantPermission.UPDATE],
  ['createPage', MerchantPermission.CREATE],
  ['saveDraft', MerchantPermission.UPDATE],
  ['publish', MerchantPermission.PUBLISH],
  ['unpublish', MerchantPermission.PUBLISH],
  ['rollback', MerchantPermission.PUBLISH],
  ['renamePage', MerchantPermission.UPDATE],
  ['deletePage', MerchantPermission.DELETE],
  ['reorderPages', MerchantPermission.UPDATE],
  ['setHomePage', MerchantPermission.UPDATE],
  ['updateSettings', MerchantPermission.SETTINGS_MANAGE],
  ['importTemplate', MerchantPermission.UPDATE],
  ['saveTemplate', MerchantPermission.CREATE],
  ['importRegisteredTemplate', MerchantPermission.UPDATE],
];

describe('Phase31 website write role gate', () => {
  const reflector = new Reflector();

  it('every write handler declares the expected capability bit', () => {
    for (const [handler, permission] of WRITE_HANDLERS) {
      const fn = (WebsiteController.prototype as unknown as Record<string, unknown>)[handler];
      expect(typeof fn).toBe('function');
      expect(reflector.get(MERCHANT_PERMISSION, fn as never)).toBe(permission);
    }
  });

  it('FINANCE is denied on publish / rollback / delete (real guard)', async () => {
    const guard = makeGuard('MERCHANT_FINANCE');
    for (const [handler] of WRITE_HANDLERS) {
      await expect(guard.canActivate(ctx(handler))).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('OWNER is allowed on all write handlers (real guard)', async () => {
    const guard = makeGuard('MERCHANT_OWNER');
    for (const [handler] of WRITE_HANDLERS) {
      await expect(guard.canActivate(ctx(handler))).resolves.toBe(true);
    }
  });

  it('STAFF may publish but may not delete or change settings', async () => {
    const guard = makeGuard('MERCHANT_STAFF');
    await expect(guard.canActivate(ctx('publish'))).resolves.toBe(true);
    await expect(guard.canActivate(ctx('deletePage'))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard.canActivate(ctx('updateSettings'))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
