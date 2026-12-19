import { describe, expect, it } from 'vitest';
import { hasPlatformPermission, type PlatformIdentity } from './platform-api';

const identity = (permissions: string[]): PlatformIdentity => ({
  user_id: '01J0000000000000000000000',
  role: 'PLATFORM_ADMIN',
  email: 'ops@example.com',
  display_name: 'Ops',
  permissions,
});

describe('Commercial V1 platform UI permissions', () => {
  it('prefers 0026 dedicated bits when the session carries them', () => {
    const admin = identity([
      'platform:order:read',
      'platform:audit:read',
      'platform:refund:read',
      'platform:refund:decide',
      'platform:refund:submit',
      'platform:refund:resolve',
      'platform:ledger:read',
      'platform:risk:read',
    ]);
    expect(hasPlatformPermission(admin, 'platform:refund:decide')).toBe(true);
    expect(hasPlatformPermission(admin, 'platform:ledger:read')).toBe(true);
    expect(hasPlatformPermission(admin, 'platform:refund:resolve')).toBe(true);
  });

  it('falls back to legacy aliases only for pre-0026 sessions', () => {
    const legacyAdmin = identity(['platform:order:read', 'platform:audit:read']);
    const legacyViewer = identity(['platform:order:read']);
    expect(hasPlatformPermission(legacyAdmin, 'platform:refund:decide')).toBe(true);
    expect(hasPlatformPermission(legacyAdmin, 'platform:ledger:read')).toBe(true);
    expect(hasPlatformPermission(legacyViewer, 'platform:refund:decide')).toBe(false);
    expect(hasPlatformPermission(legacyViewer, 'platform:refund:read')).toBe(true);
  });

  it('never falls back for refund:resolve because D-2 FINAL has no alias', () => {
    const legacyAdmin = identity(['platform:order:read', 'platform:audit:read']);
    const dedicatedSupport = identity([
      'platform:refund:read',
      'platform:refund:decide',
      'platform:refund:submit',
    ]);
    expect(hasPlatformPermission(legacyAdmin, 'platform:refund:resolve')).toBe(false);
    expect(hasPlatformPermission(dedicatedSupport, 'platform:refund:resolve')).toBe(false);
  });
});
