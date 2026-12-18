import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { Reflector } from '@nestjs/core';
import { IncidentController } from './incident.controller';
import { HIGH_RISK_STEP_UP } from '../auth/mfa-enforcement.interceptor';
import { PLATFORM_PERMISSION } from '../platform/platform.guard';
import {
  HIGH_RISK_OPERATION_POLICIES,
  highRiskPolicyFor,
} from '../auth/high-risk-operation.registry';

/**
 * Phase31 WS-B Fix #7 — incident write endpoints carry a platform permission
 * bit and a MFA step-up ticket, with an explicit registry binding.
 */
describe('Phase31 incident write gate', () => {
  const reflector = new Reflector();

  it('create and transition declare write permission + high-risk step-up metadata', () => {
    for (const handler of ['create', 'transition']) {
      const fn = (IncidentController.prototype as unknown as Record<string, unknown>)[handler];
      expect(reflector.get(PLATFORM_PERMISSION, fn as never)).toBe('platform:refund:resolve');
      expect(reflector.get(HIGH_RISK_STEP_UP, fn as never)).toBe('incident_mutation');
    }
  });

  it('read handlers do NOT carry the write gate', () => {
    for (const handler of ['list', 'get']) {
      const fn = (IncidentController.prototype as unknown as Record<string, unknown>)[handler];
      expect(reflector.get(HIGH_RISK_STEP_UP, fn as never)).toBeUndefined();
    }
  });

  it('registry binds incident_mutation to ENFORCED real handlers', () => {
    const policy = highRiskPolicyFor('incident_mutation');
    expect(policy.scope).toBe('PLATFORM');
    expect(policy.bindings).toHaveLength(2);
    for (const binding of policy.bindings) {
      expect(binding.status).toBe('ENFORCED');
      const source = readFileSync(
        path.resolve(process.cwd(), '../..', 'apps/api/src', binding.file),
        'utf8',
      );
      expect(source).toContain(`@RequireHighRiskStepUp('incident_mutation')`);
      expect(source).toContain(`@RequirePlatform('platform:refund:resolve')`);
    }
  });

  it('all 16 operations remain bound (13 baseline + 2 commercial + 1 KYB decision)', () => {
    expect(HIGH_RISK_OPERATION_POLICIES).toHaveLength(16);
  });
});
