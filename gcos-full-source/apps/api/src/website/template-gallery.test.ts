import { describe, it, expect } from 'vitest';
import { evaluateGalleryCandidate, type GalleryCandidateInput } from './template-gallery';

const hash = 'a'.repeat(64);
const base: GalleryCandidateInput = {
  id: '01J00000000000000000000001',
  tenant_id: '01J00000000000000000000002',
  name: 'Minimal Store',
  slug: 'minimal-store',
  schema_version: 1,
  immutable_hash: hash,
  has_template_body: true,
  hash_matches: true,
};

describe('W3 template gallery curation policy (pure domain)', () => {
  it('accepts a verified, supported template with a public-safe preview', () => {
    const v = evaluateGalleryCandidate(base);
    expect(v.eligible).toBe(true);
    expect(v.publicPreview).toEqual({
      id: base.id,
      name: 'Minimal Store',
      slug: 'minimal-store',
      schema_version: 1,
    });
    expect(JSON.stringify(v.publicPreview)).not.toContain(base.tenant_id);
  });

  it('rejects hash mismatch / invalid hash and emits no preview', () => {
    expect(evaluateGalleryCandidate({ ...base, hash_matches: false }).code).toBe('HASH_MISMATCH');
    expect(evaluateGalleryCandidate({ ...base, immutable_hash: 'xyz' }).code).toBe('HASH_MISMATCH');
    expect(evaluateGalleryCandidate({ ...base, hash_matches: false }).publicPreview).toBeNull();
  });

  it('rejects missing body and unsupported schema version', () => {
    expect(evaluateGalleryCandidate({ ...base, has_template_body: false }).code).toBe(
      'NO_TEMPLATE_BODY',
    );
    expect(evaluateGalleryCandidate({ ...base, schema_version: 2 }).code).toBe(
      'SCHEMA_VERSION_UNSUPPORTED',
    );
  });

  it('rejects forged metadata (bad slug, blank name, missing tenant)', () => {
    expect(evaluateGalleryCandidate({ ...base, slug: 'Bad Slug!' }).code).toBe('INVALID_METADATA');
    expect(evaluateGalleryCandidate({ ...base, name: '   ' }).code).toBe('INVALID_METADATA');
    expect(evaluateGalleryCandidate({ ...base, tenant_id: '' }).code).toBe('INVALID_METADATA');
  });
});
