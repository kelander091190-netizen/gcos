import { Injectable, Inject, Optional } from '@nestjs/common';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { apiError, ApiErrorCode } from '../common/api-error';
import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';

export const RESTRICTED_POLICY_OPTIONS = 'RESTRICTED_POLICY_OPTIONS';

export type CategoryOperation = 'publish' | 'public' | 'quote' | 'checkout' | 'fulfill';

export type CategoryStatus = 'allowed' | 'restricted' | 'review_required' | 'prohibited';

export interface RestrictedPolicyContext {
  /** Server-derived payment confirmation timestamp for an already paid order. */
  readonly paidAt?: string | null;
  /** Policy version captured on the order at payment time. */
  readonly policyVersionAtOrder?: string | null;
}

/** Fail-closed result of a category admission check (ONB-004 / Phase 6 D-7). */
export interface CategoryAdmission {
  readonly category: string | null;
  readonly status: CategoryStatus;
  readonly policyVersion: string | null;
  readonly decisionId: 'D-7';
  readonly restrictedAllowed: boolean;
  readonly reviewBy: string | null;
  readonly killSwitch: boolean;
}

export interface RestrictedPolicyOptions {
  readonly reviewBy?: string | null;
  readonly killSwitch?: boolean;
}

export function restrictedPolicyOptionsFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): RestrictedPolicyOptions {
  const rawReviewBy = (env.RESTRICTED_REVIEW_BY ?? '').trim();
  const reviewBy = /^\d{4}-\d{2}-\d{2}$/.test(rawReviewBy) ? rawReviewBy : null;
  if (rawReviewBy && !reviewBy) throw new Error('RESTRICTED_REVIEW_BY_INVALID');
  const rawKill = (env.RESTRICTED_KILL_SWITCH ?? '0').trim();
  if (!['0', '1'].includes(rawKill)) throw new Error('RESTRICTED_KILL_SWITCH_INVALID');
  return { reviewBy, killSwitch: rawKill === '1' };
}

/**
 * ONB-004 category admission gate.
 *
 * Phase 6 D-7 policy (founder-approved recommendation):
 *  - restricted: no new publish; existing listings may display/transact only
 *    while not past the configured review deadline and not killed.
 *  - paid orders with a captured policy version are never cancelled by a
 *    later category policy change; `fulfill` uses the historical context.
 *  - unknown/missing/unavailable policies always fail closed.
 */
@Injectable()
export class CategoryPolicyService {
  private readonly options: RestrictedPolicyOptions;

  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    @Optional() @Inject(RESTRICTED_POLICY_OPTIONS) options?: RestrictedPolicyOptions,
  ) {
    this.options = options ?? restrictedPolicyOptionsFromEnv();
  }

  private deny(code: ApiErrorCode, message: string, op: string): never {
    throw new ForbiddenException(apiError(code, message, op));
  }

  private restrictedStillAllowed(): boolean {
    if (this.options.killSwitch) return false;
    if (!this.options.reviewBy) return true;
    const deadline = new Date(`${this.options.reviewBy}T23:59:59.999Z`).getTime();
    return Number.isFinite(deadline) && Date.now() <= deadline;
  }

  async check(
    category: string | null | undefined,
    op: CategoryOperation,
    requestId: string,
    context: RestrictedPolicyContext = {},
  ): Promise<CategoryAdmission> {
    const normalized = typeof category === 'string' ? category.trim().toLowerCase() : '';
    if (!normalized) {
      this.deny(
        'PRODUCT_NOT_PUBLISHABLE',
        'Product category is missing; admission check failed closed',
        requestId,
      );
    }

    let status: string;
    let policyVersion: string | null;
    try {
      const r = await this.pool.query(
        `SELECT status, policy_version FROM product_category_policy WHERE category_code = $1`,
        [normalized],
      );
      if ((r.rowCount ?? 0) === 0) {
        this.deny(
          'PRODUCT_NOT_PUBLISHABLE',
          `Category '${normalized}' has no admission policy`,
          requestId,
        );
      }
      status = r.rows[0].status as string;
      policyVersion = (r.rows[0].policy_version as string | null) ?? null;
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      throw new ServiceUnavailableException(
        apiError(
          'IDENTITY_STORAGE_UNAVAILABLE',
          'Category policy service unavailable; admission denied',
          requestId,
        ),
      );
    }

    if (!['allowed', 'restricted', 'review_required', 'prohibited'].includes(status)) {
      this.deny(
        'PRODUCT_NOT_PUBLISHABLE',
        `Category '${normalized}' has invalid policy status`,
        requestId,
      );
    }

    // Historical fulfillment: a paid order with its captured policy version is
    // never retroactively blocked by a later category policy change.
    if (
      op === 'fulfill' &&
      context.paidAt &&
      context.policyVersionAtOrder &&
      !Number.isNaN(new Date(context.paidAt).getTime())
    ) {
      return {
        category: normalized,
        status: status as CategoryStatus,
        policyVersion,
        decisionId: 'D-7',
        restrictedAllowed: true,
        reviewBy: this.options.reviewBy ?? null,
        killSwitch: this.options.killSwitch ?? false,
      };
    }

    const restrictedAllowed = this.restrictedStillAllowed();
    const allowed =
      status === 'allowed' ||
      (status === 'restricted' &&
        restrictedAllowed &&
        (op === 'public' || op === 'quote' || op === 'checkout'));

    if (!allowed) {
      this.deny(
        'PRODUCT_NOT_PUBLISHABLE',
        `Category '${normalized}' (${status}) is not admitted for ${op}`,
        requestId,
      );
    }

    return {
      category: normalized,
      status: status as CategoryStatus,
      policyVersion,
      decisionId: 'D-7',
      restrictedAllowed,
      reviewBy: this.options.reviewBy ?? null,
      killSwitch: this.options.killSwitch ?? false,
    };
  }
}
