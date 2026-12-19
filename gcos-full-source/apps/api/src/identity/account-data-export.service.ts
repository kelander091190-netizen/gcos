import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL, withAuthenticatedTenant } from '../db/database.module';
import { apiError } from '../common/api-error';
import { sha256Json } from './identity.types';

export const DATA_EXPORT_SIGNING_KEY_ENV = 'GCOS_DATA_EXPORT_SIGNING_KEY';
export const DATA_EXPORT_POLICY_VERSION = 'DSR-EXPORT-1';

/** Signing secret is required; fail closed when absent (never a hard-coded key). */
function signingKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  const raw = env[DATA_EXPORT_SIGNING_KEY_ENV];
  if (typeof raw !== 'string' || raw.length < 32) {
    throw new ForbiddenException(
      JSON.stringify(
        apiError(
          'NOT_SUPPORTED',
          'Signed data export is unavailable: signing key not configured',
          'data-export',
        ),
      ),
    );
  }
  return Buffer.from(raw, 'utf8');
}

function hmac(key: Buffer, payload: string): string {
  return createHmac('sha256', key).update(payload, 'utf8').digest('hex');
}

export interface SignedDataExport {
  export_id: string;
  tenant_id: string;
  subject_user_id: string;
  generated_at: string;
  policy_version: string;
  /** Deterministic digest over the canonical payload. */
  sha256: string;
  /** HMAC-SHA256 over `${export_id}.${sha256}`; verifiable offline. */
  signature: string;
  signature_algorithm: 'HMAC-SHA256';
  /** Full structured payload (identity + account + onboarding + lifecycle + audit). */
  payload: Record<string, unknown>;
  note: string;
}

/**
 * AUTH-008 / SEC-006 / TEN-007: ONE account-wide data-export implementation.
 *
 * Aggregates every data domain owned by the account under the authenticated
 * tenant's RLS context: identity (user, entities, persons, relationships,
 * cases, KYB, evidence metadata, review decisions), account (tenant,
 * membership, merchant profile), onboarding, lifecycle state and access audit.
 *
 * Security invariants:
 *  - OWNER only; tenant + user are derived from the server-side session.
 *  - No ciphertext, raw document bytes, password hash or token hash is ever
 *    included — only metadata and non-secret profile fields.
 *  - The payload is digest-addressed and HMAC-signed; the signature is
 *    verifiable with `verifyExportSignature()` without contacting the service.
 *  - Every export is appended to the identity access audit (append-only).
 *
 * This is the single implementation reused by the merchant DSR endpoint
 * (SEC-006/AUTH-008) and the signed-delivery path (TEN-007). No new table or
 * migration is introduced: all reads/writes target existing 0028/0032 tables.
 */
