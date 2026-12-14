import { randomBytes } from 'node:crypto';
import { newUlid } from '@gcos/shared';
import type { Pool } from 'pg';
import { afterEach, describe, expect, it } from 'vitest';
import {
  EncryptedIdentityDocumentStore,
  IDENTITY_DOCUMENT_ENCRYPTION_KEY_ENV,
  decryptIdentityDocument,
  encryptIdentityDocument,
  loadIdentityDocumentEncryptionKey,
  sha256Bytes,
} from './identity-document-store';

interface QueryCall {
  readonly sql: string;
  readonly params?: unknown[];
}

class FakePool {
  readonly calls: QueryCall[] = [];
  rows: unknown[] = [];

  constructor(private readonly responder?: (call: QueryCall) => unknown[]) {}

  async connect() {
    return {
      query: async (sql: string, params?: unknown[]) => {
        const call: QueryCall = { sql, params };
        this.calls.push(call);
        const rows = this.responder ? this.responder(call) : this.rows;
        return { rows, rowCount: rows.length };
      },
      release: () => undefined,
    };
  }
}

const originalKey = process.env[IDENTITY_DOCUMENT_ENCRYPTION_KEY_ENV];
afterEach(() => {
  if (originalKey === undefined) delete process.env[IDENTITY_DOCUMENT_ENCRYPTION_KEY_ENV];
  else process.env[IDENTITY_DOCUMENT_ENCRYPTION_KEY_ENV] = originalKey;
});

function keyA(): Buffer {
  return randomBytes(32);
}

