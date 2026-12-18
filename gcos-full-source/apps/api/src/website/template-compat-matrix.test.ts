import { describe, expect, it } from 'vitest';
import {
  evaluateGalleryCandidate,
  GALLERY_SCHEMA_VERSION,
  type GalleryCandidateInput,
} from './template-gallery';
import {
  canonicalTemplateJson,
  computeTemplateHash,
  TEMPLATE_SCHEMA_VERSION,
} from './template.service';
import { BLOCK_SCHEMA_VERSION } from './block-registry';

/**
 * Template version compatibility matrix (W2 finalization).
 *
 * No existing assertion is relaxed: template-gallery.test.ts keeps its
 * SCHEMA_VERSION_UNSUPPORTED / base cases. This file ADDS a systematic
 * supported / unsupported / boundary matrix plus a cross-module alignment
 * check between the gallery gate and the registry schema version.
 */

const HASH = 'a'.repeat(64);

function candidate(overrides: Partial<GalleryCandidateInput> = {}): GalleryCandidateInput {
  return {
    id: '01J00000000000000000000002',
    tenant_id: '01J00000000000000000000003',
    name: 'W3 模板',
    slug: 'w3-template',
    schema_version: GALLERY_SCHEMA_VERSION,
    immutable_hash: HASH,
    has_template_body: true,
    hash_matches: true,
    ...overrides,
  };
}

describe('W2 template schema-version compatibility matrix', () => {
  it('supported version = gallery gate version exactly; lower and higher versions are rejected', () => {
    const supported = evaluateGalleryCandidate(candidate());
    expect(supported.eligible).toBe(true);
    expect(supported.code).toBeNull();
    expect(supported.publicPreview?.schema_version).toBe(GALLERY_SCHEMA_VERSION);

    const lower = evaluateGalleryCandidate(candidate({ schema_version: GALLERY_SCHEMA_VERSION - 1 }));
    const higher = evaluateGalleryCandidate(candidate({ schema_version: GALLERY_SCHEMA_VERSION + 1 }));
    for (const verdict of [lower, higher]) {
      expect(verdict.eligible).toBe(false);
      expect(verdict.code).toBe('SCHEMA_VERSION_UNSUPPORTED');
      expect(verdict.publicPreview).toBeNull();
    }
  });

  it('boundary versions (0, negative, non-integer, huge) fail closed as unsupported', () => {
    for (const v of [0, -1, 1.5, Number.MAX_SAFE_INTEGER, Number.NaN]) {
      const verdict = evaluateGalleryCandidate(candidate({ schema_version: v }));
      expect(verdict.eligible).toBe(false);
      expect(verdict.code).toBe('SCHEMA_VERSION_UNSUPPORTED');
      expect(verdict.publicPreview).toBeNull();
    }
  });

  it('version gate precedence: unsupported schema is rejected before body/hash checks', () => {
    const verdict = evaluateGalleryCandidate(
      candidate({ schema_version: GALLERY_SCHEMA_VERSION + 1, has_template_body: false, hash_matches: false }),
    );
    expect(verdict.code).toBe('SCHEMA_VERSION_UNSUPPORTED');
  });

  it('gallery gate version stays aligned with the registry schema version', () => {
    expect(GALLERY_SCHEMA_VERSION).toBe(1);
    expect(TEMPLATE_SCHEMA_VERSION).toBe(1);
    expect(BLOCK_SCHEMA_VERSION).toBeGreaterThanOrEqual(3);
    // The gallery gate version is a template-envelope version (1), independent
    // of the block schema generation (>=3); both are pinned so a drift in
    // either direction is caught here rather than at runtime.
    expect(GALLERY_SCHEMA_VERSION).toBe(TEMPLATE_SCHEMA_VERSION);
  });

  it('canonical template body hash is stable across key order for every supported version', () => {
    const bodyA = { version: 1, pages: [{ slug: 'home' }], theme: { brand: '#000' } };
    const bodyB = { theme: { brand: '#000' }, version: 1, pages: [{ slug: 'home' }] };
    expect(canonicalTemplateJson(bodyA)).toBe(canonicalTemplateJson(bodyB));
    expect(computeTemplateHash(bodyA)).toBe(computeTemplateHash(bodyB));
  });
});
