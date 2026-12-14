import { describe, expect, it } from 'vitest';
import {
  readWebhookAuditPersistenceMode,
  WEBHOOK_AUDIT_PERSISTENCE_MODE_ENV,
} from './webhook-audit-persistence-mode';

describe('Phase36 webhook audit persistence mode', () => {
  it('defaults to memory (no cutover by default)', () => {
    expect(readWebhookAuditPersistenceMode({})).toBe('memory');
  });

  it('accepts explicit memory / postgres, case-insensitive with trim', () => {
    expect(readWebhookAuditPersistenceMode({ [WEBHOOK_AUDIT_PERSISTENCE_MODE_ENV]: 'memory' })).toBe(
      'memory',
    );
    expect(
      readWebhookAuditPersistenceMode({ [WEBHOOK_AUDIT_PERSISTENCE_MODE_ENV]: ' POSTGRES ' }),
    ).toBe('postgres');
  });

  it('fails closed on any unknown value', () => {
    expect(() =>
      readWebhookAuditPersistenceMode({ [WEBHOOK_AUDIT_PERSISTENCE_MODE_ENV]: 'shadow' }),
    ).toThrow('WEBHOOK_AUDIT_PERSISTENCE_MODE_INVALID');
    expect(() =>
      readWebhookAuditPersistenceMode({ [WEBHOOK_AUDIT_PERSISTENCE_MODE_ENV]: '' }),
    ).toThrow('WEBHOOK_AUDIT_PERSISTENCE_MODE_INVALID');
  });
});
