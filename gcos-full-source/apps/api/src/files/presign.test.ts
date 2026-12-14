import { afterEach, describe, expect, it } from 'vitest';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { presignDownload } from './presign';

const KEY = 'private/tenant/file';
const command = () => new GetObjectCommand({ Bucket: 'gcos-private', Key: KEY, VersionId: 'v1' });
const internal = new S3Client({
  endpoint: 'http://127.0.0.1:9000',
  region: 'us-east-1',
  forcePathStyle: true,
  credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
});

describe('P26-FIX-C public presign endpoint separation', () => {
  afterEach(() => {
    delete process.env.FILE_DOWNLOAD_PUBLIC_ENDPOINT;
    process.env.NODE_ENV = 'development';
  });

  it('never embeds the internal endpoint when a public endpoint is configured', async () => {
    process.env.NODE_ENV = 'development';
    process.env.FILE_DOWNLOAD_PUBLIC_ENDPOINT = 'https://cdn.example.test';
    const url = await presignDownload(internal, command(), 60);
    expect(url).toContain('cdn.example.test');
    expect(url).not.toContain('127.0.0.1:9000');
    expect(url).toContain('X-Amz-Signature');
    expect(url).toContain('X-Amz-Expires=60');
  });

  it('fails closed in production when no public endpoint is configured', async () => {
    process.env.NODE_ENV = 'production';
    await expect(presignDownload(internal, command(), 60)).rejects.toThrow(
      'FILE_DOWNLOAD_PUBLIC_ENDPOINT_REQUIRED',
    );
  });
});
