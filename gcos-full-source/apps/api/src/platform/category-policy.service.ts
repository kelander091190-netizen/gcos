import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { apiError } from '../common/api-error';
import { hashToken } from '../auth/crypto';

export type CategoryStatus =
  | 'allowed'
  | 'restricted'
  | 'review_required'
  | 'prohibited';

export interface CategoryPolicyView {
  category_code: string;
  status: CategoryStatus;
  policy_version: string;
  reason: string | null;
  updated_at: string;
}

/** Authoritative defaults. Initialization is idempotent and never rewrites existing rows. */
export const DEFAULT_CATEGORY_POLICIES: ReadonlyArray<{
  code: string;
  status: CategoryStatus;
  version: string;
  reason: string;
}> = [
  { code: 'digital', status: 'allowed', version: 'P26-DEFAULT-1', reason: 'Digital goods admission' },
  { code: 'design_service', status: 'allowed', version: 'P26-DEFAULT-1', reason: 'Digital service admission' },
  { code: 'physical', status: 'review_required', version: 'P26-DEFAULT-1', reason: 'Not admitted without review' },
  { code: 'restricted', status: 'restricted', version: 'P26-DEFAULT-1', reason: 'Existing listings only' },
  { code: 'prohibited', status: 'prohibited', version: 'P26-DEFAULT-1', reason: 'Never admitted' },
];

@Injectable()
export class CategoryPolicyAdminService implements OnModuleInit {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async onModuleInit(): Promise<void> {
    await this.ensureDefaults();
  }

  /** Safe on a fresh DB and on every restart; never overwrites platform edits. */
  async ensureDefaults(): Promise<number> {
    let inserted = 0;
    for (const p of DEFAULT_CATEGORY_POLICIES) {
      const r = await this.pool.query(
        `INSERT INTO public.product_category_policy
           (category_code, status, policy_version, reason, updated_by, updated_at)
         VALUES ($1,$2,$3,$4,$5,now())
         ON CONFLICT (category_code) DO NOTHING`,
        [p.code, p.status, p.version, p.reason, '00000000000000000000000000'],
      );
      inserted += r.rowCount ?? 0;
    }
    return inserted;
  }

  async list(): Promise<CategoryPolicyView[]> {
    const r = await this.pool.query(
      `SELECT category_code,status,policy_version,reason,updated_at::text
         FROM public.product_category_policy ORDER BY category_code`,
    );
    return r.rows as CategoryPolicyView[];
  }

  async get(code: string): Promise<CategoryPolicyView> {
    const r = await this.pool.query(
      `SELECT category_code,status,policy_version,reason,updated_at::text
         FROM public.product_category_policy WHERE category_code=$1`,
      [code],
    );
    if ((r.rowCount ?? 0) === 0) {
      throw new NotFoundException(
        JSON.stringify(apiError('NOT_FOUND', 'Category policy not found', code)),
      );
    }
    return r.rows[0] as CategoryPolicyView;
  }

  /**
   * Writes only through the proposed audited DEFINER function. If the function
   * is not installed, fail closed; never direct-UPDATE the policy table.
   */
  async update(
    code: string,
    status: CategoryStatus,
    policyVersion: string,
    reason: string,
    sessionCookie: string,
  ): Promise<CategoryPolicyView> {
    if (
      !['allowed', 'restricted', 'review_required', 'prohibited'].includes(status) ||
      policyVersion.trim().length === 0 ||
      reason.trim().length < 4
    ) {
      throw new BadRequestException(
        JSON.stringify(apiError('VALIDATION_ERROR', 'Invalid category policy input', 'update')),
      );
    }
    const fn = await this.pool.query(
      `SELECT to_regprocedure('public.gcos_category_policy_set(text,text,text,text)') AS fn`,
    );
    if (!fn.rows[0]?.fn) {
      throw new ForbiddenException(
        JSON.stringify(
          apiError(
            'PLATFORM_FORBIDDEN',
            'Audited category policy writer is not installed',
            'update',
          ),
        ),
      );
    }
    await this.pool.query(
      `SELECT public.gcos_category_policy_set($1,$2,$3,$4)`,
      [code, status, policyVersion, hashToken(sessionCookie)],
    );
    return this.get(code);
  }
}
