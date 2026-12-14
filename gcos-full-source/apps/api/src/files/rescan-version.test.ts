import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { newUlid } from '@gcos/shared';
import { describe, expect, it, vi } from 'vitest';
import { FileService } from './file.service';

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: '01JFILE0000000000000000000',
    tenant_id: newUlid(),
    object_key: 'tenants/t/incoming/f/attempt-1.pdf',
    purpose: 'digital_delivery',
    filename: 'a.pdf',
    content_type: 'application/pdf',
    size_bytes: 7,
    sha256: 'a'.repeat(64),
    status: 'quarantined',
    scan_status: 'infected',
    upload_attempt: 1,
    incoming_version_id: 'v-incoming',
    final_object_key: null as string | null,
    final_version_id: null as string | null,
    final_sha256: null,
    final_size_bytes: null,
    scan_engine_version: null,
    scan_signature_version: null,
    scan_result_detail: null,
    scanned_at: null,
    created_at: new Date('2026-01-01T00:00:00Z'),
    updated_at: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

function harness(fileRow: ReturnType<typeof row>) {
  const client = {
    query: vi.fn(async (sql: string) =>
      sql.startsWith('SELECT')
        ? { rowCount: 1, rows: [fileRow] }
        : {
            rowCount: 1,
            rows: [
              {
                ...fileRow,
                status: 'quarantined',
                scan_status: 'pending',
                upload_attempt: fileRow.upload_attempt + 1,
                incoming_version_id: 'v-new',
                object_key: fileRow.object_key.replace('attempt-1', 'attempt-2'),
              },
            ],
          },
    ),
    release: vi.fn(),
  };
  const pool = { connect: vi.fn(async () => client) };
  const send = vi.fn(async (command: unknown) => {
    if (command instanceof GetObjectCommand) {
      return {
        Body: (async function* () {
          yield Buffer.from('payload');
        })(),
      };
    }
    if (command instanceof PutObjectCommand) return { VersionId: 'v-new' };
    return {};
  });
  const s3 = { send };
  const enqueue = vi.fn(async () => 'job-1');
  const files = new FileService(pool as never, s3 as never, 'bucket', {
    enqueue,
  } as never);
  return {
    files,
    send,
    enqueue,
    tenantId: fileRow.tenant_id,
    userId: newUlid(),
    fileId: fileRow.id,
  };
}

describe('FileService.rescan exact source version', () => {
  it('reads final_object_key at final_version_id, never an unversioned overwrite', async () => {
    const fileRow = row({
      final_object_key: 'tenants/t/final/f/clean.pdf',
      final_version_id: 'v-final-exact',
    });
    const { files, send, tenantId, userId, fileId } = harness(fileRow);
    await files.rescan(userId, tenantId, fileId);
    const getCommand = send.mock.calls.find(
      ([command]) => command instanceof GetObjectCommand,
    )?.[0] as GetObjectCommand | undefined;
    expect(getCommand?.input).toMatchObject({
      Bucket: 'bucket',
      Key: 'tenants/t/final/f/clean.pdf',
      VersionId: 'v-final-exact',
    });
  });

  it('falls back to the exact incoming version when no verified final exists', async () => {
    const { files, send, tenantId, userId, fileId } = harness(row());
    await files.rescan(userId, tenantId, fileId);
    const getCommand = send.mock.calls.find(
      ([command]) => command instanceof GetObjectCommand,
    )?.[0] as GetObjectCommand | undefined;
    expect(getCommand?.input).toMatchObject({
      Key: 'tenants/t/incoming/f/attempt-1.pdf',
      VersionId: 'v-incoming',
    });
  });
});