function objectRow(overrides: Record<string, unknown> = {}) {
  const now = new Date('2026-01-01T00:00:00.000Z');
  return {
    object_id: newUlid(),
    tenant_id: newUlid(),
    case_id: newUlid(),
    purpose: 'KYC_VERIFICATION',
    object_ref: 'identity-db://object',
    sha256: 'a'.repeat(64),
    size_bytes: 8,
    content_type: 'application/pdf',
    version: 1,
    policy_version: 1,
    status: 'STORED_ENCRYPTED',
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe('encrypted identity document store', () => {
  it('fails closed when the encryption key is missing or malformed', () => {
    expect(() => loadIdentityDocumentEncryptionKey({})).toThrowError(
      expect.objectContaining({ code: 'IDENTITY_STORAGE_UNAVAILABLE' }),
    );
    expect(() =>
      loadIdentityDocumentEncryptionKey({ [IDENTITY_DOCUMENT_ENCRYPTION_KEY_ENV]: 'short' }),
    ).toThrowError(expect.objectContaining({ code: 'IDENTITY_STORAGE_UNAVAILABLE' }));
    const valid = keyA().toString('base64');
    expect(
      loadIdentityDocumentEncryptionKey({ [IDENTITY_DOCUMENT_ENCRYPTION_KEY_ENV]: valid }),
    ).toHaveLength(32);
  });

  it('roundtrips AES-256-GCM with SHA-256 integrity', () => {
    const key = keyA();
    const plaintext = Buffer.from('identity-document-bytes', 'utf8');
    const envelope = encryptIdentityDocument(key, plaintext);
    expect(envelope.iv).toHaveLength(12);
    expect(envelope.authTag).toHaveLength(16);
    expect(envelope.sha256).toBe(sha256Bytes(plaintext));
    expect(decryptIdentityDocument(key, envelope)).toEqual(plaintext);
  });

  it('rejects a wrong key, tampered ciphertext and a SHA mismatch', () => {
    const plaintext = Buffer.from('sensitive bytes');
    const key = keyA();
    const envelope = encryptIdentityDocument(key, plaintext);
    expect(() => decryptIdentityDocument(keyA(), envelope)).toThrowError(
      expect.objectContaining({ code: 'IDENTITY_EVIDENCE_INVALID' }),
    );
    const tampered = Buffer.from(envelope.ciphertext);
    tampered[0] ^= 0xff;
    expect(() => decryptIdentityDocument(key, { ...envelope, ciphertext: tampered })).toThrowError(
      expect.objectContaining({ code: 'IDENTITY_EVIDENCE_INVALID' }),
    );
    // Correct key but a forged checksum must also fail.
    expect(() =>
      decryptIdentityDocument(key, { ...envelope, sha256: 'b'.repeat(64) }),
    ).toThrowError(expect.objectContaining({ code: 'IDENTITY_EVIDENCE_INVALID' }));
  });

  it('registers metadata only, never returns a public URL and denies export', async () => {
    const tenantId = newUlid();
    const actor = newUlid();
    const caseId = newUlid();
    let registeredCaseId = '';
    const fake = new FakePool((call) =>
      call.sql.startsWith('INSERT INTO public.identity_encrypted_object')
        ? [objectRow({ tenant_id: tenantId, status: 'METADATA_RECORDED' })]
        : call.sql.includes('FROM public.identity_encrypted_object')
          ? [
              objectRow({
                tenant_id: tenantId,
                case_id: registeredCaseId,
                purpose: 'KYB_VERIFICATION',
              }),
            ]
          : [],
    );
    const store = new EncryptedIdentityDocumentStore(fake as unknown as Pool);
    const metadata = await store.registerObject({
      tenantId,
      caseId,
      purpose: 'KYB_VERIFICATION',
      sha256: 'c'.repeat(64),
      sizeBytes: 16,
      contentType: 'application/pdf',
    });
    expect(metadata.objectRef.startsWith('identity-db://')).toBe(true);
    expect(metadata.objectRef).not.toMatch(/^https?:\/\//);
    expect(metadata.status).toBe('METADATA_RECORDED');
    registeredCaseId = caseId;

    const download = await store.requestDownload(
      tenantId,
      actor,
      metadata.objectId,
      'KYB_VERIFICATION',
      caseId,
    );
    expect(download.delivery_mode).toBe('NOT_SUPPORTED_IN_SOURCE_IMPL');
    expect(download).not.toHaveProperty('url');
    const exported = await store.requestExport(tenantId, actor, 'KYB_VERIFICATION');
    expect(exported).toEqual({ allowed: false, reason: 'BATCH_EXPORT_DISABLED' });
    expect(fake.calls.some((call) => call.sql.includes('public.identity_access_audit'))).toBe(true);
  });

  it('verifies integrity with the correct key and fails with a wrong key', async () => {
    const key = keyA();
    process.env[IDENTITY_DOCUMENT_ENCRYPTION_KEY_ENV] = key.toString('base64');
    const envelope = encryptIdentityDocument(key, Buffer.from('kyc evidence bytes'));
    const tenantId = newUlid();
    const actor = newUlid();
    const caseId = newUlid();
    const fake = new FakePool((call) =>
      call.sql.includes('FROM public.identity_encrypted_object')
        ? [
            {
              object_id: newUlid(),
              tenant_id: tenantId,
              case_id: caseId,
              purpose: 'KYC_VERIFICATION',
              sha256: envelope.sha256,
              iv: envelope.iv,
              auth_tag: envelope.authTag,
              ciphertext: envelope.ciphertext,
            },
          ]
        : [],
    );
    const store = new EncryptedIdentityDocumentStore(fake as unknown as Pool);
    await expect(
      store.verifyObjectIntegrity(tenantId, actor, newUlid(), 'KYC_VERIFICATION', caseId),
    ).resolves.toMatchObject({ integrity: 'VERIFIED' });

    process.env[IDENTITY_DOCUMENT_ENCRYPTION_KEY_ENV] = keyA().toString('base64');
    await expect(
      store.verifyObjectIntegrity(tenantId, actor, newUlid(), 'KYC_VERIFICATION', caseId),
    ).rejects.toMatchObject({ code: 'IDENTITY_EVIDENCE_INVALID' });
  });
});
