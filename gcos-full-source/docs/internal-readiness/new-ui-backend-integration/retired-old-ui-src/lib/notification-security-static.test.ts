import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (relative: string): string =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('F-domain web static security assertions', () => {
  const page = read('../app/platform/notifications/page.tsx');
  const client = read('./notification-api.ts');

  it('renders notification/outbox data without raw HTML injection', () => {
    for (const [name, source] of [
      ['page', page],
      ['client', client],
    ] as const) {
      for (const pattern of [
        'dangerouslySetInnerHTML',
        'innerHTML',
        'document.write',
        'eval(',
        'new Function(',
      ]) {
        expect(source, `${name} must not use ${pattern}`).not.toContain(pattern);
      }
    }
  });

  it('uses only same-origin API paths and no real notification transport', () => {
    expect(client).not.toMatch(/https?:\/\//);
    for (const forbidden of ['nodemailer', 'sendgrid', 'twilio', 'resend', 'axios']) {
      expect(client.toLowerCase(), `client must not reference ${forbidden}`).not.toContain(
        forbidden,
      );
    }
  });

  it('wires every platform outbox control to a real client call', () => {
    for (const call of [
      'notificationApi.platform.outbox(',
      'notificationApi.platform.retryOutbox(',
      'notificationApi.platform.relayOutbox(',
      'notificationApi.platform.markRead(',
    ]) {
      expect(page, `page must call ${call}`).toContain(call);
    }
    expect(page).toContain('STATUS_LABEL[entry.status]');
    expect(page).toContain('entry.lastError');
  });
});
