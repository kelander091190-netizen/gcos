import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * P26-FIX-C: separate the internal object-store endpoint from the endpoint
 * embedded in URLs returned to browsers. A dedicated public endpoint must be
 * configured for non-development environments; otherwise presigning fails
 * closed instead of leaking the internal MinIO address and bucket key.
 */
const PUBLIC_ENDPOINT_ENV = 'FILE_DOWNLOAD_PUBLIC_ENDPOINT';
const publicClients = new Map<string, S3Client>();

function publicClient(): S3Client | null {
  const raw = process.env[PUBLIC_ENDPOINT_ENV]?.trim();
  if (!raw) return null;
  const cached = publicClients.get(raw);
  if (cached) return cached;
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol)) return null;
  const client = new S3Client({
    endpoint: raw,
    region: 'us-east-1',
    forcePathStyle: (process.env.FILE_DOWNLOAD_PUBLIC_PATH_STYLE ?? 'true') === 'true',
    credentials: {
      accessKeyId: process.env.MINIO_ROOT_USER ?? '',
      secretAccessKey: process.env.MINIO_ROOT_PASSWORD ?? '',
    },
  });
  publicClients.set(raw, client);
  return client;
}

export async function presignDownload(
  internalClient: S3Client,
  command: GetObjectCommand,
  expiresIn: number,
): Promise<string> {
  const external = publicClient();
  if (!external) {
    const env = (process.env.NODE_ENV ?? '').trim().toLowerCase();
    const development = ['development', 'dev'].includes(env);
    if (!development) {
      throw new Error('FILE_DOWNLOAD_PUBLIC_ENDPOINT_REQUIRED');
    }
    // Isolated development fallback only; never used for production sign-offs.
    return getSignedUrl(internalClient, command, { expiresIn });
  }
  return getSignedUrl(external, command, { expiresIn });
}
