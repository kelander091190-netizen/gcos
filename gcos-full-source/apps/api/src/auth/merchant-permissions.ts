/**
 * Phase 13 P0-A: merchant-local capability vocabulary.
 *
 * These capabilities are strictly merchant-scoped. They are NOT platform
 * permissions and must never be mapped to the platform role vocabulary.
 * The authoritative role still comes from `membership.role` (DB enum:
 * MERCHANT_OWNER / MERCHANT_STAFF / MERCHANT_FINANCE); this matrix only
 * describes what each already-authenticated merchant role may do.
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

export type MerchantRoleValue = (typeof MERCHANT_ROLE)[keyof typeof MERCHANT_ROLE];

const ALL_MERCHANT_PERMISSIONS: readonly MerchantPermissionValue[] =
  Object.values(MerchantPermission);

const STAFF_PERMISSIONS: readonly MerchantPermissionValue[] = [
  MerchantPermission.READ,
  MerchantPermission.CREATE,
  MerchantPermission.UPDATE,
  MerchantPermission.PUBLISH,
  MerchantPermission.REVIEW,
];

const FINANCE_PERMISSIONS: readonly MerchantPermissionValue[] = [
  MerchantPermission.READ,
  MerchantPermission.SETTLEMENT_READ,
  MerchantPermission.SETTLEMENT_REQUEST,
];

/**
 * Least-privilege merchant matrix. Owner is the only role allowed to delete,
 * refund, manage members, or change merchant settings. Finance can read and
 * request settlement but cannot execute any money movement.
 */
export const MERCHANT_ROLE_PERMISSIONS: Readonly<
  Record<MerchantRoleValue, readonly MerchantPermissionValue[]>
> = {
  [MERCHANT_ROLE.OWNER]: ALL_MERCHANT_PERMISSIONS,
  [MERCHANT_ROLE.STAFF]: STAFF_PERMISSIONS,
  [MERCHANT_ROLE.FINANCE]: FINANCE_PERMISSIONS,
};

export function isMerchantRole(value: unknown): value is MerchantRoleValue {
  return (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(MERCHANT_ROLE_PERMISSIONS, value)
  );
}

export function isMerchantPermission(value: unknown): value is MerchantPermissionValue {
  return (
    typeof value === 'string' && ALL_MERCHANT_PERMISSIONS.includes(value as MerchantPermissionValue)
  );
}

export function hasMerchantPermission(role: unknown, permission: unknown): boolean {
  if (!isMerchantRole(role) || !isMerchantPermission(permission)) return false;
  return MERCHANT_ROLE_PERMISSIONS[role].includes(permission);
}

export function isMerchantOwnerRole(role: unknown): boolean {
  return role === MERCHANT_ROLE.OWNER;
}
