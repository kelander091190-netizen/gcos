import { describe, it, expect } from 'vitest';
import { canMerchant, MerchantPermission as MP, MERCHANT_ROLE } from './merchant-permissions';

describe('merchant menu UX visibility (mirror of server matrix)', () => {
  it('owner sees every capability', () => {
    for (const permission of Object.values(MP)) {
      expect(canMerchant(MERCHANT_ROLE.OWNER, permission)).toBe(true);
    }
  });

  it('staff can create/publish/review but cannot refund or touch settlement/members', () => {
    expect(canMerchant(MERCHANT_ROLE.STAFF, MP.CREATE)).toBe(true);
    expect(canMerchant(MERCHANT_ROLE.STAFF, MP.PUBLISH)).toBe(true);
    expect(canMerchant(MERCHANT_ROLE.STAFF, MP.REVIEW)).toBe(true);
    expect(canMerchant(MERCHANT_ROLE.STAFF, MP.REFUND)).toBe(false);
    expect(canMerchant(MERCHANT_ROLE.STAFF, MP.SETTLEMENT_READ)).toBe(false);
    expect(canMerchant(MERCHANT_ROLE.STAFF, MP.MEMBER_MANAGE)).toBe(false);
    expect(canMerchant(MERCHANT_ROLE.STAFF, MP.SETTINGS_MANAGE)).toBe(false);
  });

  it('finance can read settlement but cannot create/refund/manage members', () => {
    expect(canMerchant(MERCHANT_ROLE.FINANCE, MP.SETTLEMENT_READ)).toBe(true);
    expect(canMerchant(MERCHANT_ROLE.FINANCE, MP.SETTLEMENT_REQUEST)).toBe(true);
    expect(canMerchant(MERCHANT_ROLE.FINANCE, MP.CREATE)).toBe(false);
    expect(canMerchant(MERCHANT_ROLE.FINANCE, MP.REFUND)).toBe(false);
    expect(canMerchant(MERCHANT_ROLE.FINANCE, MP.MEMBER_MANAGE)).toBe(false);
  });

  it('unknown role fails closed', () => {
    expect(canMerchant(undefined, MP.READ)).toBe(false);
    expect(canMerchant('HACKER', MP.READ)).toBe(false);
  });
});