@Injectable()
export class AccountDataExportService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  private assertOwner(role: string): void {
    if (role !== 'MERCHANT_OWNER') {
      throw new ForbiddenException(
        JSON.stringify(apiError('LIFECYCLE_FORBIDDEN', 'Merchant owner role required', 'export')),
      );
    }
  }

  /** Verify a delivered export's signature without any DB access. */
  verifyExportSignature(exportId: string, sha256: string, signature: string, env = process.env): boolean {
    try {
      const expected = Buffer.from(hmac(signingKey(env), `${exportId}.${sha256}`), 'hex');
      const actual = Buffer.from(signature, 'hex');
      return expected.length === actual.length && timingSafeEqual(expected, actual);
    } catch {
      return false;
    }
  }

  async exportAccountData(
    tenantId: string,
    userId: string,
    role: string,
    _requestId: string,
    env = process.env,
  ): Promise<SignedDataExport> {
    this.assertOwner(role);
    const key = signingKey(env); // fail closed before any data is read
    const exportId = `dsrexp_${randomBytes(12).toString('hex')}`;
    const generatedAt = new Date().toISOString();

    const payload = await withAuthenticatedTenant(
      this.pool,
      { tenantId, userId },
      async (client: PoolClient) => {
        // Sensitive columns (password_hash, token hashes, ciphertext, sensitive_ref
        // raw values) are intentionally NOT selected.
        const [user, tenant, membership, profile, onboarding, entities, persons, relationships, cases, kyb, evidence, decisions, history, lifecycle, accessAudit] =
          await Promise.all([
            client.query(
              `SELECT id, email, email_verified_at, consent_tos_version, consent_privacy_version,
                      consent_language, created_at
                 FROM app_user WHERE id = $1 AND deleted_at IS NULL`,
              [userId],
            ),
            client.query(
              `SELECT id, name, status, created_at FROM tenant WHERE id = $1 AND deleted_at IS NULL`,
              [tenantId],
            ),
            client.query(
              `SELECT tenant_id, user_id, role, created_at FROM membership WHERE tenant_id = $1`,
              [tenantId],
            ),
            client.query(
              `SELECT tenant_id, display_name, contact_email, created_at, updated_at
                 FROM merchant_profile WHERE tenant_id = $1`,
              [tenantId],
            ),
            client.query(
              `SELECT status, legal_name, business_type, country_code, public_profile,
                      submitted_at, version, updated_at
                 FROM merchant_onboarding WHERE tenant_id = $1`,
              [tenantId],
            ),
            client.query(
              `SELECT id, subject_type, legal_name, country_code, registered_address, contact_email,
                      created_at, updated_at FROM identity_entity WHERE tenant_id = $1`,
              [tenantId],
            ),
            client.query(
              `SELECT id, display_name, nationality, masked_birth_date, external_subject_ref,
                      created_at, updated_at FROM identity_person WHERE tenant_id = $1`,
              [tenantId],
            ),
            client.query(
              `SELECT id, entity_id, person_id, role, scope, valid_from, valid_to, status, created_at
                 FROM identity_person_relationship WHERE tenant_id = $1`,
              [tenantId],
            ),
            client.query(
              `SELECT id, type, subject_type, subject_id, state, policy_version, created_at, updated_at
                 FROM identity_case WHERE tenant_id = $1`,
              [tenantId],
            ),
            client.query(
              `SELECT review_state, submission_count, last_submitted_at, last_submission_note,
                      last_evidence_sha256, created_at, updated_at
                 FROM identity_kyb_submission WHERE tenant_id = $1`,
              [tenantId],
            ),
            client.query(
              `SELECT id, case_id, document_type, object_ref, sha256, size_bytes, content_type, version,
                      created_at FROM identity_evidence WHERE tenant_id = $1`,
              [tenantId],
            ),
            client.query(
              `SELECT id, case_id, outcome, reason_code, actor_ref, policy_version, created_at
                 FROM identity_decision WHERE tenant_id = $1`,
              [tenantId],
            ),
            client.query(
              `SELECT id, case_id, action, from_state, to_state, actor_ref, reason_code, created_at
                 FROM identity_review_history WHERE tenant_id = $1`,
              [tenantId],
            ),
            client.query(
              `SELECT state, export_id, export_expires_at, legal_hold, retention_basis,
                      closure_requested_at, created_at, updated_at
                 FROM account_lifecycle WHERE tenant_id = $1 AND user_id = $2`,
              [tenantId, userId],
            ),
            client.query(
              `SELECT id, actor_ref, action, object_id, case_id, purpose, result, policy_version, created_at
                 FROM identity_access_audit WHERE tenant_id = $1 ORDER BY created_at ASC, id ASC`,
              [tenantId],
            ),
          ]);

        // Append the export itself to the audit trail inside the same tenant tx.
        await client.query(
          `INSERT INTO identity_access_audit
            (id, tenant_id, actor_ref, action, object_id, case_id, purpose, result, policy_version, created_at)
           VALUES ($1,$2,$3,'EXPORT',$4,NULL,$5,'REQUESTED',$6,now())`,
          [newUlid(), tenantId, userId, exportId, 'ACCOUNT_DSR_EXPORT', 1],
        );

        return {
          subject: { id: userId },
          account: {
            user: user.rows[0] ?? null,
            tenant: tenant.rows[0] ?? null,
            membership: membership.rows,
            merchant_profile: profile.rows,
          },
          onboarding: onboarding.rows[0] ?? null,
          identity: {
            entities: entities.rows,
            persons: persons.rows,
            relationships: relationships.rows,
            cases: cases.rows,
            kyb_submission: kyb.rows[0] ?? null,
            evidence_metadata: evidence.rows,
            decisions: decisions.rows,
            review_history: history.rows,
          },
          lifecycle: lifecycle.rows[0] ?? null,
          access_audit: accessAudit.rows,
        } satisfies Record<string, unknown>;
      },
    );

    const digest = sha256Json(payload);
    const signature = hmac(key, `${exportId}.${digest}`);
    return {
      export_id: exportId,
      tenant_id: tenantId,
      subject_user_id: userId,
      generated_at: generatedAt,
      policy_version: DATA_EXPORT_POLICY_VERSION,
      sha256: digest,
      signature,
      signature_algorithm: 'HMAC-SHA256',
      payload,
      note: 'Full account data export (identity + account + onboarding + lifecycle + audit). No ciphertext, password hash or token hash is ever included. Review state never derives payment capability.',
    };
  }
}
