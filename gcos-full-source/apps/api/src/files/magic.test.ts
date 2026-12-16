import { describe, expect, it } from 'vitest';
import {
  classifyUpload,
  extensionOf,
  looksLikeText,
  normalizeMime,
  sniffMagic,
} from './magic';
import { ALLOWED_COVER_TYPES, ALLOWED_DELIVERY_TYPES } from './file.dto';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('rest')]);
const PDF = Buffer.from('%PDF-1.7\nbody');
const ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]);
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.from('xxxx')]);
const GIF = Buffer.from('GIF89a....');

describe('sniffMagic', () => {
  it('detects png/pdf/zip/mp4/gif/jpeg/webp', () => {
    expect(sniffMagic(PNG)).toBe('image/png');
    expect(sniffMagic(PDF)).toBe('application/pdf');
    expect(sniffMagic(ZIP)).toBe('application/zip');
    expect(sniffMagic(MP4)).toBe('video/mp4');
    expect(sniffMagic(GIF)).toBe('image/gif');
    expect(sniffMagic(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffMagic(Buffer.from('RIFF0000WEBPVP8 '))).toBe('image/webp');
  });
  it('returns null for plain text', () => expect(sniffMagic(Buffer.from('hello world'))).toBeNull());
  it('ignores short buffers', () => expect(sniffMagic(Buffer.from([1]))).toBeNull());
});

describe('mime/extension helpers', () => {
  it('normalizes aliases', () => {
    expect(normalizeMime('application/x-zip-compressed')).toBe('application/zip');
    expect(normalizeMime('IMAGE/JPG')).toBe('image/jpeg');
  });
  it('extracts extension safely', () => {
    expect(extensionOf('a/b/photo.PNG')).toBe('png');
    expect(extensionOf('noext')).toBe('');
    expect(extensionOf('.hidden')).toBe('');
  });
  it('text detection rejects NUL/binary', () => {
    expect(looksLikeText(Buffer.from('plain text'))).toBe(true);
    expect(looksLikeText(Buffer.from([0x41, 0x00, 0x42]))).toBe(false);
  });
});

describe('classifyUpload', () => {
  it('accepts matching PNG cover', () => {
    const r = classifyUpload({ purpose: 'product_cover', filename: 'x.png', contentType: 'image/png', sizeBytes: PNG.length, bytes: PNG, allowedTypes: ALLOWED_COVER_TYPES });
    expect(r.ok).toBe(true);
  });
  it('rejects PDF disguised as PNG (magic mismatch)', () => {
    const r = classifyUpload({ purpose: 'product_cover', filename: 'x.png', contentType: 'image/png', sizeBytes: PDF.length, bytes: PDF, allowedTypes: ALLOWED_COVER_TYPES });
    expect(r).toMatchObject({ ok: false, code: 'MAGIC_MISMATCH' });
  });
  it('rejects extension mismatch', () => {
    const r = classifyUpload({ purpose: 'digital_delivery', filename: 'x.png', contentType: 'application/pdf', sizeBytes: PDF.length, bytes: PDF, allowedTypes: ALLOWED_DELIVERY_TYPES });
    expect(r).toMatchObject({ ok: false, code: 'EXTENSION_MISMATCH' });
  });
  it('rejects disallowed type', () => {
    const r = classifyUpload({ purpose: 'product_cover', filename: 'x.pdf', contentType: 'application/pdf', sizeBytes: PDF.length, bytes: PDF, allowedTypes: ALLOWED_COVER_TYPES });
    expect(r).toMatchObject({ ok: false, code: 'TYPE_NOT_ALLOWED' });
  });
  it('rejects size mismatch and oversize', () => {
    const a = classifyUpload({ purpose: 'digital_delivery', filename: 'x.pdf', contentType: 'application/pdf', sizeBytes: 999, bytes: PDF, allowedTypes: ALLOWED_DELIVERY_TYPES });
    expect(a).toMatchObject({ ok: false, code: 'SIZE_LIMIT_EXCEEDED' });
    const big = Buffer.concat([PDF, Buffer.alloc(25 * 1024 * 1024)]);
    const b = classifyUpload({ purpose: 'digital_delivery', filename: 'x.pdf', contentType: 'application/pdf', sizeBytes: big.length, bytes: big, allowedTypes: ALLOWED_DELIVERY_TYPES });
    expect(b).toMatchObject({ ok: false, code: 'SIZE_LIMIT_EXCEEDED' });
  });
  it('accepts text/plain payloads and rejects binary renamed to txt', () => {
    const txt = Buffer.from('plain integration payload');
    expect(classifyUpload({ purpose: 'digital_delivery', filename: 'a.txt', contentType: 'text/plain', sizeBytes: txt.length, bytes: txt, allowedTypes: ALLOWED_DELIVERY_TYPES }).ok).toBe(true);
    expect(classifyUpload({ purpose: 'digital_delivery', filename: 'a.txt', contentType: 'text/plain', sizeBytes: PNG.length, bytes: PNG, allowedTypes: ALLOWED_DELIVERY_TYPES })).toMatchObject({ ok: false, code: 'MAGIC_MISMATCH' });
  });
  it('enforces cover size below delivery limit', () => {
    const bigPng = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)]);
    const r = classifyUpload({ purpose: 'product_cover', filename: 'x.png', contentType: 'image/png', sizeBytes: bigPng.length, bytes: bigPng, allowedTypes: ALLOWED_COVER_TYPES });
    expect(r).toMatchObject({ ok: false, code: 'SIZE_LIMIT_EXCEEDED' });
  });
});
