import { describe, expect, it } from 'vitest';
import {
  markLeadsConvertedForOrder,
  maskEmail,
  maskPhone,
  normalizeLeadContact,
  projectLeadContact,
  resolveRetentionUntil,
} from './media-leads.logic';
import { MediaDomainError } from './media.errors';
import type { PoolClient } from 'pg';

const NOW = new Date('2026-12-16T10:00:00.000Z');

const leadRow = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: '01J0000000000000000000L01',
  tenant_id: '01J0000000000000000000000A',
  display_name: 'Alice',
  contact_email: 'alice@example.com',
  contact_phone: '+86 138-0013-8000',
  consent_status: 'CONSENTED',
  ...over,
});

describe('maskEmail()', () => {
  it('keeps the first local character and the domain', () => {
    expect(maskEmail('alice@example.com')).toBe('a***@example.com');
    expect(maskEmail('  bob.smith@corp.example.cn ')).toBe('b***@corp.example.cn');
  });

  it('keeps only the domain for one-character local parts', () => {
    expect(maskEmail('a@b.com')).toBe('*@b.com');
  });

  it('returns null for empty / null / undefined input and "***" for malformed addresses', () => {
    expect(maskEmail(null)).toBeNull();
    expect(maskEmail(undefined)).toBeNull();
    expect(maskEmail('   ')).toBeNull();
    expect(maskEmail('not-an-email')).toBe('***');
    expect(maskEmail('alice@')).toBe('***');
    expect(maskEmail('@example.com')).toBe('***');
  });
});

describe('maskPhone()', () => {
  it('shows first 3 and last 4 digits for numbers with >= 8 digits (ignoring separators)', () => {
    expect(maskPhone('+86 138-0013-8000')).toBe('861****8000');
    expect(maskPhone('12345678')).toBe('123****5678');
  });

  it('shows only the last 2 digits for 5..7 digit numbers', () => {
    expect(maskPhone('12345')).toBe('***45');
    expect(maskPhone('1234567')).toBe('***67');
  });

  it('fully masks short / non-numeric / empty input', () => {
    expect(maskPhone('1234')).toBe('****');
    expect(maskPhone('abc')).toBe('****');
    expect(maskPhone('')).toBe('****');
    expect(maskPhone(null)).toBeNull();
    expect(maskPhone(undefined)).toBeNull();
  });
});

describe('normalizeLeadContact() — consent gate on lead creation', () => {
  it('CONSENTED with email: normalizes email (trim + lowercase) and stamps consent_at', () => {
    const out = normalizeLeadContact(
      {
        display_name: '  Alice  ',
        contact_email: '  Alice@Example.COM ',
        consent_source: ' store_form ',
        consent_status: 'CONSENTED',
      },
      NOW,
    );
    expect(out).toEqual({
      display_name: 'Alice',
      contact_email: 'alice@example.com',
      contact_phone: null,
      consent_status: 'CONSENTED',
      consent_source: 'store_form',
      consent_at: NOW,
      contact_withheld: false,
    });
  });

  it('CONSENTED with phone only is accepted', () => {
    const out = normalizeLeadContact({ contact_phone: ' +86 138 0000 0000 ', consent_status: 'CONSENTED' }, NOW);
    expect(out.contact_phone).toBe('+86 138 0000 0000');
    expect(out.contact_email).toBeNull();
    expect(out.display_name).toBeNull();
    expect(out.contact_withheld).toBe(false);
  });

  it('CONSENTED without any contact field is rejected with MEDIA_INVALID_INPUT', () => {
    try {
      normalizeLeadContact({ display_name: 'Alice', consent_status: 'CONSENTED' }, NOW);
      throw new Error('expected throw');
    } catch (error) {
      expect(error).toBeInstanceOf(MediaDomainError);
      expect((error as MediaDomainError).code).toBe('MEDIA_INVALID_INPUT');
      expect((error as MediaDomainError).status).toBe(400);
    }
  });

  it('UNKNOWN / WITHDRAWN never persists contact fields, even when the caller sends them', () => {
    for (const consent of ['UNKNOWN', 'WITHDRAWN'] as const) {
      const out = normalizeLeadContact(
        {
          display_name: 'Bob',
          contact_email: 'bob@example.com',
          contact_phone: '13800000000',
          consent_source: 'import',
          consent_status: consent,
        },
        NOW,
      );
      expect(out).toEqual({
        display_name: 'Bob',
        contact_email: null,
        contact_phone: null,
        consent_status: consent,
        consent_source: null,
        consent_at: null,
        contact_withheld: true,
      });
    }
  });

  it('UNKNOWN / WITHDRAWN without a display_name is rejected (nothing left to identify the lead)', () => {
    expect(() => normalizeLeadContact({ consent_status: 'UNKNOWN' }, NOW)).toThrow(/display_name is required/);
    expect(() => normalizeLeadContact({ display_name: '   ', consent_status: 'WITHDRAWN' }, NOW)).toThrow(
      /display_name is required/,
    );
  });
});

