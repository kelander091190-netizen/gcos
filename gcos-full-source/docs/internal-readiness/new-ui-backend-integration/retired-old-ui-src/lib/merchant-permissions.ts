/**
 * Frontend UX-only mirror of the authoritative merchant permission matrix in
 * apps/api/src/auth/merchant-permissions.ts.
 *
 * IMPORTANT: this module NEVER authorizes anything. It only hides menu entries
 * the current role cannot act on. The server-side MerchantRoleGuard re-reads
 * membership.role from the DB on every request and fails closed — that is the
 * real security boundary. Keeping this in sync avoids showing dead menu items.
 */

export const MerchantPermission = {
  READ: 'READ',
  CREATE: 'CREATE',
  UPDATE: 'UPDATE',
  DELETE: 'DELETE',
  PUBLISH: 'PUBLISH',
  REVIEW: 'REVIEW',
  REFUND: 'REFUND',
  SETTLEMENT_READ: 'SETTLEMENT_READ',
  SETTLEMENT_REQUEST: 'SETTLEMENT_REQUEST',
  MEMBER_MANAGE: 'MEMBER_MANAGE',
  SETTINGS_MANAGE: 'SETTINGS_MANAGE',
} as const;

export type MerchantPermissionValue = (typeof MerchantPermission)[keyof typeof MerchantPermission];

export const MERCHANT_ROLE = {
  OWNER: 'MERCHANT_OWNER',
  STAFF: 'MERCHANT_STAFF',
  FINANCE: 'MERCHANT_FINANCE',
} as const;

const STAFF: readonly MerchantPermissionValue[] = [
  MerchantPermission.READ,
  MerchantPermission.CREATE,
  MerchantPermission.UPDATE,
  MerchantPermission.PUBLISH,
  MerchantPermission.REVIEW,
];
const FINANCE: readonly MerchantPermissionValue[] = [
  MerchantPermission.READ,
  MerchantPermission.SETTLEMENT_READ,
  MerchantPermission.SETTLEMENT_REQUEST,
];
const OWNER: readonly MerchantPermissionValue[] = Object.values(MerchantPermission);

const MATRIX: Readonly<Record<string, readonly MerchantPermissionValue[]>> = {
  [MERCHANT_ROLE.OWNER]: OWNER,
  [MERCHANT_ROLE.STAFF]: STAFF,
  [MERCHANT_ROLE.FINANCE]: FINANCE,
};

/** UX-only capability check. Server guard remains the authoritative authority. */
export function canMerchant(
  role: string | undefined,
  permission: MerchantPermissionValue,
): boolean {
  if (!role) return false;
  return (MATRIX[role] ?? []).includes(permission);
}
