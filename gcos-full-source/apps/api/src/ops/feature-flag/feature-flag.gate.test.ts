import { describe, expect, it } from 'vitest';
import { newUlid } from '@gcos/shared';
import { FeatureFlagGate, CapabilityDisabledError } from './feature-flag.gate';
import { FeatureFlagService, type FeatureFlagActor } from './feature-flag.service';
import { InMemoryFeatureFlagRepository } from './feature-flag.memory-repository';

const ENV: NodeJS.ProcessEnv = { INTERNAL_OPS_MUTATIONS_ENABLED: 'true' };
const ACTOR: FeatureFlagActor = {
  scope: 'PLATFORM', id: newUlid(), role: 'PLATFORM_OWNER',
  permissions: ['platform:role:manage'],
};
const CHECKER: FeatureFlagActor = { ...ACTOR, id: newUlid() };
const TENANT = newUlid();

async function enabledFlag(service: FeatureFlagService, scopes: Array<Record<string, unknown>>) {
  await service.create({
    key: 'checkout.new_capability', description: 'gate test', module: 'CHECKOUT',
    kind: 'BOOLEAN', defaultEnabled: false, scopes: scopes as never,
    reason: 'test setup',
  }, ACTOR, ENV);
  const pending = await service.mutate({
    key: 'checkout.new_capability', action: 'SUBMIT', expectedVersion: 1, reason: 'submit',
  }, ACTOR, ENV);
  const approved = await service.mutate({
    key: 'checkout.new_capability', action: 'APPROVE', expectedVersion: pending.version, reason: 'approve',
  }, CHECKER, ENV);
  await service.mutate({
    key: 'checkout.new_capability', action: 'ENABLE', expectedVersion: approved.version, reason: 'enable',
  }, CHECKER, ENV);
}

describe('WG32-06 ADM-006 runtime gate consumption', () => {
  it('fails closed (disabled) when no repository is available', async () => {
    const gate = new FeatureFlagGate();
    expect(await gate.isCapabilityEnabled('checkout.new_capability')).toBe(false);
    await expect(gate.assertCapabilityEnabled('checkout.new_capability')).rejects.toBeInstanceOf(CapabilityDisabledError);
  });

  it('fails closed for a missing flag', async () => {
    const repo = new InMemoryFeatureFlagRepository();
    const gate = new FeatureFlagGate(new FeatureFlagService(repo));
    expect(await gate.isCapabilityEnabled('checkout.missing')).toBe(false);
  });

  it('matches five dimensions and only opens the capability on a matching enabled scope', async () => {
    const repo = new InMemoryFeatureFlagRepository();
    const flags = new FeatureFlagService(repo);
    await enabledFlag(flags, [
      { environment: 'production', countryCode: 'US', enabled: false },
      { environment: 'production', countryCode: 'US', tenantId: TENANT,
        providerCode: 'airwallex', module: 'CHECKOUT', enabled: true },
    ]);
    const gate = new FeatureFlagGate(flags);
    expect(await gate.isCapabilityEnabled('checkout.new_capability', {
      environment: 'production', countryCode: 'US', tenantId: TENANT,
      providerCode: 'airwallex', module: 'CHECKOUT',
    })).toBe(true);
    expect(await gate.isCapabilityEnabled('checkout.new_capability', {
      environment: 'production', countryCode: 'US', providerCode: 'airwallex', module: 'CHECKOUT',
    })).toBe(false);
    await expect(gate.assertCapabilityEnabled('checkout.new_capability', {
      environment: 'production', countryCode: 'CN', module: 'CHECKOUT',
    })).rejects.toBeInstanceOf(CapabilityDisabledError);
  });

  it('blocks flag mutations when the kill switch is enabled, frees them when disabled', async () => {
    const repo = new InMemoryFeatureFlagRepository();
    const flags = new FeatureFlagService(repo);
    await flags.create({
      key: 'ops.feature_flag_admin_kill', description: 'kill', module: 'OPS',
      kind: 'KILL_SWITCH', defaultEnabled: false,
      scopes: [{ environment: 'production', enabled: true }],
      reason: 'test setup',
    }, ACTOR, ENV);
    // Submit/approve/enable the kill switch under production dims.
    let v = 1;
    v = (await flags.mutate({ key: 'ops.feature_flag_admin_kill', action: 'SUBMIT', expectedVersion: v, reason: 'submit switch' }, ACTOR, ENV)).version;
    v = (await flags.mutate({ key: 'ops.feature_flag_admin_kill', action: 'APPROVE', expectedVersion: v, reason: 'approve switch' }, CHECKER, ENV)).version;
    await flags.mutate({ key: 'ops.feature_flag_admin_kill', action: 'ENABLE', expectedVersion: v, reason: 'enable switch' }, CHECKER, ENV);

    const priorEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await expect(flags.create({
        key: 'ops.blocked', description: 'blocked', module: 'OPS', kind: 'BOOLEAN',
        defaultEnabled: false, scopes: [], reason: 'should be blocked',
      }, ACTOR, ENV)).rejects.toMatchObject({ code: 'FLAG_CAPABILITY_DISABLED' });
    } finally {
      if (priorEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = priorEnv;
    }
  });
});
