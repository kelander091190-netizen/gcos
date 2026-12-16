import { Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import type { PoolClient } from 'pg';
import { canTransitionLead, type LeadStatus } from './media.constants';
import { mediaError } from './media.errors';
import { escapeLikePattern, normalizePagination, toSafeNumber } from './media.logic';
import { MediaRepository, paginationMeta, type MediaActor, type MediaWriteContext } from './media.repository';
import {
  normalizeLeadContact,
  projectLeadContact,
  resolveRetentionUntil,
} from './media-leads.logic';
import type {
  AddLeadActivityDto,
  AddLeadNoteDto,
  CreateLeadDto,
  ListLeadsQueryDto,
  UpdateLeadDto,
} from './media.dto';

/**
 * Leads (CRM lite).
 *
 * Privacy policy (see media-leads.logic.ts):
 *  - contact_email / contact_phone are persisted ONLY with consent_status='CONSENTED';
 *  - list views always return masked contacts;
 *  - detail returns full contacts only when consent_status='CONSENTED' (flagged via contact_masked);
 *  - search (`q`) matches display_name only, never the contact columns;
 *  - retention_until stays NULL unless MEDIA_LEAD_RETENTION_DAYS is configured
 *    (pending business decision — no retention period is invented).
 */

const LEAD_COLUMNS = `
  id, display_name, contact_email, contact_phone, consent_status, consent_source, consent_at,
  status, source_channel_account_id, source_asset_id, source_campaign_id, source_tracking_link_id,
  first_seen_at, last_seen_at, converted_order_no, assigned_to, retention_until, created_at, updated_at`;

const ACTIVITY_COLUMNS = 'id, lead_id, activity_type, note, actor_id, created_at';

export function mapLeadRow(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    display_name: row.display_name ?? null,
    contact_email: row.contact_email ?? null,
    contact_phone: row.contact_phone ?? null,
    consent_status: row.consent_status,
    consent_source: row.consent_source ?? null,
    consent_at: row.consent_at ?? null,
    status: row.status,
    source_channel_account_id: row.source_channel_account_id ?? null,
    source_asset_id: row.source_asset_id ?? null,
    source_campaign_id: row.source_campaign_id ?? null,
    source_tracking_link_id: row.source_tracking_link_id ?? null,
    first_seen_at: row.first_seen_at,
    last_seen_at: row.last_seen_at,
    converted_order_no: row.converted_order_no ?? null,
    assigned_to: row.assigned_to ?? null,
    retention_until: row.retention_until ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function mapLeadActivity(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    lead_id: row.lead_id,
    activity_type: row.activity_type,
    note: row.note ?? null,
    actor_id: row.actor_id ?? null,
    created_at: row.created_at,
  };
}

@Injectable()
export class MediaLeadsService {
  constructor(private readonly repo: MediaRepository) {}

  private async lockLead(
    client: PoolClient,
    tenantId: string,
    id: string,
  ): Promise<Record<string, unknown>> {
    const result = await client.query(
      `SELECT ${LEAD_COLUMNS} FROM media_lead
        WHERE tenant_id = $1 AND id = $2 AND deleted_at IS NULL
        FOR UPDATE`,
      [tenantId, id],
    );
    if (result.rowCount === 0) throw mediaError.notFound('Lead');
    return result.rows[0];
  }

  private async loadDetail(
    client: PoolClient,
    tenantId: string,
    id: string,
  ): Promise<Record<string, unknown>> {
    const result = await client.query(
      `SELECT ${LEAD_COLUMNS} FROM media_lead
        WHERE tenant_id = $1 AND id = $2 AND deleted_at IS NULL`,
      [tenantId, id],
    );
    if (result.rowCount === 0) throw mediaError.notFound('Lead');
    const activities = await client.query(
      `SELECT ${ACTIVITY_COLUMNS} FROM media_lead_activity
        WHERE tenant_id = $1 AND lead_id = $2
        ORDER BY created_at DESC, id DESC
        LIMIT 200`,
      [tenantId, id],
    );
    const view = projectLeadContact(mapLeadRow(result.rows[0]), { detail: true });
    return { ...view, activities: activities.rows.map(mapLeadActivity) };
  }

  private async insertActivity(
    client: PoolClient,
    ctx: MediaWriteContext,
    leadId: string,
    activityType: string,
    note: string | null,
  ): Promise<Record<string, unknown>> {
    const inserted = await client.query(
      `INSERT INTO media_lead_activity
         (id, lead_id, tenant_id, merchant_id, activity_type, note, actor_id, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,now())
       RETURNING ${ACTIVITY_COLUMNS}`,
      [newUlid(), leadId, ctx.tenantId, ctx.merchantId, activityType, note, ctx.userId],
    );
    return mapLeadActivity(inserted.rows[0]);
  }

  async createLead(actor: MediaActor, dto: CreateLeadDto): Promise<Record<string, unknown>> {
    const now = new Date();
    const contact = normalizeLeadContact(
      {
        display_name: dto.display_name,
        contact_email: dto.contact_email,
        contact_phone: dto.contact_phone,
        consent_status: dto.consent_status,
        consent_source: dto.consent_source,
      },
      now,
    );
    const retentionUntil = resolveRetentionUntil(now);
    return this.repo.writeTenant(actor, async (client, ctx) => {
      if (dto.source_channel_account_id) {
        const channel = await client.query(
          `SELECT 1 FROM media_channel_account WHERE tenant_id = $1 AND id = $2 AND deleted_at IS NULL`,
          [ctx.tenantId, dto.source_channel_account_id],
        );
        if (channel.rowCount === 0) throw mediaError.notFound('Channel account');
      }
      if (dto.source_asset_id) {
        const asset = await client.query(
          `SELECT 1 FROM media_asset WHERE tenant_id = $1 AND id = $2 AND status <> 'DELETED'`,
          [ctx.tenantId, dto.source_asset_id],
        );
        if (asset.rowCount === 0) throw mediaError.notFound('Asset');
      }
      if (dto.source_campaign_id) {
        const campaign = await client.query(
          `SELECT 1 FROM media_campaign WHERE tenant_id = $1 AND id = $2`,
          [ctx.tenantId, dto.source_campaign_id],
        );
        if (campaign.rowCount === 0) throw mediaError.notFound('Campaign');
      }
      if (dto.source_tracking_link_id) {
        const link = await client.query(
          `SELECT 1 FROM media_tracking_link WHERE tenant_id = $1 AND id = $2`,
          [ctx.tenantId, dto.source_tracking_link_id],
        );
        if (link.rowCount === 0) throw mediaError.notFound('Tracking link');
      }
      const id = newUlid();
      await client.query(
        `INSERT INTO media_lead
           (id, tenant_id, merchant_id, display_name, contact_email, contact_phone, consent_status,
            consent_source, consent_at, status, source_channel_account_id, source_asset_id,
            source_campaign_id, source_tracking_link_id, first_seen_at, last_seen_at,
            converted_order_no, assigned_to, retention_until, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'NEW',$10,$11,$12,$13,$14,$14,NULL,NULL,$15,$14,$14)`,
        [
          id,
          ctx.tenantId,
          ctx.merchantId,
          contact.display_name,
          contact.contact_email,
          contact.contact_phone,
          contact.consent_status,
          contact.consent_source,
          contact.consent_at ? contact.consent_at.toISOString() : null,
          dto.source_channel_account_id ?? null,
          dto.source_asset_id ?? null,
          dto.source_campaign_id ?? null,
          dto.source_tracking_link_id ?? null,
          now.toISOString(),
          retentionUntil,
        ],
      );
      return this.loadDetail(client, ctx.tenantId, id);
    });
  }

  async listLeads(actor: MediaActor, query: ListLeadsQueryDto): Promise<Record<string, unknown>> {
    const { page, pageSize, offset } = normalizePagination(query.page, query.page_size, {
      maxPageSize: 100,
      defaultPageSize: 20,
    });
    return this.repo.readTenant(actor, async (client) => {
      const params: unknown[] = [actor.tenantId];
      const where: string[] = ['tenant_id = $1', 'deleted_at IS NULL'];
      if (query.status) {
        params.push(query.status);
        where.push(`status = $${params.length}`);
      }
      if (query.consent_status) {
        params.push(query.consent_status);
        where.push(`consent_status = $${params.length}`);
      }
      if (query.q) {
        params.push(`%${escapeLikePattern(query.q)}%`);
        where.push(`display_name ILIKE $${params.length} ESCAPE '\\'`);
      }
      const whereSql = where.join(' AND ');
      const totalResult = await client.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM media_lead WHERE ${whereSql}`,
        params,
      );
      const rows = await client.query(
        `SELECT ${LEAD_COLUMNS} FROM media_lead
          WHERE ${whereSql}
          ORDER BY last_seen_at DESC, id DESC
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      );
      return {
        items: rows.rows.map((row) =>
          projectLeadContact(mapLeadRow(row), { detail: false }),
        ),
        pagination: paginationMeta(page, pageSize, toSafeNumber(totalResult.rows[0]?.total)),
      };
    });
  }

  async getLead(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.repo.readTenant(actor, (client) => this.loadDetail(client, actor.tenantId, id));
  }

  async updateLead(actor: MediaActor, id: string, dto: UpdateLeadDto): Promise<Record<string, unknown>> {
    if (
      dto.status === undefined &&
      dto.assigned_to === undefined &&
      dto.display_name === undefined &&
      dto.converted_order_no === undefined
    ) {
      throw mediaError.invalidInput('At least one of status, assigned_to, display_name, converted_order_no is required');
    }
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const row = await this.lockLead(client, ctx.tenantId, id);
      const fromStatus = String(row.status) as LeadStatus;
      const sets: string[] = [];
      const params: unknown[] = [ctx.tenantId, id];
      const push = (column: string, value: unknown): void => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (dto.status !== undefined && dto.status !== fromStatus) {
        const to = dto.status as LeadStatus;
        if (!canTransitionLead(fromStatus, to)) {
          throw mediaError.stateConflict(`Lead status cannot transition from ${fromStatus} to ${to}`);
        }
        push('status', to);
        await this.insertActivity(client, ctx, id, 'STATUS_CHANGE', `status: ${fromStatus} -> ${to}`);
      }
      if (dto.assigned_to !== undefined) {
        const prev = (row.assigned_to as string | null) ?? null;
        const next = dto.assigned_to ?? null;
        if (prev !== next) {
          push('assigned_to', next);
          await this.insertActivity(
            client,
            ctx,
            id,
            'ASSIGNMENT',
            `assigned_to: ${prev ?? 'unassigned'} -> ${next ?? 'unassigned'}`,
          );
        }
      }
      if (dto.display_name !== undefined) push('display_name', dto.display_name);
      if (dto.converted_order_no !== undefined) push('converted_order_no', dto.converted_order_no ?? null);
      if (sets.length > 0) {
        await client.query(
          `UPDATE media_lead SET ${sets.join(', ')}, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
          params,
        );
      }
      return this.loadDetail(client, ctx.tenantId, id);
    });
  }

  async addNote(actor: MediaActor, id: string, dto: AddLeadNoteDto): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      await this.lockLead(client, ctx.tenantId, id);
      const activity = await this.insertActivity(client, ctx, id, 'NOTE', dto.note);
      await client.query(`UPDATE media_lead SET updated_at = now() WHERE tenant_id = $1 AND id = $2`, [
        ctx.tenantId,
        id,
      ]);
      const lead = await this.loadDetail(client, ctx.tenantId, id);
      return { activity, lead };
    });
  }

  async addActivity(
    actor: MediaActor,
    id: string,
    dto: AddLeadActivityDto,
  ): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const row = await this.lockLead(client, ctx.tenantId, id);
      let note: string | null = dto.note ?? null;
      let activityType: string = dto.activity_type;

      if (dto.activity_type === 'NOTE' && (!note || note.trim().length === 0)) {
        throw mediaError.invalidInput('note is required for a NOTE activity');
      }
      if (dto.activity_type === 'ASSIGNMENT') {
        if (!dto.assigned_to) {
          throw mediaError.invalidInput('assigned_to is required for an ASSIGNMENT activity');
        }
        const prev = (row.assigned_to as string | null) ?? null;
        await client.query(
          `UPDATE media_lead SET assigned_to = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
          [ctx.tenantId, id, dto.assigned_to],
        );
        if (!note) note = `assigned_to: ${prev ?? 'unassigned'} -> ${dto.assigned_to}`;
      }
      if (dto.activity_type === 'CONVERSION') {
        const fromStatus = String(row.status);
        const sets: string[] = ['status = $3'];
        const params: unknown[] = [ctx.tenantId, id, 'CONVERTED'];
        if (dto.converted_order_no) {
          params.push(dto.converted_order_no);
          sets.push(`converted_order_no = $${params.length}`);
        }
        await client.query(
          `UPDATE media_lead SET ${sets.join(', ')}, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
          params,
        );
        if (!note) note = `marked CONVERTED${dto.converted_order_no ? ` (order ${dto.converted_order_no})` : ''} from ${fromStatus}`;
        activityType = 'CONVERSION';
      }
      const activity = await this.insertActivity(client, ctx, id, activityType, note);
      await client.query(`UPDATE media_lead SET updated_at = now() WHERE tenant_id = $1 AND id = $2`, [
        ctx.tenantId,
        id,
      ]);
      const lead = await this.loadDetail(client, ctx.tenantId, id);
      return { activity, lead };
    });
  }
}