describe('resolveRetentionUntil() — pending business decision, opt-in env only', () => {
  it('returns null when MEDIA_LEAD_RETENTION_DAYS is unset or blank (no invented default)', () => {
    expect(resolveRetentionUntil(NOW, {})).toBeNull();
    expect(resolveRetentionUntil(NOW, { MEDIA_LEAD_RETENTION_DAYS: '' })).toBeNull();
    expect(resolveRetentionUntil(NOW, { MEDIA_LEAD_RETENTION_DAYS: '   ' })).toBeNull();
  });

  it('returns null for non-positive, non-integer or out-of-range values', () => {
    for (const raw of ['0', '-5', 'abc', '1.5', '3651', 'Infinity', '30d']) {
      expect(resolveRetentionUntil(NOW, { MEDIA_LEAD_RETENTION_DAYS: raw })).toBeNull();
    }
  });

  it('computes the UTC calendar date first_seen_at + N days when explicitly configured', () => {
    expect(resolveRetentionUntil(NOW, { MEDIA_LEAD_RETENTION_DAYS: '30' })).toBe('2027-01-15');
    expect(resolveRetentionUntil(NOW, { MEDIA_LEAD_RETENTION_DAYS: '1' })).toBe('2026-12-17');
    expect(resolveRetentionUntil(NOW, { MEDIA_LEAD_RETENTION_DAYS: '3650' })).toBe('2036-12-13');
  });
});

describe('projectLeadContact() — list always masked, detail reveals only CONSENTED', () => {
  it('detail view of a CONSENTED lead returns full contact fields', () => {
    const out = projectLeadContact(leadRow(), { detail: true });
    expect(out.contact_email).toBe('alice@example.com');
    expect(out.contact_phone).toBe('+86 138-0013-8000');
    expect(out.contact_masked).toBe(false);
  });

  it('list view ALWAYS masks contacts, even for CONSENTED leads', () => {
    const out = projectLeadContact(leadRow(), { detail: false });
    expect(out.contact_email).toBe('a***@example.com');
    expect(out.contact_phone).toBe('861****8000');
    expect(out.contact_masked).toBe(true);
  });

  it('detail view of a non-CONSENTED lead never reveals stored values', () => {
    for (const consent of ['UNKNOWN', 'WITHDRAWN']) {
      const out = projectLeadContact(leadRow({ consent_status: consent }), { detail: true });
      expect(out.contact_email).toBe('a***@example.com');
      expect(out.contact_phone).toBe('861****8000');
      expect(out.contact_masked).toBe(true);
    }
  });

  it('handles null contacts without throwing', () => {
    const out = projectLeadContact(leadRow({ consent_status: 'UNKNOWN', contact_email: null, contact_phone: null }), {
      detail: false,
    });
    expect(out.contact_email).toBeNull();
    expect(out.contact_phone).toBeNull();
    expect(out.contact_masked).toBe(true);
  });
});

describe('markLeadsConvertedForOrder()', () => {
  it('updates converted leads and appends one append-only CONVERSION activity per lead', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const client = {
      query: async (sql: string, params: unknown[]) => {
        calls.push({ sql, params });
        if (sql.includes('UPDATE media_lead')) return { rows: [{ id: '01J0000000000000000000L01' }, { id: '01J0000000000000000000L02' }] };
        return { rows: [] };
      },
    } as unknown as PoolClient;

    const ids = await markLeadsConvertedForOrder(client, {
      tenantId: '01J0000000000000000000000A',
      merchantId: '01J0000000000000000000M01',
      orderNo: 'GC-20261216-ABCD1234',
      actorId: '01J0000000000000000000U01',
      now: NOW,
    });

    expect(ids).toEqual(['01J0000000000000000000L01', '01J0000000000000000000L02']);
    expect(calls).toHaveLength(3);
    expect(calls[0].sql).toContain("status = 'CONVERTED'");
    expect(calls[0].params).toEqual(['01J0000000000000000000000A', 'GC-20261216-ABCD1234', NOW.toISOString()]);
    for (const insert of calls.slice(1)) {
      expect(insert.sql).toContain('INSERT INTO media_lead_activity');
      // params: [new activity id, lead_id, tenant_id, merchant_id, note, actor_id, created_at]
      expect(insert.params[0]).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
      expect(insert.params[1]).toMatch(/^01J0000000000000000000L0[12]$/);
      expect(insert.params[2]).toBe('01J0000000000000000000000A');
      expect(insert.params[3]).toBe('01J0000000000000000000M01');
      expect(insert.params[4]).toBe('Order GC-20261216-ABCD1234 attributed');
      expect(insert.params[5]).toBe('01J0000000000000000000U01');
      expect(insert.params[6]).toBe(NOW.toISOString());
    }
    // Append-only: only the UPDATE on media_lead and INSERTs on media_lead_activity are issued.
    expect(calls.some((c) => /\bUPDATE\s+media_lead_activity\b|\bDELETE\s+FROM\b/i.test(c.sql))).toBe(false);
  });

  it('issues no INSERT when no lead matches the attributed order', async () => {
    const calls: string[] = [];
    const client = {
      query: async (sql: string) => {
        calls.push(sql);
        return { rows: [] };
      },
    } as unknown as PoolClient;
    const ids = await markLeadsConvertedForOrder(client, {
      tenantId: 'T',
      merchantId: 'M',
      orderNo: 'GC-20261216-ABCD1234',
      actorId: null,
      now: NOW,
    });
    expect(ids).toEqual([]);
    expect(calls).toHaveLength(1);
  });
});
