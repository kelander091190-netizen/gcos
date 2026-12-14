import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migration = readFileSync(
  resolve(__dirname, '../../../../infrastructure/db/0030_auth_onboarding_security.sql'),
  'utf8',
);

describe('Phase-1 SEC-005 audit field integrity (static)', () => {
  it('auth_security_event captures actor/action/result/reason/request-id', () => {
    const table = migration.slice(
      migration.indexOf('CREATE TABLE IF NOT EXISTS public.auth_security_event'),
      migration.indexOf('CREATE INDEX IF NOT EXISTS auth_security_event_user_idx'),
    );
    for (const field of [
      'event_type',
      'actor_id',
      'result',
      'reason',
      'request_id',
      'created_at',
    ]) {
      expect(table).toContain(field);
    }
  });

  it('audit table has NO password/token/signed-URL/PAN columns', () => {
    const start = migration.indexOf('CREATE TABLE IF NOT EXISTS public.auth_security_event');
    const end = migration.indexOf(');', start) + 2; // table definition only, not comments
    const table = migration.slice(start, end);
    const lower = table.toLowerCase();
    for (const forbidden of ['password', 'token_hash', 'secret', 'signed_url', 'pan', 'cvv']) {
      expect(lower).not.toContain(forbidden);
    }
    expect(table).toContain('ip_hash'); // raw IP is never stored
  });

  it('security event table is append-only (no UPDATE/DELETE grant, guard trigger)', () => {
    expect(migration).toContain('BEFORE UPDATE OR DELETE ON public.auth_security_event');
    expect(migration).toMatch(/GRANT SELECT, INSERT ON public\.auth_security_event TO gcos_app/);
    expect(migration).not.toMatch(/GRANT[^\n]*UPDATE[^\n]*ON public\.auth_security_event/);
  });

  it('onboarding events are append-only with actor/reason/evidence/version', () => {
    const table = migration.slice(
      migration.indexOf('CREATE TABLE IF NOT EXISTS public.merchant_onboarding_event'),
    );
    for (const field of [
      'from_status',
      'to_status',
      'actor_id',
      'reason',
      'evidence_ref',
      'version',
    ]) {
      expect(table).toContain(field);
    }
    expect(migration).toContain('BEFORE UPDATE OR DELETE ON public.merchant_onboarding_event');
  });

  it('provider onboarding status is explicitly display-only (no capability grant)', () => {
    expect(migration).toContain('Never grants payment/settlement/payout capability');
  });

  it('0030 is FILE CREATION ONLY and does not touch frozen control SQL', () => {
    expect(migration).toContain('FILE CREATION ONLY');
    expect(migration).toContain('NOT registered in any migration ledger');
  });
});
