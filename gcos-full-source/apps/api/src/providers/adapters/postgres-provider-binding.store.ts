import { Inject, Injectable } from '@nestjs/common';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../../db/database.module';
import type {
  ActivateBindingInput,
  InsertTransactionBindingInput,
  InsertWebhookEventInput,
  ProviderBindingStore,
  UpsertMerchantAccountInput,
} from '../provider-binding.store';
import type { MerchantProviderAccountView, ProviderBindingView } from '../provider.types';

/**
 * Phase 11 postgres store. Not enabled by default: cutover requires explicit
 * authorization. Writes are tenant-scoped with SET LOCAL via withTenant, and
 * webhook event + internal outbox intent commit in the SAME transaction.
 */
@Injectable()
export class PostgresProviderBindingStore implements ProviderBindingStore {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async upsertMerchantAccount(
    input: UpsertMerchantAccountInput,
  ): Promise<MerchantProviderAccountView> {
    return withTenant(
      this.pool,
      { tenantId: input.tenantId, userId: input.actorId },
      async (client) => {
        const r = await client.query(
          `INSERT INTO public.provider_merchant_account
           (tenant_id, provider_id, provider_account_id, gcos_merchant_id, legal_entity_type,
            country_code, onboarding_status, verification_status, payment_activation_status,
            payout_eligibility_status, restricted_capability, provider_last_verified_at,
            provider_status_source, status_reason, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,now())
         ON CONFLICT (tenant_id) DO UPDATE SET
           provider_id=EXCLUDED.provider_id,
           provider_account_id=EXCLUDED.provider_account_id,
           gcos_merchant_id=EXCLUDED.gcos_merchant_id,
           legal_entity_type=EXCLUDED.legal_entity_type,
           country_code=EXCLUDED.country_code,
           onboarding_status=EXCLUDED.onboarding_status,
           verification_status=EXCLUDED.verification_status,
           payment_activation_status=EXCLUDED.payment_activation_status,
           payout_eligibility_status=EXCLUDED.payout_eligibility_status,
           restricted_capability=EXCLUDED.restricted_capability,
           provider_last_verified_at=EXCLUDED.provider_last_verified_at,
           provider_status_source=EXCLUDED.provider_status_source,
           status_reason=EXCLUDED.status_reason,
           updated_at=now()
         RETURNING *`,
          [
            input.tenantId,
            input.providerId,
            input.providerAccountId,
            input.gcosMerchantId,
            input.legalEntityType,
            input.countryCode,
            input.onboardingStatus ?? 'NOT_STARTED',
            input.verificationStatus ?? 'UNKNOWN',
            input.paymentActivationStatus ?? 'NOT_CONFIGURED',
            input.payoutEligibilityStatus ?? 'NOT_CONFIGURED',
            input.restrictedCapability ?? null,
            input.providerLastVerifiedAt ?? null,
            input.providerStatusSource ?? 'UNVERIFIED',
            input.statusReason ?? null,
          ],
        );
        return this.mapAccount(r.rows[0]);
      },
    );
  }

