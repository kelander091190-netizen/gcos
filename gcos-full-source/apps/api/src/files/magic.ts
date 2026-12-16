/**
 * File security: magic-number detection, declared MIME / extension consistency
 * and per-purpose size limits. Pure functions (no IO) — unit-testable.
 * Client Content-Type is never trusted alone: the detected magic MIME must
 * agree with the declared type and the filename extension.
 */

export const MAX_COVER_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 200 * 1024 * 1024;
export const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
export const MAX_DELIVERY_BYTES = MAX_VIDEO_BYTES;

const EXT_BY_MIME: Record<string, readonly string[]> = {
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/gif': ['gif'],
  'image/webp': ['webp'],
  'application/pdf': ['pdf'],
  'application/zip': ['zip'],
  'application/x-zip-compressed': ['zip'],
  'video/mp4': ['mp4'],
  'video/webm': ['webm'],
  'video/quicktime': ['mov'],
  'text/plain': ['txt', 'csv', 'md'],
  'text/csv': ['csv'],
  'application/json': ['json'],
};

const MIME_ALIASES: Record<string, string> = {
  'application/x-zip-compressed': 'application/zip',
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
};

export function normalizeMime(mime: string): string {
  const m = mime.trim().toLowerCase();
  return MIME_ALIASES[m] ?? m;
}

export function extensionOf(filename: string): string {
  const clean = filename.replace(/\\/g, '/').split('/').pop() ?? '';
  const idx = clean.lastIndexOf('.');
  if (idx <= 0 || idx === clean.length - 1) return '';
  return clean.slice(idx + 1).toLowerCase().slice(0, 10);
}

/** Detect MIME from magic bytes. Returns null when no known binary signature matches. */
export function sniffMagic(bytes: Buffer): string | null {
  if (!bytes || bytes.length < 2) return null;
  const b = bytes;
  // PNG 89 50 4E 47 0D 0A 1A 0A
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  // JPEG FF D8 FF
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  // GIF87a / GIF89a
  if (b.length >= 6 && (b.subarray(0, 6).toString('ascii') === 'GIF87a' || b.subarray(0, 6).toString('ascii') === 'GIF89a')) {
    return 'image/gif';
  }
  // WebP: RIFF....WEBP
  if (b.length >= 12 && b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  // PDF: %PDF-
  if (b.length >= 5 && b.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  // ZIP: PK\x03\x04 (also docx/xlsx containers — declared only as zip here)
  if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05 || b[2] === 0x07)) {
    return 'application/zip';
  }
  // MP4/MOV: ....ftyp at offset 4
  if (b.length >= 12 && b.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = b.subarray(8, 12).toString('ascii');
    if (brand === 'qt  ') return 'video/quicktime';
    if (brand.startsWith('heic') || brand.startsWith('mif1')) return null;
    return 'video/mp4';
  }
  // WebM/Matroska: 1A 45 DF A3
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    return 'video/webm';
  }
  return null;
}

/** Text-like content: no known binary magic, no NUL bytes, valid UTF-8. */
export function looksLikeText(bytes: Buffer): boolean {
  if (!bytes || bytes.length === 0) return true;
  const sample = bytes.length > 4096 ? bytes.subarray(0, 4096) : bytes;
  if (sample.includes(0x00)) return false;
  // Reject bytes that decode with replacement chars in a large ratio.
  const decoded = sample.toString('utf8');
  let replaced = 0;
  for (let i = 0; i < decoded.length; i++) if (decoded.charCodeAt(i) === 0xfffd) replaced += 1;
  return replaced <= Math.max(0, Math.floor(decoded.length * 0.02));
}

export type UploadClassification =
  | { ok: true; detectedMime: string; declaredMime: string; extension: string; sizeLimit: number }
  | { ok: false; code: 'SIZE_LIMIT_EXCEEDED' | 'TYPE_NOT_ALLOWED' | 'MAGIC_MISMATCH' | 'EXTENSION_MISMATCH'; message: string };

export interface ClassifyInput {
  purpose: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  bytes: Buffer;
  allowedTypes: ReadonlySet<string>;
}

/**
 * Full classification: declared type allowed for purpose -> size limit ->
 * extension matches declared type -> magic matches declared type.
 */
export function classifyUpload(input: ClassifyInput): UploadClassification {
  const declared = normalizeMime(input.contentType);
  const ext = extensionOf(input.filename);
  const allowed = new Set(Array.from(input.allowedTypes).map(normalizeMime));
  if (!allowed.has(declared)) {
    return { ok: false, code: 'TYPE_NOT_ALLOWED', message: `declared type ${declared} not allowed for ${input.purpose}` };
  }
  if (!Number.isFinite(input.sizeBytes) || input.sizeBytes <= 0 || input.sizeBytes !== input.bytes.length) {
    return { ok: false, code: 'SIZE_LIMIT_EXCEEDED', message: 'size must be > 0 and equal to received bytes' };
  }
  let limit = MAX_DOCUMENT_BYTES;
  if (declared.startsWith('image/')) limit = MAX_IMAGE_BYTES;
  else if (declared.startsWith('video/')) limit = MAX_VIDEO_BYTES;
  else if (declared === 'application/zip') limit = MAX_ARCHIVE_BYTES;
  if (input.purpose === 'product_cover') limit = Math.min(limit, MAX_COVER_BYTES);
  if (input.purpose.startsWith('media')) limit = Math.min(limit, MAX_DELIVERY_BYTES);
  if (input.sizeBytes > limit) {
    return { ok: false, code: 'SIZE_LIMIT_EXCEEDED', message: `size ${input.sizeBytes} exceeds limit ${limit}` };
  }
  const allowedExts = EXT_BY_MIME[declared];
  if (allowedExts && (!ext || !allowedExts.includes(ext))) {
    return { ok: false, code: 'EXTENSION_MISMATCH', message: `extension .${ext || '(none)'} does not match ${declared}` };
  }
  const magic = sniffMagic(input.bytes);
  if (declared === 'text/plain' || declared === 'text/csv' || declared === 'application/json') {
    if (magic !== null || !looksLikeText(input.bytes)) {
      return { ok: false, code: 'MAGIC_MISMATCH', message: `bytes look like ${magic ?? 'binary'}, not ${declared}` };
    }
    return { ok: true, detectedMime: declared, declaredMime: declared, extension: ext, sizeLimit: limit };
  }
  if (magic !== declared) {
    return { ok: false, code: 'MAGIC_MISMATCH', message: `magic ${magic ?? 'unknown'} does not match declared ${declared}` };
  }
  return { ok: true, detectedMime: magic, declaredMime: declared, extension: ext, sizeLimit: limit };
}
