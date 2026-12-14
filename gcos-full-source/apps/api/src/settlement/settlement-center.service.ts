import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { isUlid, newUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { apiError, ApiErrorCode } from '../common/api-error';
import { evaluateSettlementEligibility } from './settlement-eligibility.policy';
import {
  CreateSettlementApplicationInput,
  ObservationFactMode,
  SettlementApplicationView,
  SettlementCenterView,
  SettlementDomain,
  SettlementDomainStatus,
  SettlementEligibilityDecision,
  SettlementFactMode,
  SettlementPrincipal,
  SettlementSource,
  SettlementTimelineEntry,
} from './types';

type Row = Record<string, unknown>;

type SettlementErrorCode = 'SETTLEMENT_APPLICATION_NOT_SUPPORTED' | 'SETTLEMENT_NOT_ELIGIBLE';

function settlementError(code: SettlementErrorCode, message: string): ReturnType<typeof apiError> {
  return apiError(code as unknown as ApiErrorCode, message, 'unknown');
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function date(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function isVerificationCode(value: unknown): value is ObservationFactMode {
  return value === 'SIMULATED_MOCK_ONLY' || value === 'OBSERVATION_ONLY' || value === 'UNVERIFIED';
}

interface SettlementContext {
  readonly capabilityEnabled: boolean;
  readonly provider: {
    readonly payoutEligibilityStatus: string;
    readonly statusSource: string;
    readonly verifiedAt: string | null;
    readonly paymentActivationStatus: string;
  };
  readonly fulfillment: {
    readonly total: number;
    readonly fulfilled: number;
    readonly observedAt: string | null;
  };
  readonly refunds: { readonly active: number; readonly observedAt: string | null };
  readonly disputes: { readonly open: number; readonly observedAt: string | null };
  readonly observation: { readonly count: number; readonly observedAt: string | null };
  readonly applications: readonly SettlementApplicationView[];
}

/**
 * Phase 13 P0-B service. Every read runs in withTenant with a server-derived
 * principal. There is no Provider call, no money mutation, no transfer call
 * and no simulated success path: an application is only recorded after the
 * capability gate and the seven-domain policy both pass.
 */
@Injectable()
export class SettlementCenterService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async getCenter(principal: SettlementPrincipal): Promise<SettlementCenterView> {
    const context = await this.readContext(principal);
    const decision = evaluateSettlementEligibility({
      capabilityEnabled: context.capabilityEnabled,
      providerFunds: {
        payoutEligibilityStatus: context.provider.payoutEligibilityStatus,
        statusSource: context.provider.statusSource,
        verifiedAt: context.provider.verifiedAt,
      },
      fulfillment: {
        total: context.fulfillment.total,
        fulfilled: context.fulfillment.fulfilled,
      },
      refunds: { active: context.refunds.active },
      disputes: { open: context.disputes.open },
      observation: {
        count: context.observation.count,
        factMode: context.observation.count > 0 ? 'OBSERVATION_ONLY' : 'UNVERIFIED',
      },
    });
    return this.toView(context, decision);
  }

  async getApplications(
    principal: SettlementPrincipal,
  ): Promise<readonly SettlementApplicationView[]> {
    return withTenant(this.pool, this.assertPrincipal(principal), async (client) => {
      const r = await client.query(
        `SELECT application_id, order_no, status, fact_mode, created_at
           FROM public.settlement_application
          WHERE tenant_id = $1
          ORDER BY created_at DESC
          LIMIT 50`,
        [principal.tenantId],
      );
      return r.rows.map((row) => this.toApplication(row as Row));
    });
  }

  /**
   * Fail-closed application intake. No capability or verified Provider fact
   * means no application record is written and no money action is possible.
   */
  async createApplication(
    principal: SettlementPrincipal,
    input: CreateSettlementApplicationInput,
  ): Promise<SettlementApplicationView> {
    this.assertPrincipal(principal);
    if (!input?.orderNo || !input?.idempotencyKey) {
      throw new ForbiddenException(
        JSON.stringify(
          settlementError('SETTLEMENT_APPLICATION_NOT_SUPPORTED', 'Invalid application input'),
        ),
      );
    }
    const context = await this.readContext(principal);

    if (!context.capabilityEnabled) {
      await this.audit(principal, 'SETTLEMENT_APPLICATION_CREATE', 'DENIED').catch(() => undefined);
      throw new ForbiddenException(
        JSON.stringify(
          settlementError(
            'SETTLEMENT_APPLICATION_NOT_SUPPORTED',
            'Settlement capability is not enabled',
          ),
        ),
      );
    }

    const decision = evaluateSettlementEligibility({
      capabilityEnabled: context.capabilityEnabled,
      providerFunds: {
        payoutEligibilityStatus: context.provider.payoutEligibilityStatus,
        statusSource: context.provider.statusSource,
        verifiedAt: context.provider.verifiedAt,
      },
      fulfillment: {
        total: context.fulfillment.total,
        fulfilled: context.fulfillment.fulfilled,
      },
      refunds: { active: context.refunds.active },
      disputes: { open: context.disputes.open },
      observation: {
        count: context.observation.count,
        factMode: context.observation.count > 0 ? 'OBSERVATION_ONLY' : 'UNVERIFIED',
      },
    });

    if (!decision.eligible) {
      await this.audit(principal, 'SETTLEMENT_APPLICATION_CREATE', 'DENIED').catch(() => undefined);
      throw new ForbiddenException(
        JSON.stringify(
          settlementError(
            'SETTLEMENT_NOT_ELIGIBLE',
            `Settlement not eligible: ${decision.reasons.join(',')}`,
          ),
        ),
      );
    }

    await this.audit(principal, 'SETTLEMENT_APPLICATION_CREATE', 'ALLOWED');
    return withTenant(this.pool, this.assertPrincipal(principal), async (client) => {
      const applicationId = newUlid();
      const r = await client.query(
        `INSERT INTO public.settlement_application
           (application_id, tenant_id, order_no, reason, idempotency_key, status,
            fact_mode, requested_by)
         VALUES ($1,$2,$3,$4,$5,'REQUESTED',$6,$7)
         ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
         RETURNING application_id, order_no, status, fact_mode, created_at`,
        [
          applicationId,
          principal.tenantId,
          input.orderNo,
          input.reason,
          input.idempotencyKey,
          decision.factMode,
          principal.userId ?? principal.tenantId,
        ],
      );
      if ((r.rowCount ?? 0) > 0) return this.toApplication(r.rows[0] as Row);
      const existing = await client.query(
        `SELECT application_id, order_no, status, fact_mode, created_at
           FROM public.settlement_application
          WHERE tenant_id = $1 AND idempotency_key = $2`,
        [principal.tenantId, input.idempotencyKey],
      );
      return this.toApplication(existing.rows[0] as Row);
    });
  }

  private assertPrincipal(principal: SettlementPrincipal): { tenantId: string; userId?: string } {
    if (!principal || !isUlid(principal.tenantId)) {
      throw new ForbiddenException(
        JSON.stringify(
          settlementError('SETTLEMENT_APPLICATION_NOT_SUPPORTED', 'Tenant context required'),
        ),
      );
    }
    if (principal.userId !== undefined && !isUlid(principal.userId)) {
      throw new ForbiddenException(
        JSON.stringify(
          settlementError('SETTLEMENT_APPLICATION_NOT_SUPPORTED', 'User context invalid'),
        ),
      );
    }
    return { tenantId: principal.tenantId, userId: principal.userId };
  }

  private async readContext(principal: SettlementPrincipal): Promise<SettlementContext> {
    return withTenant(this.pool, this.assertPrincipal(principal), async (client) => {
      const [
        providerResult,
        fulfillmentResult,
        refundResult,
        disputeResult,
        observationResult,
        onboardingResult,
        providerOnboardingResult,
        applicationResult,
      ] = await Promise.all([
        client.query(
          `SELECT payout_eligibility_status, provider_status_source,
                  provider_last_verified_at, payment_activation_status
             FROM public.provider_merchant_account WHERE tenant_id = $1`,
          [principal.tenantId],
        ),
        client.query(
          `SELECT status, updated_at FROM public.order_fulfillment_bridge
            WHERE tenant_id = $1 ORDER BY updated_at DESC LIMIT 50`,
          [principal.tenantId],
        ),
        // P17-C: refund_request base table is DEFINER-only (0025/0026).
        client.query(
          `SELECT r.status::text AS status, r.updated_at::timestamptz AS updated_at
             FROM jsonb_to_recordset(public.gcos_refund_list_by_tenant($1)) AS r(
                    status text, updated_at timestamptz)
            ORDER BY r.updated_at DESC LIMIT 50`,
          [principal.tenantId],
        ),
        client.query(
          `SELECT status, updated_at FROM public.ops_dispute
            WHERE tenant_id = $1 ORDER BY updated_at DESC LIMIT 50`,
          [principal.tenantId],
        ),
        // P17-C: gcos_app has no base-table privilege on financial_observation.
        // The tenant-checked DEFINER reader preserves RLS and observation-only
        // facts; never widen table grants for a display path.
        client.query(
          `SELECT o.observation_id, o.observed_at
             FROM jsonb_to_recordset(public.gcos_financial_observation_list_by_tenant($1)) AS o(
                    observation_id text, observed_at timestamptz)
            ORDER BY o.observed_at DESC LIMIT 50`,
          [principal.tenantId],
        ),
        client.query(`SELECT status FROM public.merchant_onboarding WHERE tenant_id = $1`, [
          principal.tenantId,
        ]),
        client.query(`SELECT status FROM public.provider_onboarding_status WHERE tenant_id = $1`, [
          principal.tenantId,
        ]),
        client.query(
          `SELECT application_id, order_no, status, fact_mode, created_at
             FROM public.settlement_application
            WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 50`,
          [principal.tenantId],
        ),
      ]);

      const providerRow = providerResult.rows[0] as Row | undefined;
      const gcosStatus = text(onboardingResult.rows[0]?.status, 'draft');
      const providerStatus = text(providerOnboardingResult.rows[0]?.status, 'not_started');
      const paymentActivationStatus = text(
        providerRow?.payment_activation_status,
        'NOT_CONFIGURED',
      );
      const fulfillmentRows = fulfillmentResult.rows as Row[];
      const refundRows = refundResult.rows as Row[];
      const disputeRows = disputeResult.rows as Row[];
      const activeRefundStates = new Set([
        'REQUESTED',
        'UNDER_REVIEW',
        'APPROVED',
        'PROCESSING',
        'UNKNOWN',
      ]);
      const openDisputeStates = new Set([
        'OPEN',
        'EVIDENCE_REQUESTED',
        'RESPONDED',
        'UNDER_REVIEW',
        'REOPENED',
      ]);

      return {
        capabilityEnabled:
          gcosStatus === 'approved' &&
          providerStatus === 'enabled' &&
          paymentActivationStatus === 'ENABLED',
        provider: {
          payoutEligibilityStatus: text(providerRow?.payout_eligibility_status, 'NOT_CONFIGURED'),
          statusSource: text(providerRow?.provider_status_source, 'UNVERIFIED'),
          verifiedAt: date(providerRow?.provider_last_verified_at),
          paymentActivationStatus,
        },
        fulfillment: {
          total: fulfillmentRows.length,
          fulfilled: fulfillmentRows.filter((row) => text(row.status) === 'fulfilled').length,
          observedAt: date(fulfillmentRows[0]?.updated_at),
        },
        refunds: {
          active: refundRows.filter((row) => activeRefundStates.has(text(row.status))).length,
          observedAt: date(refundRows[0]?.updated_at),
        },
        disputes: {
          open: disputeRows.filter((row) => openDisputeStates.has(text(row.status))).length,
          observedAt: date(disputeRows[0]?.updated_at),
        },
        observation: {
          count: observationResult.rowCount ?? 0,
          observedAt: date(observationResult.rows[0]?.observed_at),
        },
        applications: applicationResult.rows.map((row) => this.toApplication(row as Row)),
      };
    });
  }

  private toApplication(row: Row): SettlementApplicationView {
    const factMode = isVerificationCode(row.fact_mode) ? row.fact_mode : 'UNVERIFIED';
    const status = text(row.status, 'REQUESTED');
    return {
      application_id: text(row.application_id),
      order_no: text(row.order_no),
      status: status === 'REJECTED' || status === 'CANCELLED' ? status : 'REQUESTED',
      fact_mode: this.toSettlementFactMode(factMode),
      requested_at: date(row.created_at) ?? new Date(0).toISOString(),
    };
  }

  private toSettlementFactMode(mode: ObservationFactMode): SettlementFactMode {
    if (mode === 'OBSERVATION_ONLY') return 'OBSERVATION_ONLY';
    if (mode === 'SIMULATED_MOCK_ONLY') return 'MOCK';
    return 'UNVERIFIED';
  }

  private toView(
    context: SettlementContext,
    decision: SettlementEligibilityDecision,
  ): SettlementCenterView {
    const providerStatus = this.providerStatusValue(context);
    const fulfillmentStatus =
      context.fulfillment.total === 0
        ? 'NONE'
        : context.fulfillment.fulfilled === context.fulfillment.total
          ? 'FULFILLED'
          : 'INCOMPLETE';
    const disputeStatus = context.disputes.open > 0 ? 'OPEN' : 'NONE';
    const observationStatus = context.observation.count > 0 ? 'OBSERVED_ONLY' : 'NONE';
    const latestApplication: SettlementApplicationView | undefined = context.applications[0];
    const requestStatus: SettlementApplicationView['status'] | 'NONE' =
      latestApplication?.status ?? 'NONE';

    const providerFundsStatus: SettlementDomainStatus = {
      status: providerStatus,
      description:
        providerStatus === 'VERIFIED'
          ? 'Provider 资金事实已确认；该事实仍属于外部资金状态，不由 GCOS 托管。'
          : 'Provider 资金事实尚未确认；结算申请保持关闭。',
      source: 'public.provider_merchant_account',
      observed_at: context.provider.verifiedAt,
    };
    const fulfillmentDomain: SettlementDomainStatus = {
      status: fulfillmentStatus,
      description:
        fulfillmentStatus === 'FULFILLED'
          ? '订单履约记录已全部完成。'
          : '履约记录缺失或尚未全部完成。',
      source: 'public.order_fulfillment_bridge',
      observed_at: context.fulfillment.observedAt,
    };
    const disputeDomain: SettlementDomainStatus = {
      status: disputeStatus,
      description: disputeStatus === 'OPEN' ? '存在未关闭争议。' : '未发现未关闭争议。',
      source: 'public.ops_dispute',
      observed_at: context.disputes.observedAt,
    };
    const observationDomain: SettlementDomainStatus = {
      status: observationStatus,
      description:
        observationStatus === 'OBSERVED_ONLY'
          ? '仅存在观察性财务记录，不构成资金事实。'
          : '尚未形成观察性财务记录。',
      source: 'public.financial_observation',
      observed_at: context.observation.observedAt,
    };
    const eligibilityDomain: SettlementCenterView['settlement_eligibility'] = {
      status: decision.eligible ? 'ELIGIBLE' : 'NOT_ELIGIBLE',
      description: decision.eligible
        ? '七域事实齐备；申请仍需通过服务端能力闸门。'
        : '存在未消除的不满足项；不得提交或执行任何资金动作。',
      source: 'settlement-eligibility.policy',
      observed_at: null,
      eligible: decision.eligible,
      reasons: decision.reasons,
    };
    const requestDomain: SettlementCenterView['settlement_request_status'] = {
      status: requestStatus,
      description:
        context.applications.length === 0
          ? '尚无结算申请记录。'
          : '申请仅为审核请求；不代表资金已支付或已完成。',
      source: 'public.settlement_application',
      observed_at: latestApplication?.requested_at ?? null,
      application_count: context.applications.length,
    };
    const payoutDomain: SettlementDomainStatus = {
      status: 'NOT_SUPPORTED',
      description: '当前未接入 Provider 资金执行；本模块不产生任何资金动作。',
      source: 'phase13-policy',
      observed_at: null,
    };

    const sources = this.buildSources({
      providerFundsStatus,
      fulfillmentDomain,
      disputeDomain,
      observationDomain,
      eligibilityDomain,
      requestDomain,
      payoutDomain,
      context,
    });
    const timeline = this.buildTimeline(context, requestDomain);

    return {
      provider_funds_status: providerFundsStatus,
      fulfillment_status: fulfillmentDomain,
      dispute_status: disputeDomain,
      observation_status: observationDomain,
      settlement_eligibility: eligibilityDomain,
      settlement_request_status: requestDomain,
      payout_status: payoutDomain,
      sources,
      timeline,
      ineligible_reasons: decision.reasons,
      fact_mode: decision.factMode,
    };
  }

  private providerStatusValue(context: SettlementContext): string {
    const verified =
      context.provider.payoutEligibilityStatus === 'ELIGIBLE' &&
      context.provider.statusSource === 'VERIFIED' &&
      context.provider.verifiedAt !== null;
    if (verified) return 'VERIFIED';
    if (context.provider.payoutEligibilityStatus === 'NOT_CONFIGURED') return 'NOT_CONFIGURED';
    return 'NOT_VERIFIED';
  }

  private buildSources(input: {
    readonly providerFundsStatus: SettlementDomainStatus;
    readonly fulfillmentDomain: SettlementDomainStatus;
    readonly disputeDomain: SettlementDomainStatus;
    readonly observationDomain: SettlementDomainStatus;
    readonly eligibilityDomain: SettlementDomainStatus;
    readonly requestDomain: SettlementCenterView['settlement_request_status'];
    readonly payoutDomain: SettlementDomainStatus;
    readonly context: SettlementContext;
  }): readonly SettlementSource[] {
    const source = (
      domain: SettlementDomain,
      table: string,
      note: string,
      observedAt: string | null,
    ): SettlementSource => ({ domain, table, note, observed_at: observedAt });
    return [
      source(
        'provider_funds_status',
        input.providerFundsStatus.source,
        input.providerFundsStatus.description,
        input.providerFundsStatus.observed_at,
      ),
      source(
        'fulfillment_status',
        input.fulfillmentDomain.source,
        input.fulfillmentDomain.description,
        input.fulfillmentDomain.observed_at,
      ),
      source(
        'dispute_status',
        input.disputeDomain.source,
        input.disputeDomain.description,
        input.disputeDomain.observed_at,
      ),
      source(
        'observation_status',
        input.observationDomain.source,
        input.observationDomain.description,
        input.observationDomain.observed_at,
      ),
      source(
        'settlement_eligibility',
        input.eligibilityDomain.source,
        input.eligibilityDomain.description,
        input.eligibilityDomain.observed_at,
      ),
      source(
        'settlement_request_status',
        input.requestDomain.source,
        input.requestDomain.description,
        input.requestDomain.observed_at,
      ),
      source(
        'payout_status',
        input.payoutDomain.source,
        input.payoutDomain.description,
        input.payoutDomain.observed_at,
      ),
    ];
  }

  private buildTimeline(
    context: SettlementContext,
    requestDomain: SettlementCenterView['settlement_request_status'],
  ): readonly SettlementTimelineEntry[] {
    const entries: SettlementTimelineEntry[] = [];
    const push = (
      at: string | null,
      domain: SettlementDomain,
      event: string,
      detail: string,
    ): void => {
      if (at) entries.push({ at, domain, event, detail });
    };
    push(
      context.provider.verifiedAt,
      'provider_funds_status',
      'PROVIDER_FACT_OBSERVED',
      context.provider.statusSource,
    );
    push(
      context.fulfillment.observedAt,
      'fulfillment_status',
      'FULFILLMENT_OBSERVED',
      `${context.fulfillment.fulfilled}/${context.fulfillment.total}`,
    );
    push(
      context.disputes.observedAt,
      'dispute_status',
      'DISPUTE_OBSERVED',
      `open=${context.disputes.open}`,
    );
    push(
      context.observation.observedAt,
      'observation_status',
      'FINANCIAL_OBSERVATION_RECORDED',
      `count=${context.observation.count}`,
    );
    push(
      requestDomain.observed_at,
      'settlement_request_status',
      'APPLICATION_RECORDED',
      requestDomain.status,
    );
    return entries.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  }

  private async audit(
    principal: SettlementPrincipal,
    action: string,
    result: 'ALLOWED' | 'DENIED',
  ): Promise<void> {
    await withTenant(this.pool, this.assertPrincipal(principal), async (client) => {
      await client.query(
        `INSERT INTO public.merchant_permission_audit
           (id, tenant_id, actor_id, actor_role, action, result, request_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          newUlid(),
          principal.tenantId,
          principal.userId ?? principal.tenantId,
          'MERCHANT_OWNER',
          action,
          result,
          'settlement',
        ],
      );
    });
  }
}
