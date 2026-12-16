import { describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import {
  DOWNLOAD_DENY_REASONS,
  MAX_DOWNLOAD_TTL_SECONDS,
  authorizeDownload,
  clampDownloadTtl,
  isLinkExpired,
  writeFileSecurityEvent,
  type DownloadCandidate,
} from './file-authorization';

const TENANT = '01J0000000000000000000000A';
const USER = '01J0000000000000000000000U';

const clean: DownloadCandidate = {
  id: '01J0000000000000000000000F',
  tenant_id: TENANT,
  owner_user_id: USER,
  purpose: 'digital_delivery',
  status: 'available',
  scan_status: 'clean',
  final_object_key: 'tenants/x/final/a.pdf',
  final_version_id: 'v1',
};

const ctx = { tenantId: TENANT, userId: USER, role: 'owner', resourceBound: true, canDownload: true };

describe('authorizeDownload — only CLEAN is downloadable', () => {
  it('allows an available + clean + resource-bound file', () => {
    expect(authorizeDownload(clean, ctx)).toEqual({ allowed: true });
  });

  it('denies a missing file as RESOURCE_NOT_FOUND', () => {
    expect(authorizeDownload(null, ctx)).toEqual({ allowed: false, reason: 'RESOURCE_NOT_FOUND' });
  });

  it('denies a file of another tenant as TENANT_MISMATCH', () => {
    expect(authorizeDownload({ ...clean, tenant_id: '01J0000000000000000000000B' }, ctx)).toEqual({
      allowed: false,
      reason: 'TENANT_MISMATCH',
    });
  });

  it('denies a quarantined/pending file as NOT_SCANNED', () => {
    expect(authorizeDownload({ ...clean, status: 'quarantined', scan_status: 'pending' }, ctx)).toEqual({
      allowed: false,
      reason: 'NOT_SCANNED',
    });
  });

  it('denies a scanning file as QUARANTINED', () => {
    expect(authorizeDownload({ ...clean, status: 'quarantined', scan_status: 'scanning' }, ctx)).toEqual({
      allowed: false,
      reason: 'QUARANTINED',
    });
  });

  it('denies an infected file as INFECTED', () => {
    expect(authorizeDownload({ ...clean, status: 'quarantined', scan_status: 'infected' }, ctx)).toEqual({
      allowed: false,
      reason: 'INFECTED',
    });
  });

  it('denies a scan error as SCAN_FAILED', () => {
    expect(authorizeDownload({ ...clean, status: 'quarantined', scan_status: 'error' }, ctx)).toEqual({
      allowed: false,
      reason: 'SCAN_FAILED',
    });
  });

  it('denies a clean-but-not-available row as NOT_SCANNED', () => {
    expect(authorizeDownload({ ...clean, status: 'pending' }, ctx)).toEqual({
      allowed: false,
      reason: 'NOT_SCANNED',
    });
  });

  it('denies a clean row without a verified final object as QUARANTINED', () => {
    expect(authorizeDownload({ ...clean, final_version_id: null }, ctx)).toEqual({
      allowed: false,
      reason: 'QUARANTINED',
    });
  });

  it('denies a clean file that is not bound to a live product as NO_DOWNLOAD_PERMISSION', () => {
    expect(authorizeDownload(clean, { ...ctx, resourceBound: false })).toEqual({
      allowed: false,
      reason: 'NO_DOWNLOAD_PERMISSION',
    });
  });

  it('denies an actor without download permission', () => {
    expect(authorizeDownload(clean, { ...ctx, canDownload: false })).toEqual({
      allowed: false,
      reason: 'NO_DOWNLOAD_PERMISSION',
    });
  });

  it('denies a buyer role as MERCHANT_BINDING_MISMATCH', () => {
    expect(authorizeDownload(clean, { ...ctx, role: 'buyer' })).toEqual({
      allowed: false,
      reason: 'MERCHANT_BINDING_MISMATCH',
    });
  });

  it('denies an unknown purpose as MERCHANT_BINDING_MISMATCH', () => {
    expect(authorizeDownload({ ...clean, purpose: 'internal_debug' }, ctx)).toEqual({
      allowed: false,
      reason: 'MERCHANT_BINDING_MISMATCH',
    });
  });

  it('every decision reason is part of the 9-code vocabulary', () => {
    expect(DOWNLOAD_DENY_REASONS).toHaveLength(9);
  });
});

describe('download link lifetime', () => {
  it('clamps the presign TTL to at most 15 minutes', () => {
    expect(clampDownloadTtl(3600)).toBe(MAX_DOWNLOAD_TTL_SECONDS);
    expect(clampDownloadTtl(0)).toBe(1);
    expect(clampDownloadTtl(Number.NaN)).toBe(MAX_DOWNLOAD_TTL_SECONDS);
    expect(clampDownloadTtl(60)).toBe(60);
  });

  it('detects an expired link', () => {
    expect(isLinkExpired(1000, 999)).toBe(false);
    expect(isLinkExpired(1000, 1000)).toBe(true);
    expect(isLinkExpired(1000, 1001)).toBe(true);
  });
});

function fakeClient(extended: boolean) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes('information_schema.columns')) {
        return { rows: [{ n: extended ? 5 : 0 }] };
      }
      return { rows: [], rowCount: 1 };
    }),
  };
  return { client: client as unknown as PoolClient, calls, query: client.query };
}

describe('writeFileSecurityEvent (0064 additive columns with 0059 fallback)', () => {
  const event = {
    tenantId: TENANT,
    fileId: clean.id,
    eventType: 'DOWNLOAD_DENIED' as const,
    reasonCode: 'NOT_SCANNED' as const,
    detail: { file_status: 'quarantined' },
    actorId: USER,
    actorRole: 'owner',
    resourceType: 'file_object',
    resourceId: clean.id,
    requestId: 'req-1',
  };

  it('writes reason_code and correlation columns when 0064 columns exist', async () => {
    const { client, calls } = fakeClient(true);
    await writeFileSecurityEvent(client, event);
    const insert = calls.find((c) => c.sql.includes('INSERT INTO public.file_security_event'))!;
    expect(insert.sql).toContain('reason_code');
    expect(insert.params?.[6]).toBe('NOT_SCANNED');
    expect(insert.params?.[7]).toBe('owner');
    expect(insert.params?.[9]).toBe(clean.id);
    expect(insert.params?.[10]).toBe('req-1');
  });

  it('falls back to the frozen 0059 columns and keeps reason_code inside detail', async () => {
    const { client, calls } = fakeClient(false);
    await writeFileSecurityEvent(client, event);
    const insert = calls.find((c) => c.sql.includes('INSERT INTO public.file_security_event'))!;
    expect(insert.sql).not.toContain('reason_code');
    const detail = JSON.parse(String(insert.params?.[4]));
    expect(detail.reason_code).toBe('NOT_SCANNED');
    expect(detail.request_id).toBe('req-1');
    expect(detail.resource_id).toBe(clean.id);
  });
});
