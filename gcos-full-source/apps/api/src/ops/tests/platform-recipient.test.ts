import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLATFORM_SUPPORT_PRINCIPAL,
  PLATFORM_RECIPIENT_ENV,
  platformInboxPrincipal,
  readPlatformSupportPrincipal,
  resolvePlatformRecipient,
} from '../ops.platform-recipient';
import { platformActor, buyerActor } from '../ops.types';

/**
 * Phase31 WS-B Fix #6 — platform notification recipients are resolved on the
 * server: per-user for PLATFORM actors, configurable support queue otherwise.
 */
describe('Phase31 platform notification recipient resolution', () => {
  it('defaults to the documented shared support queue', () => {
    expect(readPlatformSupportPrincipal({})).toBe(DEFAULT_PLATFORM_SUPPORT_PRINCIPAL);
  });

  it('resolves a configured real support queue principal', () => {
    expect(readPlatformSupportPrincipal({ [PLATFORM_RECIPIENT_ENV]: 'opsusr_support_1' })).toBe(
      'opsusr_support_1',
    );
  });

  it('fails closed on malformed configuration', () => {
    expect(() => readPlatformSupportPrincipal({ [PLATFORM_RECIPIENT_ENV]: 'bad principal!' })).toThrow(
      'OPS_PLATFORM_NOTIFICATION_PRINCIPAL_INVALID',
    );
  });

  it('routes PLATFORM-actor notifications to the real actor id (per-user inbox)', () => {
    const actor = platformActor('01J00000000000000000000001', 'PLATFORM_ADMIN');
    expect(resolvePlatformRecipient(actor)).toBe('01J00000000000000000000001');
  });

  it('routes buyer-triggered notifications to the configurable support queue', () => {
    const actor = buyerActor('buyer_ref_1');
    expect(resolvePlatformRecipient(actor, {})).toBe(DEFAULT_PLATFORM_SUPPORT_PRINCIPAL);
    expect(
      resolvePlatformRecipient(actor, { [PLATFORM_RECIPIENT_ENV]: 'support-queue-2' }),
    ).toBe('support-queue-2');
  });

  it('platform inbox principal fails closed without a server-resolved user', () => {
    expect(() => platformInboxPrincipal(undefined)).toThrow();
    expect(platformInboxPrincipal('01J00000000000000000000009')).toBe(
      '01J00000000000000000000009',
    );
  });
});
