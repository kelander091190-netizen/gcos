import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ExecutionContext } from '@nestjs/common';
import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import {
  hasMerchantPermission,
  MerchantPermission,
  MERCHANT_ROLE,
  MerchantPermissionValue,
} from './merchant-permissions';
import {
  MerchantOwnerOnly,
  MerchantRoleGuard,
  MERCHANT_OWNER_ONLY,
  MERCHANT_PERMISSION,
  RequireMerchantPermission,
} from './merchant-role.guard';
import { MerchantController } from '../merchant/merchant.controller';
import { MerchantOperationsController } from '../merchant/merchant-operations.controller';
import { OrderController } from '../order/order.controller';
import { ProductController } from '../product/product.controller';
import { StoreController } from '../store/store.controller';
import { SettlementCenterController } from '../settlement/settlement-center.controller';

interface MembershipFixture {
  tenantId: string;
  userId: string;
  role: string;
  tenantStatus: string;
}

const TENANT = '01J00000000000000000000001';
const USER = '01J00000000000000000000002';
const OTHER_TENANT = '01J00000000000000000000003';

function makePool(
  membership: MembershipFixture | null,
  failQuery = false,
): { pool: Pool; audit: Array<{ result: string; action: string }> } {
  const audit: Array<{ result: string; action: string }> = [];
  const client = {
    async query(sql: string, params?: unknown[]) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes('FROM membership')) {
        if (failQuery) throw new Error('membership read failed');
        if (!membership) return { rowCount: 0, rows: [] };
        const [tenantId, userId] = params ?? [];
        if (tenantId !== membership.tenantId || userId !== membership.userId) {
          return { rowCount: 0, rows: [] };
        }
        return {
          rowCount: 1,
          rows: [{ role: membership.role, tenant_status: membership.tenantStatus }],
        };
      }
      if (sql.includes('INSERT INTO public.merchant_permission_audit')) {
        const values = params ?? [];
        audit.push({ result: String(values[5]), action: String(values[4]) });
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    },
    release: () => undefined,
  };
  return { pool: { connect: async () => client } as unknown as Pool, audit };
}

function makeContext(
  handler: () => void,
  auth?: { userId: string; tenantId: string; role: string; sessionId: string },
  body?: Record<string, unknown>,
): ExecutionContext {
  const req = { auth, body, requestId: 'req-test', method: 'GET' };
  return {
    switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({}) }),
    getHandler: () => handler,
    getClass: () => class TestController {},
  } as unknown as ExecutionContext;
}

function fixture(role: string): MembershipFixture {
  return { tenantId: TENANT, userId: USER, role, tenantStatus: 'active' };
}

const auth = (tenantId = TENANT) => ({
  userId: USER,
  tenantId,
  role: 'STALE_CLAIM_MUST_BE_IGNORED',
  sessionId: 'session-1',
});

describe('Phase 13 merchant permission matrix', () => {
  const all = Object.values(MerchantPermission) as MerchantPermissionValue[];

  it('owner has every merchant capability', () => {
    for (const permission of all) {
      expect(hasMerchantPermission(MERCHANT_ROLE.OWNER, permission)).toBe(true);
    }
  });

  it('staff has only READ/CREATE/UPDATE/PUBLISH/REVIEW', () => {
    const expected: MerchantPermissionValue[] = [
      MerchantPermission.READ,
      MerchantPermission.CREATE,
      MerchantPermission.UPDATE,
      MerchantPermission.PUBLISH,
      MerchantPermission.REVIEW,
    ];
    for (const permission of all) {
      expect(hasMerchantPermission(MERCHANT_ROLE.STAFF, permission)).toBe(
        expected.includes(permission),
      );
    }
  });

  it('finance has only READ/SETTLEMENT_READ/SETTLEMENT_REQUEST', () => {
    const expected: MerchantPermissionValue[] = [
      MerchantPermission.READ,
      MerchantPermission.SETTLEMENT_READ,
      MerchantPermission.SETTLEMENT_REQUEST,
    ];
    for (const permission of all) {
      expect(hasMerchantPermission(MERCHANT_ROLE.FINANCE, permission)).toBe(
        expected.includes(permission),
      );
    }
  });

  it('staff and finance never receive owner-only or money capabilities', () => {
    const denied = [
      MerchantPermission.DELETE,
      MerchantPermission.REFUND,
      MerchantPermission.MEMBER_MANAGE,
      MerchantPermission.SETTINGS_MANAGE,
    ];
    for (const role of [MERCHANT_ROLE.STAFF, MERCHANT_ROLE.FINANCE]) {
      for (const permission of denied) {
        expect(hasMerchantPermission(role, permission)).toBe(false);
      }
    }
  });

  it('merchant capabilities are not platform permissions', () => {
    for (const permission of all) expect(permission.startsWith('platform:')).toBe(false);
  });
});

