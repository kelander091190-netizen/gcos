import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { apiError } from '../common/api-error';
import { MerchantCustomerView, MerchantProfileView, UpdateProfileDto } from './merchant.dto';

export type MerchantModuleAvailability =
  'IMPLEMENTED' | 'INTERNAL_ONLY' | 'INTERNAL_SIMULATION' | 'NOT_IMPLEMENTED';

export interface MerchantOverviewModule {
  key: string;
  label: string;
  implemented: boolean;
  availability: MerchantModuleAvailability;
  note?: string;
}

export interface MerchantOverview {
  tenant_id: string;
  merchant_name: string;
  contact_email: string | null;
  owner_user_id: string;
  created_at: string;
  modules: MerchantOverviewModule[];
}

@Injectable()
export class MerchantService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  /**
   * Merchant overview read under the authenticated tenant's RLS context.
   * No client-supplied tenant_id is accepted; it comes from req.auth only.
   */
  async overview(userId: string, tenantId: string): Promise<MerchantOverview> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT t.id AS tenant_id, t.owner_user_id, t.created_at,
                p.display_name AS merchant_name, p.contact_email
           FROM tenant t
           LEFT JOIN merchant_profile p ON p.tenant_id = t.id
          WHERE t.id = $1`,
        [tenantId],
      );
      if (r.rowCount === 0) {
        return {
          tenant_id: tenantId,
          merchant_name: '',
          contact_email: null,
          owner_user_id: userId,
          created_at: new Date(0).toISOString(),
          modules: this.modules(),
        };
      }
      const row = r.rows[0];
      return {
        tenant_id: row.tenant_id,
        merchant_name: row.merchant_name ?? '',
        contact_email: row.contact_email ?? null,
        owner_user_id: row.owner_user_id,
        created_at: new Date(row.created_at).toISOString(),
        modules: this.modules(),
      };
    });
  }

  /**
   * Read the current tenant's merchant profile (MVP-04.2A-B4).
   * tenantId/userId come from req.auth only — never from the client body.
   */
  async getProfile(userId: string, tenantId: string): Promise<MerchantProfileView> {
    return withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      const r = await client.query(
        `SELECT tenant_id, display_name, contact_email, updated_at
           FROM merchant_profile WHERE tenant_id = $1`,
        [tenantId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'Merchant profile not found', 'profile')),
        );
      }
      return toProfileView(r.rows[0]);
    });
  }

  /**
   * Update ONLY the authorized profile fields (MVP-04.2A-B4).
   * - tenant_id is derived from the authenticated session, never from the DTO.
   * - RLS `WITH CHECK (tenant_id = gcos_tenant_id())` prevents cross-tenant writes.
   * - `updated_at` is refreshed server-side; the latest row is returned via RETURNING.
   */
  async updateProfile(
    userId: string,
    tenantId: string,
    dto: UpdateProfileDto,
  ): Promise<MerchantProfileView> {
    return withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      // Read current values under RLS so omitted fields are preserved (PATCH semantics).
      const cur = await client.query(
        `SELECT display_name, contact_email FROM merchant_profile WHERE tenant_id = $1`,
        [tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'Merchant profile not found', 'profile')),
        );
      }
      const old = cur.rows[0];
      // Explicit undefined => keep. A provided null contactEmail clears it.
      // displayName is NOT NULL in schema; a null/blank value is never accepted here.
      let displayName = old.display_name as string;
      if (dto.displayName !== undefined && dto.displayName !== null) {
        const trimmed = dto.displayName.trim();
        if (trimmed.length > 0) displayName = trimmed;
      }
      const contactEmail =
        dto.contactEmail === undefined ? (old.contact_email as string | null) : dto.contactEmail;
      const r = await client.query(
        `UPDATE merchant_profile
            SET display_name = $2, contact_email = $3, updated_at = now()
          WHERE tenant_id = $1
          RETURNING tenant_id, display_name, contact_email, updated_at`,
        [tenantId, displayName, contactEmail],
      );
      return toProfileView(r.rows[0]);
    });
  }

  /**
   * Customer directory for the current tenant, aggregated from that tenant's
   * orders only. userId/tenantId come from req.auth via SessionGuard; the
   * withTenant context enforces RLS so no cross-tenant order can leak. Buyer
   * email is normalized for grouping; amounts stay in their own currency.
   */
  async listCustomers(userId: string, tenantId: string): Promise<MerchantCustomerView[]> {
    return withTenant(this.pool, { tenantId, userId }, async (client: PoolClient) => {
      const r = await client.query(
        `SELECT lower(btrim(buyer_email)) AS buyer_email,
                pricing_currency,
                count(*)::int AS order_count,
                sum(amount_minor)::bigint AS total_amount_minor,
                max(created_at) AS latest_order_at
           FROM customer_order
          WHERE tenant_id = $1
          GROUP BY lower(btrim(buyer_email)), pricing_currency
          ORDER BY latest_order_at DESC, buyer_email ASC`,
        [tenantId],
      );
      return r.rows.map((row) => ({
        buyer_email: String(row.buyer_email),
        order_count: Number(row.order_count),
        total_amount_minor: Number(row.total_amount_minor),
        pricing_currency: String(row.pricing_currency),
        latest_order_at: new Date(row.latest_order_at).toISOString(),
      }));
    });
  }

  /**
   * Navigation capability flags reported in the overview payload.
   * `implemented` is true only for delivered public merchant capabilities.
   * Work package C additions are reported truthfully as internal-only or
   * internal-simulation; unimplemented modules are never marked implemented.
   */
  private modules(): MerchantOverviewModule[] {
    return [
      { key: 'dashboard', label: '经营概览', implemented: true, availability: 'IMPLEMENTED' },
      { key: 'products', label: '商品管理', implemented: true, availability: 'IMPLEMENTED' },
      { key: 'files', label: '文件管理', implemented: true, availability: 'IMPLEMENTED' },
      { key: 'orders', label: '订单与交付', implemented: true, availability: 'IMPLEMENTED' },
      { key: 'customers', label: '客户管理', implemented: true, availability: 'IMPLEMENTED' },
      { key: 'store', label: '店铺设置', implemented: true, availability: 'IMPLEMENTED' },
      { key: 'profile', label: '商户资料', implemented: true, availability: 'IMPLEMENTED' },
      { key: 'account', label: '账户信息', implemented: true, availability: 'IMPLEMENTED' },
      { key: 'settings', label: '基础设置', implemented: true, availability: 'IMPLEMENTED' },
      {
        key: 'identity_compliance',
        label: '身份合规（内部模拟审核）',
        implemented: false,
        availability: 'INTERNAL_SIMULATION',
        note: 'Internal simulation only; no third-party KYC/KYB verification and no production persistence.',
      },
      {
        key: 'fulfillment',
        label: '数字服务履约',
        implemented: false,
        availability: 'INTERNAL_ONLY',
        note: 'Internal-only service fulfillment; no public listing, payment, refund or settlement.',
      },
      {
        key: 'team_members',
        label: '团队成员',
        implemented: true,
        availability: 'INTERNAL_SIMULATION',
        note: 'Owner-managed team members and invitations. Membership is authoritative in PostgreSQL under RLS; invitations are in-process fail-safe with no real email transport (INTERNAL_SIMULATION).',
      },
    ];
  }
}

function toProfileView(row: Record<string, unknown>): MerchantProfileView {
  return {
    tenant_id: row.tenant_id as string,
    display_name: row.display_name as string,
    contact_email: (row.contact_email as string | null) ?? null,
    updated_at: new Date(row.updated_at as Date).toISOString(),
  };
}
