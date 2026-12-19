/**
 * Pure helpers for the merchant profile editor (MVP-04.2A-B4).
 * No data access, no tenant decisions — form validation mirrors the API DTO
 * (displayName 1-120 non-blank; contactEmail valid email / <=254 / nullable).
 */

export const DISPLAY_NAME_MAX = 120;
export const CONTACT_EMAIL_MAX = 254;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ProfileFormErrors {
  displayName?: string;
  contactEmail?: string;
}

/** Validate the editable fields. Mirrors UpdateProfileDto constraints. */
export function validateProfileForm(input: {
  displayName: string;
  contactEmail: string;
}): ProfileFormErrors {
  const errors: ProfileFormErrors = {};
  const name = input.displayName.trim();
  if (name.length === 0) {
    errors.displayName = '请输入商户展示名称';
  } else if (name.length > DISPLAY_NAME_MAX) {
    errors.displayName = `商户展示名称不能超过 ${DISPLAY_NAME_MAX} 个字符`;
  }
  const email = input.contactEmail.trim();
  // Empty contact email is allowed (clears the business contact email).
  if (email.length > 0) {
    if (email.length > CONTACT_EMAIL_MAX) {
      errors.contactEmail = `业务联系邮箱不能超过 ${CONTACT_EMAIL_MAX} 个字符`;
    } else if (!EMAIL_RE.test(email)) {
      errors.contactEmail = '请输入有效的业务联系邮箱';
    }
  }
  return errors;
}

export function hasErrors(errors: ProfileFormErrors): boolean {
  return Boolean(errors.displayName || errors.contactEmail);
}

/** Map an API failure envelope to a user-facing Chinese message. */
export function profileErrorMessage(
  error: { code?: string; message?: string } | undefined,
): string {
  switch (error?.code) {
    case 'VALIDATION_ERROR':
      return error?.message || '提交内容未通过校验，请检查后重试';
    case 'TENANT_ACCESS_DENIED':
      return '无权访问该商户资料';
    case 'AUTH_UNAUTHENTICATED':
    case 'AUTH_SESSION_EXPIRED':
      return '登录状态已失效，请重新登录';
    case 'INTERNAL_ERROR':
      return '服务暂时不可用，请稍后再试';
    // OPEN-3 (founder-approved): uniform anti-enumeration response. Do not
    // reveal whether a resource exists; never echo SQLSTATE or internal ids.
    case 'NOT_FOUND':
      return '请求的内容不存在或暂不可用';
    case 'QUOTE_IDEMPOTENCY_CONFLICT':
      return '请求冲突，请重新发起操作';
    // S1-B D3 (founder-approved 2026-11-25): order principal differs from the
    // Quote product principal; distinct from the 409 conflict. Safe copy only.
    case 'QUOTE_AMOUNT_MISMATCH':
      return '订单金额与报价不一致，请重新获取报价后再试';
    default:
      return error?.message || '保存失败，请稍后再试';
  }
}
