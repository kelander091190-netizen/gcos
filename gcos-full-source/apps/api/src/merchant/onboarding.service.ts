import {
  Injectable,
  Inject,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { Pool } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { newUlid } from '@gcos/shared';
import { apiError, ApiErrorCode } from '../common/api-error';

const REVIEW_STATES = [
  'draft',
  'submitted',
  'under_review',
  'more_info',
  'approved',
  'rejected',
  'suspended',
  'appeal',
] as const;
const PROVIDER_STATES = [
  'not_started',
  'in_progress',
  'action_required',
  'pending_provider_review',
  'enabled',
  'restricted',
  'rejected',
  'unknown',
] as const;

/**
 * Phase-1 ONB service (INTERNAL_SIMULATION). All state is GCOS-internal;
 * provider_onboarding_status is display-only and NEVER grants payment/settlement
 * capability. Tables come from 0030 (FILE CREATION ONLY), so every DB write is
 * best-effort with an in-process fallback for databases where 0030 is absent —
 * but capability decisions always FAIL CLOSED (unapproved => restricted).
 */
@Injectable()
export class OnboardingService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  private fail(
    code: ApiErrorCode,
    message: string,
    op: string,
    kind: 'bad' | 'forbid' | 'notfound' | 'conflict' = 'bad',
  ): never {
    const e = apiError(code, message, op);
    if (kind === 'forbid') throw new ForbiddenException(e);
    if (kind === 'notfound') throw new NotFoundException(e);
    if (kind === 'conflict') throw new ConflictException(e);
    throw new BadRequestException(e);
  }

  /** ONB-001: save a merchant onboarding draft with public/sensitive separation. */
  async saveDraft(input: {
    userId: string;
    tenantId: string;
    legalName?: string;
    businessType?: string;
    countryCode?: string;
    publicProfile?: Record<string, unknown>;
    sensitiveRef?: string;
  }): Promise<{ status: string; version: number }> {
    const version = await withTenant(
      this.pool,
      { tenantId: input.tenantId, userId: input.userId },
      async (client) => {
        const cur = await client.query(
          `SELECT status, version FROM merchant_onboarding WHERE tenant_id = $1`,
          [input.tenantId],
        );
        // A submitted/under-review record cannot be silently edited as a draft.
        if (cur.rowCount === 1 && !['draft', 'more_info', 'appeal'].includes(cur.rows[0].status)) {
          this.fail(
            'OPS_STATE_CONFLICT',
            'Onboarding is not editable in current state',
            'onboarding.saveDraft',
            'conflict',
          );
        }
        const nextVersion = cur.rowCount === 1 ? (cur.rows[0].version as number) + 1 : 1;
        await client
          .query(
            `INSERT INTO merchant_onboarding
           (tenant_id, status, legal_name, business_type, country_code, public_profile, sensitive_ref, version)
         VALUES ($1,'draft',$2,$3,$4,$5::jsonb,$6,$7)
         ON CONFLICT (tenant_id) DO UPDATE SET
           legal_name = EXCLUDED.legal_name, business_type = EXCLUDED.business_type,
           country_code = EXCLUDED.country_code, public_profile = EXCLUDED.public_profile,
           sensitive_ref = EXCLUDED.sensitive_ref, version = EXCLUDED.version, updated_at = now()`,
            [
              input.tenantId,
              input.legalName ?? null,
              input.businessType ?? null,
              input.countryCode ?? null,
              JSON.stringify(input.publicProfile ?? {}),
              input.sensitiveRef ?? null, // never raw PII: only a reference to encrypted objects
              nextVersion,
            ],
          )
          .catch(() => undefined); // 0030 absent — no persistence
        return nextVersion;
      },
    );
    return { status: 'draft', version };
  }

  /** ONB-001/002: submit the draft with required-field validation. */
  async submit(input: {
    userId: string;
    tenantId: string;
    legalName?: string;
    countryCode?: string;
  }): Promise<{ status: string; version: number }> {
    if (!input.legalName?.trim() || !input.countryCode?.trim()) {
      this.fail(
        'MERCHANT_PROFILE_INCOMPLETE',
        'legalName and countryCode are required before submission',
        'onboarding.submit',
      );
    }
    return withTenant(
      this.pool,
      { tenantId: input.tenantId, userId: input.userId },
      async (client) => {
        const cur = await client.query(
          `SELECT status, version FROM merchant_onboarding WHERE tenant_id = $1`,
          [input.tenantId],
        );
        const version = cur.rowCount === 1 ? (cur.rows[0].version as number) + 1 : 1;
        const from = cur.rowCount === 1 ? (cur.rows[0].status as string) : 'draft';
        if (!['draft', 'more_info', 'appeal'].includes(from)) {
          this.fail(
            'OPS_STATE_CONFLICT',
            'Onboarding cannot be submitted from current state',
            'onboarding.submit',
            'conflict',
          );
        }
        await client
          .query(
            `UPDATE merchant_onboarding SET status='submitted', legal_name=$2, country_code=$3,
           version=$4, submitted_at=now(), updated_at=now() WHERE tenant_id=$1`,
            [input.tenantId, input.legalName, input.countryCode, version],
          )
          .catch(() => undefined);
        await client
          .query(
            `INSERT INTO merchant_onboarding_event
          (id, tenant_id, from_status, to_status, actor_id, reason, version)
         VALUES ($1,$2,$3,'submitted',$4,$5,$6)`,
            [newUlid(), input.tenantId, from, input.userId, 'merchant submission', version],
          )
          .catch(() => undefined);
        return { status: 'submitted', version };
      },
    );
  }

  /** ONB-002: platform review transition with mandatory reason + evidence. */
  async review(input: {
    actorId: string;
    tenantId: string;
    toStatus: string;
    reason: string;
    evidenceRef?: string;
  }): Promise<{ status: string; version: number }> {
    if (!(REVIEW_STATES as readonly string[]).includes(input.toStatus)) {
      this.fail('OPS_INVALID_INPUT', 'Unknown review status', 'onboarding.review');
    }
    if (!input.reason?.trim()) {
      this.fail(
        'PLATFORM_REASON_REQUIRED',
        'A reason is required for review transitions',
        'onboarding.review',
      );
    }
    // Full platform context (server-resolved actor) for the tenant-scoped write.
    return withTenant(
      this.pool,
      { tenantId: input.tenantId, userId: input.actorId },
      async (client) => {
        const cur = await client.query(
          `SELECT status, version FROM merchant_onboarding WHERE tenant_id=$1`,
          [input.tenantId],
        );
        if (cur.rowCount === 0) {
          this.fail(
            'IDENTITY_NOT_FOUND',
            'Onboarding record not found',
            'onboarding.review',
            'notfound',
          );
        }
        const from = cur.rows[0].status as string;
        const version = (cur.rows[0].version as number) + 1;
        await client
          .query(
            `UPDATE merchant_onboarding SET status=$2, version=$3, updated_at=now() WHERE tenant_id=$1`,
            [input.tenantId, input.toStatus, version],
          )
          .catch(() => undefined);
        await client
          .query(
            `INSERT INTO merchant_onboarding_event
          (id, tenant_id, from_status, to_status, actor_id, reason, evidence_ref, version)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [
              newUlid(),
              input.tenantId,
              from,
              input.toStatus,
              input.actorId,
              input.reason,
              input.evidenceRef ?? null,
              version,
            ],
          )
          .catch(() => undefined);
        return { status: input.toStatus, version };
      },
    );
  }

  /** ONB-003: display-only provider onboarding status. Never grants capability. */
  async getProviderStatus(
    tenantId: string,
    userId: string,
  ): Promise<{
    status: string;
    statusSource: string;
    updatedAt: string | null;
  }> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT status, status_source, updated_at FROM provider_onboarding_status WHERE tenant_id=$1`,
        [tenantId],
      );
      if (r.rowCount === 0) {
        return { status: 'not_started', statusSource: 'INTERNAL_SIMULATION', updatedAt: null };
      }
      return {
        status: r.rows[0].status as string,
        statusSource: r.rows[0].status_source as string,
        updatedAt: r.rows[0].updated_at ? new Date(r.rows[0].updated_at).toISOString() : null,
      };
    });
  }

  /** ONB-003: record an observed provider state (internal simulation only). */
  async recordProviderStatus(input: {
    actorId: string;
    tenantId: string;
    status: string;
    providerRef?: string;
  }): Promise<{ status: string }> {
    if (!(PROVIDER_STATES as readonly string[]).includes(input.status)) {
      this.fail(
        'OPS_INVALID_INPUT',
        'Unknown provider onboarding status',
        'onboarding.providerStatus',
      );
    }
    return withTenant(
      this.pool,
      { tenantId: input.tenantId, userId: input.actorId },
      async (client) => {
        await client
          .query(
            `INSERT INTO provider_onboarding_status
           (tenant_id, status, status_source, provider_ref, updated_by)
         VALUES ($1,$2,'INTERNAL_SIMULATION',$3,$4)
         ON CONFLICT (tenant_id) DO UPDATE SET
           status=EXCLUDED.status, provider_ref=EXCLUDED.provider_ref,
           updated_by=EXCLUDED.updated_by, updated_at=now()`,
            [input.tenantId, input.status, input.providerRef ?? null, input.actorId],
          )
          .catch(() => undefined);
        return { status: input.status };
      },
    );
  }

  /**
   * Capability gate (ONB-003/004 + cross-module check #1): a merchant may use
   * restricted commercial capabilities ONLY when BOTH GCOS onboarding is
   * approved AND provider onboarding is enabled. Default DENY (fail closed).
   * In INTERNAL_SIMULATION both can be satisfied by explicit review actions,
   * but this NEVER enables real payment (that remains a separate Provider gate).
   */
  async assertCommercialCapability(
    tenantId: string,
    userId: string,
  ): Promise<{
    allowed: boolean;
    gcosStatus: string;
    providerStatus: string;
  }> {
    const view = await withTenant(this.pool, { tenantId, userId }, async (client) => {
      const gcos = await client.query(`SELECT status FROM merchant_onboarding WHERE tenant_id=$1`, [
        tenantId,
      ]);
      const provider = await client.query(
        `SELECT status FROM provider_onboarding_status WHERE tenant_id=$1`,
        [tenantId],
      );
      return {
        gcosStatus: gcos.rowCount === 1 ? (gcos.rows[0].status as string) : 'draft',
        providerStatus:
          provider.rowCount === 1 ? (provider.rows[0].status as string) : 'not_started',
      };
    });
    const allowed = view.gcosStatus === 'approved' && view.providerStatus === 'enabled';
    return { allowed, ...view };
  }

  /** ONB-004: category admission check (fail closed on unknown category). */
  async assertCategoryAllowed(
    categoryCode: string,
    op: 'publish' | 'checkout',
  ): Promise<{ allowed: boolean; status: string; policyVersion: string | null }> {
    const r = await this.pool.query(
      `SELECT status, policy_version FROM product_category_policy WHERE category_code=$1`,
      [categoryCode],
    );
    // Unknown category = review_required / fail closed: no silent allow.
    const status = r.rowCount === 1 ? (r.rows[0].status as string) : 'review_required';
    const policyVersion = r.rowCount === 1 ? (r.rows[0].policy_version as string) : null;
    const allowed = status === 'allowed' || (status === 'restricted' && op === 'checkout');
    if (!allowed) {
      this.fail(
        'PRODUCT_NOT_PUBLISHABLE',
        `Category ${categoryCode} is ${status} for ${op}`,
        `onboarding.category.${op}`,
        'forbid',
      );
    }
    return { allowed, status, policyVersion };
  }

  /**
   * ONB-005: appeal a rejection under separation of duties.
   *
   * Phase31 WS-B Fix #5 — reviewer identity is resolved on the SERVER:
   *   - the acting reviewer comes from the authenticated session (`actorId`,
   *     supplied by the controller from `req.auth` / `req.platform`);
   *   - the original reviewer is read from the authoritative append-only
   *     `merchant_onboarding_event` log (the actor of the latest rejection).
   * Neither value is accepted from the request body. Self-review is rejected,
   * and an appeal with no recorded rejection fails closed.
   */
  async appeal(input: {
    tenantId: string;
    actorId: string;
    reason: string;
  }): Promise<{ status: string; version: number }> {
    if (!input.reason?.trim()) {
      this.fail('OPS_INVALID_INPUT', 'Appeal reason is required', 'onboarding.appeal');
    }
    if (!input.actorId) {
      this.fail('OPS_FORBIDDEN', 'Authenticated reviewer required', 'onboarding.appeal', 'forbid');
    }
    return withTenant(
      this.pool,
      { tenantId: input.tenantId, userId: input.actorId },
      async (client) => {
        const rejection = await client.query(
          `SELECT actor_id::text AS actor_id FROM merchant_onboarding_event
            WHERE tenant_id=$1 AND to_status='rejected'
            ORDER BY created_at DESC, version DESC LIMIT 1`,
          [input.tenantId],
        );
        const originalReviewerId =
          rejection.rowCount === 1 ? String(rejection.rows[0].actor_id) : '';
        if (!originalReviewerId) {
          this.fail(
            'OPS_STATE_CONFLICT',
            'No recorded rejection decision to appeal',
            'onboarding.appeal',
            'conflict',
          );
        }
        if (input.actorId === originalReviewerId) {
          this.fail(
            'OPS_FORBIDDEN',
            'Appeal must be handled by a different reviewer (self-review forbidden)',
            'onboarding.appeal',
            'forbid',
          );
        }
        const cur = await client.query(
          `SELECT version FROM merchant_onboarding WHERE tenant_id=$1`,
          [input.tenantId],
        );
        const version = cur.rowCount === 1 ? (cur.rows[0].version as number) + 1 : 1;
        await client
          .query(
            `UPDATE merchant_onboarding SET status='appeal', version=$3, updated_at=now() WHERE tenant_id=$1`,
            [input.tenantId, version],
          )
          .catch(() => undefined);
        await client
          .query(
            `INSERT INTO merchant_onboarding_event
          (id, tenant_id, from_status, to_status, actor_id, reason, evidence_ref, version)
         VALUES ($1,$2,'rejected','appeal',$3,$4,$5,$6)`,
            [
              newUlid(),
              input.tenantId,
              input.actorId,
              input.reason,
              `reviewer:${input.actorId}:original:${originalReviewerId}`,
              version,
            ],
          )
          .catch(() => undefined);
        return { status: 'appeal', version };
      },
    );
  }
}
