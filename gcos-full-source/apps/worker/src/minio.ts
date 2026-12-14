import { S3Client } from '@aws-sdk/client-s3';

/** S3-compatible client for the PRIVATE bucket. Credentials from env only (never source/Git). */
export function createS3Client(): S3Client {
  const endpoint = process.env.MINIO_ENDPOINT ?? '127.0.0.1';
  const port = process.env.MINIO_PORT ?? '9000';
  const useSSL = (process.env.MINIO_USE_SSL ?? 'false') === 'true';
  return new S3Client({
    endpoint: `${useSSL ? 'https' : 'http'}://${endpoint}:${port}`,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.MINIO_ROOT_USER ?? '',
      secretAccessKey: process.env.MINIO_ROOT_PASSWORD ?? '',
    },
  });
}

export function getBucket(): string {
  return process.env.MINIO_BUCKET ?? 'gcos-private';
}
