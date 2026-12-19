import {
  IsString,
  IsInt,
  IsOptional,
  Min,
  Max,
  MinLength,
  MaxLength,
  Matches,
  IsIn,
} from 'class-validator';

/** Allowed content types. Cover = images; digital delivery = docs/archives. */
export const ALLOWED_COVER_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
export const ALLOWED_DELIVERY_TYPES = new Set([
  'application/pdf',
  'application/zip',
  'application/x-zip-compressed',
  'text/plain',
  'text/csv',
  'application/json',
  'image/png',
  'image/jpeg',
]);
export const MAX_FILE_BYTES = 50 * 1024 * 1024; // 50 MiB (matches DB CHECK 52428800)

/** Client requests an upload intent. Server validates + generates the object key. */
export class CreateUploadDto {
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  filename!: string;

  @IsString()
  @MaxLength(128)
  @Matches(/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/, {
    message: 'contentType must be a valid MIME type',
  })
  contentType!: string;

  @IsInt()
  @Min(1)
  @Max(MAX_FILE_BYTES)
  sizeBytes!: number;

  @IsIn(['product_cover', 'digital_delivery'])
  purpose!: 'product_cover' | 'digital_delivery';
}

/** Confirm bytes arrived: server verifies object exists + metadata matches. */
export class ConfirmUploadDto {
  @IsInt()
  @Min(1)
  @Max(MAX_FILE_BYTES)
  sizeBytes!: number;

  @IsString()
  @MaxLength(128)
  contentType!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-f0-9]{64}$/, { message: 'sha256 must be 64 lowercase hex chars' })
  sha256?: string;
}

export interface FileView {
  id: string;
  tenant_id: string;
  object_key: string;
  purpose: string;
  filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string | null;
  status: string;
  scan_status: string;
  upload_attempt: number;
  incoming_version_id: string | null;
  final_object_key: string | null;
  final_version_id: string | null;
  final_sha256: string | null;
  final_size_bytes: number | null;
  scan_engine_version: string | null;
  scan_signature_version: string | null;
  scan_result_detail: string | null;
  scanned_at: string | null;
  created_at: string;
  updated_at: string;
}

/** Merchant/admin request to re-scan an isolated (quarantined/blocked/failed) file. */
export class RescanDto {
  // No client-controlled security fields; tenant + file id come from session + path.
}

/** FILE-006 / OPS-006: capacity view query. Tenant is server-derived for merchants. */
export class FileQuotaQueryDto {
  @IsOptional()
  @IsString()
  @Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/, { message: 'tenant_id must be a ULID' })
  tenant_id?: string;
}

export interface UploadIntent {
  file: FileView;
  upload_url: string;
  upload_headers: Record<string, string>;
  expires_in: number;
}