  async getMerchantAccount(tenantId: string): Promise<MerchantProviderAccountView | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const r = await client.query(
        `SELECT * FROM public.provider_merchant_account WHERE tenant_id=$1`,
        [tenantId],
      );
      return r.rowCount === 1 ? this.mapAccount(r.rows[0]) : null;
    });
  }

  async activateBinding(input: ActivateBindingInput): Promise<ProviderBindingView> {
    return withTenant(
      this.pool,
      { tenantId: input.tenantId, userId: input.actorId },
      async (client) => {
        await client.query(
          `UPDATE public.merchant_provider_binding
            SET status='RETIRED', updated_at=now()
          WHERE tenant_id=$1 AND status='ACTIVE'`,
          [input.tenantId],
        );
        const bindingId = newUlid();
        const r = await client.query(
          `INSERT INTO public.merchant_provider_binding
           (binding_id, tenant_id, gcos_merchant_id, provider_id, provider_account_id,
            status, environment, effective_at, approved_by, evidence_sha256)
         VALUES ($1,$2,$3,$4,$5,'ACTIVE',$6,now(),$7,$8)
         RETURNING *`,
          [
            bindingId,
            input.tenantId,
            input.gcosMerchantId,
            input.providerId,
            input.providerAccountId,
            input.environment,
            input.actorId,
            input.evidenceSha256,
          ],
        );
        return this.mapBinding(r.rows[0]);
      },
    );
  }

  async getActiveBinding(tenantId: string): Promise<ProviderBindingView | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const r = await client.query(
        `SELECT * FROM public.merchant_provider_binding
          WHERE tenant_id=$1 AND status='ACTIVE' LIMIT 1`,
        [tenantId],
      );
      return r.rowCount === 1 ? this.mapBinding(r.rows[0]) : null;
    });
  }

  async resolveTenantByProviderAccount(
    providerId: string,
    providerAccountId: string,
  ): Promise<string | null> {
    const r = await this.pool.query(
      `SELECT public.gcos_provider_account_tenant($1,$2) AS tenant_id`,
      [providerId, providerAccountId],
    );
    return (r.rows[0]?.tenant_id as string | null) ?? null;
  }

  async insertTransactionBinding(
    input: InsertTransactionBindingInput,
  ): Promise<{ bindingId: string }> {
    return withTenant(this.pool, { tenantId: input.tenantId }, async (client) => {
      const id = newUlid();
      const r = await client.query(
        `INSERT INTO public.provider_transaction_binding
           (id, tenant_id, order_id, payment_intent_id, binding_id, provider_id,
            provider_account_id, provider_payment_reference)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT DO NOTHING RETURNING id`,
        [
          id,
          input.tenantId,
          input.orderId ?? null,
          input.paymentIntentId ?? null,
          input.bindingId,
          input.providerId,
          input.providerAccountId,
          input.providerPaymentReference ?? null,
        ],
      );
      if (r.rowCount !== 1) throw new Error('PROVIDER_TRANSACTION_BINDING_DUPLICATE');
      return { bindingId: id };
    });
  }

  async insertWebhookEvent(
    input: InsertWebhookEventInput,
  ): Promise<{ duplicate: boolean; eventId: string }> {
    const tenantId = await this.resolveTenantByProviderAccount(
      input.providerId,
      input.event.providerAccountId,
    );
    if (!tenantId) throw new Error('PROVIDER_TENANT_UNRESOLVED');
    return withTenant(this.pool, { tenantId }, async (client) => {
      const eventId = newUlid();
      const r = await client.query(
        `INSERT INTO public.provider_webhook_event
           (id, tenant_id, provider_id, provider_account_id, provider_event_id,
            event_type, payload_sha256, signature_verified, sequence_hint, received_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,$8,$9::timestamptz)
         ON CONFLICT (provider_id, provider_event_id) DO NOTHING RETURNING id`,
        [
          eventId,
          tenantId,
          input.providerId,
          input.event.providerAccountId,
          input.event.providerEventId,
          input.event.eventType,
          input.event.payloadSha256,
          input.event.sequenceHint,
          input.event.observedAt,
        ],
      );
      if (r.rowCount !== 1) return { duplicate: true, eventId: input.event.providerEventId };
      await client.query(
        `INSERT INTO public.ops_outbox_entry
           (id, dedupe_key, scope, principal_id, type, title, body, source_id)
         VALUES ($1,$2,'MERCHANT',$3,'PROVIDER_WEBHOOK_EVENT',
                 'Provider event received','Provider state requires authoritative review',$4)`,
        [
          newUlid(),
          `provider:${input.providerId}:event:${input.event.providerEventId}`,
          tenantId,
          eventId,
        ],
      );
      return { duplicate: false, eventId: input.event.providerEventId };
    });
  }

  private mapAccount(row: Record<string, unknown>): MerchantProviderAccountView {
    const ts = (v: unknown): string | null => (v ? new Date(String(v)).toISOString() : null);
    return {
      tenantId: String(row.tenant_id),
      providerId: String(row.provider_id),
      providerAccountId: String(row.provider_account_id),
      gcosMerchantId: String(row.gcos_merchant_id),
      legalEntityType: String(row.legal_entity_type),
      countryCode: String(row.country_code),
      onboardingStatus: String(row.onboarding_status),
      verificationStatus: String(row.verification_status),
      paymentActivationStatus: String(row.payment_activation_status),
      payoutEligibilityStatus: String(row.payout_eligibility_status),
      restrictedCapability: (row.restricted_capability as string | null) ?? null,
      providerLastVerifiedAt: ts(row.provider_last_verified_at),
      providerStatusSource: String(row.provider_status_source),
      statusReason: (row.status_reason as string | null) ?? null,
      updatedAt: ts(row.updated_at) ?? new Date().toISOString(),
    };
  }

  private mapBinding(row: Record<string, unknown>): ProviderBindingView {
    return {
      bindingId: String(row.binding_id),
      tenantId: String(row.tenant_id),
      gcosMerchantId: String(row.gcos_merchant_id),
      providerId: String(row.provider_id),
      providerAccountId: String(row.provider_account_id),
      status: String(row.status) as ProviderBindingView['status'],
      environment: String(row.environment) as ProviderBindingView['environment'],
    };
  }
}
