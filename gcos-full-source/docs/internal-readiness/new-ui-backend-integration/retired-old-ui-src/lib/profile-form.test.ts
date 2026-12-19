import { describe, it, expect } from 'vitest';
import {
  validateProfileForm,
  hasErrors,
  profileErrorMessage,
  DISPLAY_NAME_MAX,
  CONTACT_EMAIL_MAX,
} from './profile-form';

describe('validateProfileForm (MVP-04.2A-B4)', () => {
  it('accepts a valid display name with an empty contact email (clear)', () => {
    const errors = validateProfileForm({ displayName: '新商户名', contactEmail: '' });
    expect(hasErrors(errors)).toBe(false);
  });

  it('accepts a valid business contact email distinct from login email', () => {
    const errors = validateProfileForm({ displayName: '商户', contactEmail: 'ops@merchant.com' });
    expect(hasErrors(errors)).toBe(false);
  });

  it('rejects blank display name', () => {
    const errors = validateProfileForm({ displayName: '   ', contactEmail: '' });
    expect(errors.displayName).toBeTruthy();
    expect(hasErrors(errors)).toBe(true);
  });

  it('rejects over-long display name', () => {
    const errors = validateProfileForm({
      displayName: 'a'.repeat(DISPLAY_NAME_MAX + 1),
      contactEmail: '',
    });
    expect(errors.displayName).toContain(`${DISPLAY_NAME_MAX}`);
  });

  it('rejects invalid and over-long contact email', () => {
    expect(
      validateProfileForm({ displayName: 'x', contactEmail: 'bad@@mail' }).contactEmail,
    ).toBeTruthy();
    expect(
      validateProfileForm({
        displayName: 'x',
        contactEmail: `${'a'.repeat(CONTACT_EMAIL_MAX)}@x.com`,
      }).contactEmail,
    ).toBeTruthy();
  });
});

describe('profileErrorMessage', () => {
  it('maps known codes to Chinese messages', () => {
    expect(profileErrorMessage({ code: 'TENANT_ACCESS_DENIED' })).toContain('无权');
    expect(profileErrorMessage({ code: 'AUTH_SESSION_EXPIRED' })).toContain('重新登录');
    expect(profileErrorMessage({ code: 'VALIDATION_ERROR', message: '字段过长' })).toContain(
      '字段过长',
    );
  });

  it('falls back to server message or generic text', () => {
    expect(profileErrorMessage({ message: '自定义错误' })).toBe('自定义错误');
    expect(profileErrorMessage(undefined)).toContain('保存失败');
  });

  it('maps OPEN-3 codes to safe messages without leaking internals', () => {
    const notFound = profileErrorMessage({
      code: 'NOT_FOUND',
      message: 'P0002: row 42 in public.quote',
    });
    const conflict = profileErrorMessage({
      code: 'QUOTE_IDEMPOTENCY_CONFLICT',
      message: '22023: sqlstate detail',
    });
    // NOT_FOUND uses uniform anti-enumeration text; no resource existence leak.
    expect(notFound).toContain('不存在');
    expect(notFound).not.toMatch(/P0002|public\.|row\s*\d|42|sqlstate/i);
    // Conflict prompts a fresh operation; no SQLSTATE / internal identifiers.
    expect(conflict).toContain('重新发起');
    expect(conflict).not.toMatch(/22023|sqlstate|public\.|quote/i);
  });
});
