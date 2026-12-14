import { describe, expect, it } from 'vitest';
import {
  mockPaymentAllowed,
  resolveDeploymentEnvironment,
  sessionCookieSecurity,
} from './deployment-environment';

function env(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return { ...overrides };
}

describe('deployment environment security classification', () => {
  it('classifies missing NODE_ENV as unknown and fails closed', () => {
    const input = env();
    expect(resolveDeploymentEnvironment(input)).toBe('unknown');
    expect(mockPaymentAllowed(input)).toBe(false);
    expect(sessionCookieSecurity(input)).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
    });
  });

  it('classifies empty NODE_ENV as unknown and fails closed', () => {
    const input = env({ NODE_ENV: '   ' });
    expect(resolveDeploymentEnvironment(input)).toBe('unknown');
    expect(mockPaymentAllowed(input)).toBe(false);
    expect(sessionCookieSecurity(input).secure).toBe(true);
  });

  it('classifies an unrecognised NODE_ENV as unknown and fails closed', () => {
    const input = env({ NODE_ENV: 'qa', MOCK_PAYMENT_ENABLED: 'true' });
    expect(resolveDeploymentEnvironment(input)).toBe('unknown');
    expect(mockPaymentAllowed(input)).toBe(false);
    expect(sessionCookieSecurity(input).secure).toBe(true);
  });

  it('never allows mock payment in production even when explicitly enabled', () => {
    const input = env({ NODE_ENV: 'production', MOCK_PAYMENT_ENABLED: 'true' });
    expect(resolveDeploymentEnvironment(input)).toBe('production');
    expect(mockPaymentAllowed(input)).toBe(false);
    expect(sessionCookieSecurity(input).secure).toBe(true);
  });

  it('normalises production casing and still denies mock payment', () => {
    const input = env({ NODE_ENV: ' PRODUCTION ', MOCK_PAYMENT_ENABLED: 'true' });
    expect(resolveDeploymentEnvironment(input)).toBe('production');
    expect(mockPaymentAllowed(input)).toBe(false);
  });

  it('treats staging as preproduction: mock denied, cookie Secure', () => {
    const input = env({ NODE_ENV: 'staging', MOCK_PAYMENT_ENABLED: 'true' });
    expect(resolveDeploymentEnvironment(input)).toBe('preproduction');
    expect(mockPaymentAllowed(input)).toBe(false);
    expect(sessionCookieSecurity(input).secure).toBe(true);
  });

  it('treats preproduction as preproduction: mock denied, cookie Secure', () => {
    const input = env({ NODE_ENV: 'pre-production', MOCK_PAYMENT_ENABLED: 'true' });
    expect(resolveDeploymentEnvironment(input)).toBe('preproduction');
    expect(mockPaymentAllowed(input)).toBe(false);
    expect(sessionCookieSecurity(input).secure).toBe(true);
  });

  it('denies mock payment in development when the flag is missing', () => {
    const input = env({ NODE_ENV: 'development' });
    expect(resolveDeploymentEnvironment(input)).toBe('development');
    expect(mockPaymentAllowed(input)).toBe(false);
    expect(sessionCookieSecurity(input).secure).toBe(false);
  });

  it('allows mock payment only on explicit true in development', () => {
    expect(mockPaymentAllowed(env({ NODE_ENV: 'development', MOCK_PAYMENT_ENABLED: 'true' }))).toBe(
      true,
    );
    expect(mockPaymentAllowed(env({ NODE_ENV: 'dev', MOCK_PAYMENT_ENABLED: ' TRUE ' }))).toBe(true);
  });

  it('denies mock payment on explicit false, invalid or empty flag', () => {
    expect(
      mockPaymentAllowed(env({ NODE_ENV: 'development', MOCK_PAYMENT_ENABLED: 'false' })),
    ).toBe(false);
    expect(mockPaymentAllowed(env({ NODE_ENV: 'development', MOCK_PAYMENT_ENABLED: 'yes' }))).toBe(
      false,
    );
    expect(mockPaymentAllowed(env({ NODE_ENV: 'development', MOCK_PAYMENT_ENABLED: '' }))).toBe(
      false,
    );
  });

  it('keeps non-production-like development cookie non-Secure only locally', () => {
    const input = env({ NODE_ENV: 'local' });
    expect(resolveDeploymentEnvironment(input)).toBe('development');
    expect(sessionCookieSecurity(input)).toMatchObject({
      httpOnly: true,
      secure: false,
      sameSite: 'lax',
    });
  });

  it.each(['test', 'testing'])(
    'does not grant %s development-like permissions (IR-009)',
    (nodeEnv) => {
      const input = env({ NODE_ENV: nodeEnv, MOCK_PAYMENT_ENABLED: 'true' });
      expect(resolveDeploymentEnvironment(input)).toBe('unknown');
      expect(mockPaymentAllowed(input)).toBe(false);
      expect(sessionCookieSecurity(input).secure).toBe(true);
    },
  );

  it('does not mutate the injected environment object', () => {
    const input = env({ NODE_ENV: 'development', MOCK_PAYMENT_ENABLED: 'true' });
    const snapshot = { ...input };
    resolveDeploymentEnvironment(input);
    mockPaymentAllowed(input);
    sessionCookieSecurity(input);
    expect(input).toEqual(snapshot);
  });
});
