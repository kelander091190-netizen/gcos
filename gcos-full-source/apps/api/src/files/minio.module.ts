import { Global, Module } from '@nestjs/common';
import { S3Client } from '@aws-sdk/client-s3';

export const S3_CLIENT = 'S3_CLIENT';
export const S3_BUCKET = 'S3_BUCKET';

/**
 * Single S3-compatible client for the PRIVATE object store (local dev MinIO).
 * All credentials come from environment (.env, never source/Git/reports).
 * forcePathStyle is required by MinIO. No public bucket URLs are ever handed
 * to browsers — only short-lived presigned URLs generated after authorization.
 */
@Global()
@Module({
  providers: [
    {
      provide: S3_CLIENT,
      useFactory: () => {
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
      },
    },
    {
      provide: S3_BUCKET,
      useFactory: () => process.env.MINIO_BUCKET ?? 'gcos-private',
    },
  ],
  exports: [S3_CLIENT, S3_BUCKET],
})
export class MinioModule {}
