/**
 * Phase 21B+22 Workstream E — W3 template gallery curation policy (pure domain).
 *
 * The tenant template registry (website_template) is authoritative and private
 * to its tenant. A curated gallery entry is an OPTIONAL, explicitly-approved
 * projection used only for discovery previews; applying a gallery template
 * still goes through TemplateService.importTemplate() under the importing
 * tenant's RLS and hash verification. This module decides whether a registry
 * row is ELIGIBLE to be curated. It performs no I/O, no publish action and
 * never exposes another tenant's unpublished draft.
 */

export const GALLERY_SCHEMA_VERSION = 1;

export interface GalleryCandidateInput {
  readonly id: string;
  readonly tenant_id: string;
  readonly name: string;
  readonly slug: string;
  readonly schema_version: number;
  readonly immutable_hash: string;
  readonly has_template_body: boolean;
  readonly hash_matches: boolean;
}

export type GalleryRejectCode =
  'HASH_MISMATCH' | 'NO_TEMPLATE_BODY' | 'SCHEMA_VERSION_UNSUPPORTED' | 'INVALID_METADATA';

export interface GalleryCurationVerdict {
  readonly eligible: boolean;
  readonly code: GalleryRejectCode | null;
  readonly reason: string;
  /** Public-safe projection keys only; never includes tenant_id or raw body. */
  readonly publicPreview: {
    readonly id: string;
    readonly name: string;
    readonly slug: string;
    readonly schema_version: number;
  } | null;
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HASH_RE = /^[a-f0-9]{64}$/;

/**
 * Evaluate a registry row for gallery curation. All checks fail closed: an
 * invalid hash, missing body, unsupported schema or forged metadata is rejected
 * and produces NO public preview.
 */
export function evaluateGalleryCandidate(input: GalleryCandidateInput): GalleryCurationVerdict {
  const reject = (code: GalleryRejectCode, reason: string): GalleryCurationVerdict => ({
    eligible: false,
    code,
    reason,
    publicPreview: null,
  });

  if (
    !input ||
    typeof input.id !== 'string' ||
    input.id.length === 0 ||
    typeof input.name !== 'string' ||
    input.name.trim().length === 0 ||
    typeof input.slug !== 'string' ||
    input.slug.length < 3 ||
    input.slug.length > 40 ||
    !SLUG_RE.test(input.slug) ||
    typeof input.tenant_id !== 'string' ||
    input.tenant_id.length === 0
  ) {
    return reject('INVALID_METADATA', 'Invalid template metadata');
  }
  if (!HASH_RE.test(String(input.immutable_hash ?? ''))) {
    return reject('HASH_MISMATCH', 'Invalid immutable hash format');
  }
  if (input.schema_version !== GALLERY_SCHEMA_VERSION) {
    return reject('SCHEMA_VERSION_UNSUPPORTED', 'Unsupported template schema version');
  }
  if (!input.has_template_body) {
    return reject('NO_TEMPLATE_BODY', 'Template body is not available for preview');
  }
  if (input.hash_matches !== true) {
    return reject('HASH_MISMATCH', 'Template hash verification failed');
  }

  return {
    eligible: true,
    code: null,
    reason: 'Curatable: verified, supported schema, public-safe metadata',
    publicPreview: {
      id: input.id,
      name: input.name,
      slug: input.slug,
      schema_version: input.schema_version,
    },
  };
}
