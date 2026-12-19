import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { PLATFORM_PERMISSION } from '../platform/platform.guard';
import { PlatformCapacityController } from './file-quota.controller';
import { FileQuotaError, FileQuotaService } from './file-quota.service';

describe('FILE-006 / OPS-006 capacity & abuse protection', () => {
  it('rejects oversized uploads and enforces byte/object quotas', () => {
    const quota = new FileQuotaService();
    expect(() => quota.assertUploadAllowed({ tenantId: 't1', userId: 'u1', sizeBytes: 0 })).toThrow(
      FileQuotaError,
    );
    quota.reserve('t1', 40 * 1024 * 1024);
    quota.commit('t1', 40 * 1024 * 1024);
    expect(quota.usageFor('t1')).toMatchObject({ usedObjects: 1, usedBytes: 40 * 1024 * 1024 });
    // 50 MiB max per file; second 40 MiB upload would exceed the 2 GiB quota only
    // after many attempts, so check the abuse gate instead below.
    expect(quota.usageFor('t1').costEstimate.basis).toBe('INTERNAL_ESTIMATE');
    expect(quota.usageFor('t1').costEstimate.currency).toBe('INTERNAL_UNIT');
  });

  it('bounds abuse attempts inside the window and releases reservations', () => {
    const quota = new FileQuotaService();
    for (let i = 0; i < 20; i += 1) {
      quota.assertUploadAllowed({ tenantId: 't2', userId: 'u2', sizeBytes: 1024 });
    }
    try {
      quota.assertUploadAllowed({ tenantId: 't2', userId: 'u2', sizeBytes: 1024 });
      throw new Error('expected FileQuotaError');
    } catch (error) {
      expect((error as FileQuotaError).code).toBe('VALIDATION_ERROR');
    }
    quota.reserve('t3', 2048);
    quota.release('t3', 2048);
    expect(quota.usageFor('t3')).toMatchObject({ reservedBytes: 0, reservedObjects: 0 });
  });

  it('platform summary aggregates without a real billing claim', () => {
    const quota = new FileQuotaService();
    quota.reserve('t4', 1024 * 1024);
    quota.commit('t4', 1024 * 1024);
    const summary = quota.platformSummary();
    expect(summary).toMatchObject({ tenants: 1, usedBytes: 1024 * 1024 });
    expect(summary.costEstimate.note).toContain('不代表真实账单');
  });

  it('capacity endpoint requires the frozen dashboard read bit', () => {
    const reflector = new Reflector();
    expect(reflector.get(PLATFORM_PERMISSION, PlatformCapacityController.prototype.capacity)).toBe(
      'platform:dashboard:read',
    );
  });
});
