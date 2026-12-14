import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { Reflector } from '@nestjs/core';
import {
  assertMerchantLifecycleRole,
  AccountLifecycleService,
} from './account-lifecycle';
import { MfaPolicyService } from '../auth/mfa-policy';
import { MerchantAccountLifecycleController } from './account-lifecycle.controller';
import { MERCHANT_OWNER_ONLY } from '../auth/merchant-role.guard';

/**
 * Phase31 WS-B Fix #2 — account closure is OWNER-only and step-up is bound to
 * the owner acting on their own tenant. The old allowlist also admitted the
 * phantom MERCHANT_ADMIN role; STAFF/FINANCE could self-initiate closure.
 */
describe('Phase31 account-closure owner protection', () => {
  it('service rejects STAFF / FINANCE / phantom ADMIN for lifecycle mutation', async () => {
    for (const role of ['MERCHANT_STAFF', 'MERCHANT_FINANCE', 'MERCHANT_ADMIN', 'MERCHANT_VIEWER']) {
      expect(() => assertMerchantLifecycleRole(role, 'r')).toThrow();
    }
    expect(() => assertMerchantLifecycleRole('MERCHANT_OWNER', 'r')).not.toThrow();
  });

  it('in-memory service refuses closure from a non-owner before any MFA check', async () => {
    const stepUp = { assertStepUp: () => Promise.reject(new Error('MFA should not be reached')) };
    const svc = new AccountLifecycleService(stepUp as unknown as MfaPolicyService);
    await expect(
      svc.requestClosure('t1', 'u1', 'MERCHANT_FINANCE', '123456', 'close', 'r1'),
    ).rejects.toThrow();
  });

  it('every closure write handler declares OWNER-only metadata', () => {
    const reflector = new Reflector();
    for (const handler of ['requestClosure', 'verify', 'grace', 'close']) {
      const fn = (MerchantAccountLifecycleController.prototype as unknown as Record<string, unknown>)[
        handler
      ];
      expect(reflector.get(MERCHANT_OWNER_ONLY, fn as never)).toBe(true);
    }
  });
});
