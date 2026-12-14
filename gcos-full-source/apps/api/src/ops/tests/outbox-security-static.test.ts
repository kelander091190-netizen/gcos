import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (relative: string): string => readFileSync(join(__dirname, '..', relative), 'utf8');

const SOURCES = [
  'ops.notification.ts',
  'platform-ops.controller.ts',
  'ops.constants.ts',
  'dto/ops.dto.ts',
  'adapters/noop-notification.sink.ts',
  'adapters/in-memory-ops.repository.ts',
];

describe('F-domain API static security assertions', () => {
  it('introduces no eval, dynamic Function or raw SQL interpolation in the touched ops files', () => {
    for (const file of SOURCES) {
      const source = read(file);
      expect(source, `${file} must not use eval`).not.toMatch(/\beval\s*\(/);
      expect(source, `${file} must not use dynamic Function`).not.toMatch(/new\s+Function\s*\(/);
      expect(source, `${file} must not build SQL strings`).not.toMatch(
        /(SELECT|INSERT|UPDATE|DELETE)\s+[^;]*\$\{/i,
      );
    }
  });

  it('keeps the outbox sink NOOP and never imports a real notification transport', () => {
    const sinks = ['ops.notification.ts', 'adapters/noop-notification.sink.ts', 'ops.module.ts'];
    for (const file of sinks) {
      const source = read(file);
      for (const forbidden of ['nodemailer', 'sendgrid', 'twilio', 'resend', 'axios', 'fetch(']) {
        expect(source.toLowerCase(), `${file} must not reference ${forbidden}`).not.toContain(
          forbidden.toLowerCase(),
        );
      }
    }
    expect(read('adapters/noop-notification.sink.ts')).toContain("sink: 'NOOP'");
    expect(read('ops.module.ts')).toContain('useClass: NoopNotificationSink');
  });

  it('enforces server-side permission bits and audit on every outbox write', () => {
    const controller = read('platform-ops.controller.ts');
    expect(controller).toContain('@RequirePlatform(OPS_PERMISSIONS.OUTBOX_READ)');
    expect(controller.match(/@RequirePlatform\(OPS_PERMISSIONS\.OUTBOX_MUTATE\)/g)).toHaveLength(2);
    const service = read('ops.notification.ts');
    expect(service).toContain("action: 'NOTIFICATION_OUTBOX_RETRY'");
    expect(service).toContain("action: 'NOTIFICATION_OUTBOX_RELAY'");
    expect(service).toContain("found.status === 'SENT'");
    expect(service).toContain('OUTBOX_RELAY_MAX_BATCH');
  });

  it('does not accept client-supplied actor, role or tenant identity in outbox DTOs', () => {
    const dto = read('dto/ops.dto.ts');
    const outboxDto = dto.slice(dto.indexOf('export class OutboxListQueryDto'));
    for (const field of ['principalId', 'actor', 'role', 'tenantId', 'scope']) {
      expect(outboxDto, `outbox DTO must not expose ${field}`).not.toContain(`${field}!`);
    }
    expect(outboxDto).toContain('@Max(OUTBOX_RELAY_MAX_BATCH)');
  });
});