describe('MerchantRoleGuard', () => {
  it('allows each role exactly according to the DB-derived matrix', async () => {
    const cases: Array<[string, MerchantPermissionValue, boolean]> = [
      [MERCHANT_ROLE.OWNER, MerchantPermission.REFUND, true],
      [MERCHANT_ROLE.STAFF, MerchantPermission.PUBLISH, true],
      [MERCHANT_ROLE.STAFF, MerchantPermission.REFUND, false],
      [MERCHANT_ROLE.FINANCE, MerchantPermission.SETTLEMENT_READ, true],
      [MERCHANT_ROLE.FINANCE, MerchantPermission.DELETE, false],
    ];
    for (const [role, permission, allowed] of cases) {
      const handler = () => undefined;
      Reflect.defineMetadata(MERCHANT_PERMISSION, permission, handler);
      const { pool } = makePool(fixture(role));
      const guard = new MerchantRoleGuard(pool, new Reflector());
      if (allowed) {
        await expect(guard.canActivate(makeContext(handler, auth()))).resolves.toBe(true);
      } else {
        await expect(guard.canActivate(makeContext(handler, auth()))).rejects.toBeInstanceOf(
          ForbiddenException,
        );
      }
    }
  });

  it('ignores a forged client tenant field and uses the session tenant only', async () => {
    const handler = () => undefined;
    Reflect.defineMetadata(MERCHANT_PERMISSION, MerchantPermission.READ, handler);
    const { pool } = makePool(fixture(MERCHANT_ROLE.STAFF));
    const guard = new MerchantRoleGuard(pool, new Reflector());
    await expect(
      guard.canActivate(makeContext(handler, auth(TENANT), { tenantId: OTHER_TENANT })),
    ).resolves.toBe(true);
  });

  it('denies a session whose tenant differs from the live membership', async () => {
    const handler = () => undefined;
    Reflect.defineMetadata(MERCHANT_PERMISSION, MerchantPermission.READ, handler);
    const { pool, audit } = makePool(fixture(MERCHANT_ROLE.OWNER));
    const guard = new MerchantRoleGuard(pool, new Reflector());
    await expect(
      guard.canActivate(makeContext(handler, auth(OTHER_TENANT))),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(audit.some((entry) => entry.result === 'DENIED')).toBe(true);
  });

  it('denies when tenant or session principal is missing', async () => {
    const handler = () => undefined;
    Reflect.defineMetadata(MERCHANT_PERMISSION, MerchantPermission.READ, handler);
    const guard = new MerchantRoleGuard(makePool(null).pool, new Reflector());
    await expect(guard.canActivate(makeContext(handler, undefined))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('denies non-active tenants and unknown roles', async () => {
    const handler = () => undefined;
    Reflect.defineMetadata(MERCHANT_PERMISSION, MerchantPermission.READ, handler);
    const suspended = new MerchantRoleGuard(
      makePool({ ...fixture(MERCHANT_ROLE.OWNER), tenantStatus: 'suspended' }).pool,
      new Reflector(),
    );
    await expect(suspended.canActivate(makeContext(handler, auth()))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    const unknown = new MerchantRoleGuard(
      makePool(fixture('MERCHANT_PLATFORM_ADMIN')).pool,
      new Reflector(),
    );
    await expect(unknown.canActivate(makeContext(handler, auth()))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('denies an unreadable membership and an illegal permission metadata', async () => {
    const handler = () => undefined;
    Reflect.defineMetadata(MERCHANT_PERMISSION, MerchantPermission.READ, handler);
    const broken = new MerchantRoleGuard(
      makePool(fixture(MERCHANT_ROLE.OWNER), true).pool,
      new Reflector(),
    );
    await expect(broken.canActivate(makeContext(handler, auth()))).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    const invalidHandler = () => undefined;
    Reflect.defineMetadata(MERCHANT_PERMISSION, 'platform:merchant:review', invalidHandler);
    const guard = new MerchantRoleGuard(
      makePool(fixture(MERCHANT_ROLE.OWNER)).pool,
      new Reflector(),
    );
    await expect(guard.canActivate(makeContext(invalidHandler, auth()))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('denies finance even with SETTLEMENT_REQUEST when owner-only is required', async () => {
    const handler = () => undefined;
    Reflect.defineMetadata(MERCHANT_PERMISSION, MerchantPermission.SETTLEMENT_REQUEST, handler);
    Reflect.defineMetadata(MERCHANT_OWNER_ONLY, true, handler);
    const guard = new MerchantRoleGuard(
      makePool(fixture(MERCHANT_ROLE.FINANCE)).pool,
      new Reflector(),
    );
    await expect(guard.canActivate(makeContext(handler, auth()))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});

describe('Phase 13 controller capability metadata', () => {
  it('attaches permission and owner-only metadata to the required routes', () => {
    const permission = (target: object, key: string) =>
      Reflect.getMetadata(
        MERCHANT_PERMISSION,
        (target as unknown as Record<string, () => void>)[key],
      );
    const ownerOnly = (target: object, key: string) =>
      Reflect.getMetadata(
        MERCHANT_OWNER_ONLY,
        (target as unknown as Record<string, () => void>)[key],
      ) === true;

    expect(permission(MerchantController.prototype, 'updateProfile')).toBe(
      MerchantPermission.SETTINGS_MANAGE,
    );
    expect(permission(MerchantOperationsController.prototype, 'requestRefund')).toBe(
      MerchantPermission.REFUND,
    );
    expect(ownerOnly(MerchantOperationsController.prototype, 'requestRefund')).toBe(true);
    expect(permission(MerchantOperationsController.prototype, 'refund')).toBe(
      MerchantPermission.READ,
    );
    expect(permission(OrderController.prototype, 'get')).toBe(MerchantPermission.READ);
    expect(permission(ProductController.prototype, 'create')).toBe(MerchantPermission.CREATE);
    expect(permission(ProductController.prototype, 'update')).toBe(MerchantPermission.UPDATE);
    expect(permission(ProductController.prototype, 'changeStatus')).toBe(
      MerchantPermission.PUBLISH,
    );
    expect(permission(ProductController.prototype, 'remove')).toBe(MerchantPermission.DELETE);
    expect(ownerOnly(ProductController.prototype, 'remove')).toBe(true);
    expect(permission(StoreController.prototype, 'update')).toBe(
      MerchantPermission.SETTINGS_MANAGE,
    );
    expect(permission(SettlementCenterController.prototype, 'center')).toBe(
      MerchantPermission.SETTLEMENT_READ,
    );
    expect(permission(SettlementCenterController.prototype, 'createApplication')).toBe(
      MerchantPermission.SETTLEMENT_REQUEST,
    );
    expect(ownerOnly(SettlementCenterController.prototype, 'createApplication')).toBe(true);
  });

  it('decorators write the same metadata keys the guard reads', () => {
    class Example {
      @RequireMerchantPermission(MerchantPermission.SETTLEMENT_READ)
      @MerchantOwnerOnly()
      read() {
        return true;
      }
    }
    expect(Reflect.getMetadata(MERCHANT_PERMISSION, Example.prototype.read)).toBe(
      MerchantPermission.SETTLEMENT_READ,
    );
    expect(Reflect.getMetadata(MERCHANT_OWNER_ONLY, Example.prototype.read)).toBe(true);
  });
});
