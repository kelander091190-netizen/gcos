import type { PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { DAY_MS, utcDayKey } from './media.logic';
import { mediaError } from './media.errors';
import type { LeadConsentStatus } from './media.constants';

/**
 * Lead PII minimization helpers (pure) + the conversion marker shared by the
 * attribution service.
 *
 * Policy implemented here (documented in MEDIA_RLS_SECURITY_MATRIX.md):
 *  - Contact fields (email / phone) are persisted ONLY when consent_status is
 *    'CONSENTED'. For 'UNKNOWN' / 'WITHDRAWN' the contact columns are stored as
 *    NULL, whatever the caller sent.
 *  - List views ALWAYS return masked contacts. Detail views return full contact
 *    fields only when consent_status === 'CONSENTED' (there is no separate
 *    `lead:contact:read` permission in the frozen MerchantPermission matrix, so
 *    consent — not role — is the gate).
 */

export function maskEmail(email: string | null | undefined): string | null {
  if (email === null || email === undefined) return null;
  const value = String(email).trim();
  if (value.length === 0) return null;
  const at = value.lastIndexOf('@');
  if (at <= 0 || at === value.length - 1) return '***';
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  if (local.length === 1) return `*@${domain}`;
  return `${local[0]}***@${domain}`;
}

export function maskPhone(phone: string | null | undefined): string | null {
  if (phone === null || phone === undefined) return null;
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length === 0) return '****';
  if (digits.length >= 8) return `${digits.slice(0, 3)}****${digits.slice(-4)}`;
  if (digits.length >= 5) return `***${digits.slice(-2)}`;
  return '****';
}

export interface LeadContactInput {
  display_name?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
  consent_status: LeadConsentStatus;
  consent_source?: string | null;
}

export interface NormalizedLeadContact {
  display_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  consent_status: LeadConsentStatus;
  consent_source: string | null;
  consent_at: Date | null;
  /** True when contact fields were withheld because consent is not CONSENTED. */
  contact_withheld: boolean;
}

/**
 * Enforce the consent gate on lead creation.
 *  - non-CONSENTED: contacts + consent_source are dropped (null); a display_name is required.
 *  - CONSENTED: at least one of email / phone is required; consent_at = now.
 */
export function normalizeLeadContact(input: LeadContactInput, now: Date): NormalizedLeadContact {
  const displayName =
    typeof input.display_name === 'string' && input.display_name.trim().length > 0
      ? input.display_name.trim()
      : null;

  if (input.consent_status !== 'CONSENTED') {
    if (!displayName) {
      throw mediaError.invalidInput(
        'display_name is required when consent_status is not CONSENTED (contact fields are not stored without consent)',
      );
    }
    return {
      display_name: displayName,
      contact_email: null,
      contact_phone: null,
      consent_status: input.consent_status,
      consent_source: null,
      consent_at: null,
      contact_withheld: true,
    };
  }

  const email =
    typeof input.contact_email === 'string' && input.contact_email.trim().length > 0
      ? input.contact_email.trim().toLowerCase()
      : null;
  const phone =
    typeof input.contact_phone === 'string' && input.contact_phone.trim().length > 0
      ? input.contact_phone.trim()
      : null;
  if (!email && !phone) {
    throw mediaError.invalidInput(
      'contact_email or contact_phone is required when consent_status is CONSENTED',
    );
  }
  const source =
    typeof input.consent_source === 'string' && input.consent_source.trim().length > 0
      ? input.consent_source.trim()
      : null;
  return {
    display_name: displayName,
    contact_email: email,
    contact_phone: phone,
    consent_status: 'CONSENTED',
    consent_source: source,
    consent_at: now,
    contact_withheld: false,
  };
}

/**
 * Retention deadline. PENDING BUSINESS DECISION: no default retention period is
 * invented. `retention_until` stays NULL unless the deployment explicitly sets
 * MEDIA_LEAD_RETENTION_DAYS (positive integer 1..3650); then it is
 * first_seen_at + N days (UTC calendar date).
 */
export function resolveRetentionUntil(firstSeenAt: Date, env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.MEDIA_LEAD_RETENTION_DAYS;
  if (typeof raw !== 'string' || raw.trim().length === 0) return null;
  const days = Number(raw);
  if (!Number.isInteger(days) || days <= 0 || days > 3650) return null;
  return utcDayKey(new Date(firstSeenAt.getTime() + days * DAY_MS));
}

export interface LeadContactCarrier {
  consent_status: string;
  contact_email?: string | null;
  contact_phone?: string | null;
}

/** Full contact fields are returned ONLY for CONSENTED leads in the detail view. */
export function projectLeadContact<T extends Record<string, unknown>>(
  lead: T,
  options: { detail: boolean },
): T & { contact_masked: boolean } {
  const carrier = lead as T & LeadContactCarrier;
  const reveal = options.detail && carrier.consent_status === 'CONSENTED';
  if (reveal) {
    return { ...lead, contact_masked: false };
  }
  return {
    ...lead,
    contact_email: maskEmail(carrier.contact_email),
    contact_phone: maskPhone(carrier.contact_phone),
    contact_masked: true,
  };
}

/**
 * Conversion marking: when an order is attributed, every lead whose
 * converted_order_no matches is moved to CONVERTED and a CONVERSION activity is
 * appended (media_lead_activity is append-only; no UPDATE/DELETE is issued on it).
 * Runs inside the caller's tenant-scoped transaction.
 */
export async function markLeadsConvertedForOrder(
  client: PoolClient,
  params: {
    tenantId: string;
    merchantId: string;
    orderNo: string;
    actorId: string | null;
    now: Date;
  },
): Promise<string[]> {
  const updated = await client.query<{ id: string }>(
    `UPDATE media_lead
        SET status = 'CONVERTED', updated_at = $3
      WHERE tenant_id = $1 AND converted_order_no = $2
        AND status <> 'CONVERTED' AND deleted_at IS NULL
      RETURNING id`,
    [params.tenantId, params.orderNo, params.now.toISOString()],
  );
  const ids = updated.rows.map((row) => String(row.id));
  for (const leadId of ids) {
    await client.query(
      `INSERT INTO media_lead_activity
         (id, lead_id, tenant_id, merchant_id, activity_type, note, actor_id, created_at)
       VALUES ($1, $2, $3, $4, 'CONVERSION', $5, $6, $7)`,
      [
        newUlid(),
        leadId,
        params.tenantId,
        params.merchantId,
        `Order ${params.orderNo} attributed`,
        params.actorId,
        params.now.toISOString(),
      ],
    );
  }
  return ids;
}
