import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { PLATFORM_PERMISSION } from '../platform/platform.guard';
import { OPS_PERMISSIONS } from './ops.constants';
import { OpsInternalController } from './ops-internal.controller';

describe('OPS-001/004/ADM-003/005 endpoint permissions', () => {
  const reflector = new Reflector();
  const cases: Array<[keyof OpsInternalController, string]> = [
    ['dependenciesCheck', OPS_PERMISSIONS.NOTIFICATION_READ],
    ['drillEvidence', OPS_PERMISSIONS.ADMIN_READ],
    ['runDrill', OPS_PERMISSIONS.ADMIN_MUTATE],
    ['listCapabilities', OPS_PERMISSIONS.SETTINGS_READ],
    ['capabilityDecision', OPS_PERMISSIONS.ADMIN_MUTATE],
    ['riskScore', OPS_PERMISSIONS.RISK_READ],
    ['listRiskQueue', OPS_PERMISSIONS.RISK_READ],
    ['enqueueRisk', OPS_PERMISSIONS.ADMIN_MUTATE],
  ];
  for (const [method, permission] of cases) {
    it(`${String(method)} requires ${permission}`, () => {
      const handler = OpsInternalController.prototype[method] as () => unknown;
      expect(reflector.get(PLATFORM_PERMISSION, handler)).toBe(permission);
    });
  }
});
