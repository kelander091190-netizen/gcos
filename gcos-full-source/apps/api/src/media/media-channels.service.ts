import { Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import type { PoolClient } from 'pg';
import {
  CHANNEL_ATTENTION_STATUSES,
  DEFAULT_CAPABILITIES,
  type ChannelStatus,
} from './media.constants';
import type { ChannelCapabilities } from './channel-adapter/channel-adapter.port';
import { mediaError, isUniqueViolation } from './media.errors';
import { normalizePagination, toSafeNumber } from './media.logic';
import {
  MediaRepository,
  paginationMeta,
  translateDbError,
  type MediaActor,
} from './media.repository';
import type {
  BindChannelDto,
  ListChannelsQueryDto,
} from './media.dto';
import { ChannelAdapterRegistry } from './channel-adapter/channel-adapter.registry';
import type { ChannelAccountRef, ConnectInput } from './channel-adapter/channel-adapter.port';

/**
 * Channel accounts + provider catalog.
 *
 * A bound account is ALWAYS auth_mode='MOCK' (no OAuth, no token, no secret is
 * stored). The initial status comes from the deterministic mock handshake in
 * MockChannelAdapter.connect(), driven by the external_account_ref prefix.
 */

const CHANNEL_SELECT = `
  SELECT c.id, c.provider_code, c.external_account_ref, c.display_name, c.status, c.auth_mode,
         c.granted_scopes, c.token_expires_at, c.last_health_at, c.last_health_status, c.last_error,
         c.created_by, c.created_at, c.updated_at,
         p.display_name AS provider_name, p.capabilities AS provider_capabilities, p.enabled AS provider_enabled
    FROM media_channel_account c
    LEFT JOIN media_channel_provider p ON p.code = c.provider_code`;

export function normalizeCapabilities(raw: unknown): ChannelCapabilities {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const bool = (key: string, fallback: boolean): boolean =>
    typeof source[key] === 'boolean' ? (source[key] as boolean) : fallback;
  const maxCaptionRaw = toSafeNumber(source.max_caption, DEFAULT_CAPABILITIES.max_caption);
  const maxCaption = Math.min(10_000, Math.max(0, Math.floor(maxCaptionRaw)));
  return {
    image: bool('image', DEFAULT_CAPABILITIES.image),
    video: bool('video', DEFAULT_CAPABILITIES.video),
    text: bool('text', DEFAULT_CAPABILITIES.text),
    max_caption: maxCaption,
    schedulable: bool('schedulable', DEFAULT_CAPABILITIES.schedulable),
  };
}

export function mapChannelAccount(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    provider_code: row.provider_code,
    provider_name: row.provider_name ?? null,
    capabilities: normalizeCapabilities(row.provider_capabilities),
    external_account_ref: row.external_account_ref ?? null,
    display_name: row.display_name,
    status: row.status,
    auth_mode: row.auth_mode,
    granted_scopes: Array.isArray(row.granted_scopes) ? row.granted_scopes : [],
    token_expires_at: row.token_expires_at ?? null,
    last_health_at: row.last_health_at ?? null,
    last_health_status: row.last_health_status ?? null,
    last_error: row.last_error ?? null,
    created_by: row.created_by ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function toChannelAccountRef(row: Record<string, unknown>): ChannelAccountRef {
  return {
    id: String(row.id),
    providerCode: String(row.provider_code),
    externalAccountRef: (row.external_account_ref as string | null) ?? null,
    displayName: String(row.display_name),
    status: String(row.status) as ChannelStatus,
    grantedScopes: Array.isArray(row.granted_scopes) ? (row.granted_scopes as string[]) : [],
    authMode: String(row.auth_mode ?? 'MOCK'),
  };
}

@Injectable()
export class MediaChannelsService {
  constructor(
    private readonly repo: MediaRepository,
    private readonly adapters: ChannelAdapterRegistry,
  ) {}

  private async loadView(
    client: PoolClient,
    tenantId: string,
    id: string,
  ): Promise<Record<string, unknown>> {
    const result = await client.query(
      `${CHANNEL_SELECT} WHERE c.tenant_id = $1 AND c.id = $2 AND c.deleted_at IS NULL`,
      [tenantId, id],
    );
    if (result.rowCount === 0) throw mediaError.notFound('Channel account');
    return mapChannelAccount(result.rows[0]);
  }

  async listProviders(actor: MediaActor): Promise<Record<string, unknown>> {
    return this.repo.readTenant(actor, async (client) => {
      const result = await client.query(
        `SELECT code, display_name, capabilities, enabled FROM media_channel_provider ORDER BY code`,
      );
      return {
        items: result.rows.map((row) => ({
          provider_code: row.code,
          display_name: row.display_name,
          capabilities: normalizeCapabilities(row.capabilities),
          enabled: row.enabled === true,
          auth_mode: 'MOCK',
          adapter: this.adapters.get(String(row.code)) ? 'mock' : null,
        })),
      };
    });
  }

  async listChannels(actor: MediaActor, query: ListChannelsQueryDto): Promise<Record<string, unknown>> {
    const { page, pageSize, offset } = normalizePagination(query.page, query.page_size, {
      maxPageSize: 100,
      defaultPageSize: 20,
    });
    return this.repo.readTenant(actor, async (client) => {
      const params: unknown[] = [actor.tenantId];
      const where: string[] = ['c.tenant_id = $1', 'c.deleted_at IS NULL'];
      if (query.status) {
        params.push(query.status);
        where.push(`c.status = $${params.length}`);
      }
      if (query.provider_code) {
        params.push(query.provider_code);
        where.push(`c.provider_code = $${params.length}`);
      }
      const whereSql = where.join(' AND ');
      const totalResult = await client.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM media_channel_account c WHERE ${whereSql}`,
        params,
      );
      const total = toSafeNumber(totalResult.rows[0]?.total);
      const rows = await client.query(
        `${CHANNEL_SELECT} WHERE ${whereSql}
          ORDER BY c.created_at DESC, c.id DESC
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      );
      return {
        items: rows.rows.map(mapChannelAccount),
        pagination: paginationMeta(page, pageSize, total),
      };
    });
  }

  async getChannel(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.repo.readTenant(actor, (client) => this.loadView(client, actor.tenantId, id));
  }

  async bindChannel(actor: MediaActor, dto: BindChannelDto): Promise<Record<string, unknown>> {
    try {
      return await this.repo.writeTenant(actor, async (client, ctx) => {
        const provider = await client.query<{ code: string; enabled: boolean }>(
          `SELECT code, enabled FROM media_channel_provider WHERE code = $1`,
          [dto.provider_code],
        );
        if (provider.rowCount === 0 || provider.rows[0].enabled !== true) {
          throw mediaError.channelUnavailable(`Channel provider is not available: ${dto.provider_code}`);
        }
        const adapter = this.adapters.get(dto.provider_code);
        if (!adapter) {
          throw mediaError.channelUnavailable('No channel adapter is registered for this provider');
        }
        const id = newUlid();
        const input: ConnectInput = {
          accountId: id,
          providerCode: dto.provider_code,
          externalAccountRef: dto.external_account_ref ?? null,
          displayName: dto.display_name,
          grantedScopes: dto.granted_scopes ?? [],
        };
        const connected = await adapter.connect(input);
        const status: ChannelStatus = connected.status;
        await client.query(
          `INSERT INTO media_channel_account
             (id, tenant_id, merchant_id, provider_code, external_account_ref, display_name, status,
              auth_mode, granted_scopes, token_expires_at, last_health_at, last_health_status, last_error,
              created_by, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'MOCK',$8,$9,now(),$7,$10,$11,now(),now())`,
          [
            id,
            ctx.tenantId,
            ctx.merchantId,
            dto.provider_code,
            connected.externalAccountRef,
            dto.display_name,
            status,
            connected.grantedScopes,
            connected.tokenExpiresAt,
            connected.error,
            actor.userId,
          ],
        );
        return this.loadView(client, ctx.tenantId, id);
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw mediaError.conflict(
          'A channel account with this provider and external_account_ref already exists',
        );
      }
      const mapped = translateDbError(error);
      if (mapped) throw mapped;
      throw error;
    }
  }

  async healthCheck(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const current = await client.query(
        `SELECT * FROM media_channel_account WHERE tenant_id = $1 AND id = $2 AND deleted_at IS NULL FOR UPDATE`,
        [ctx.tenantId, id],
      );
      if (current.rowCount === 0) throw mediaError.notFound('Channel account');
      const row = current.rows[0];
      const adapter = this.adapters.get(String(row.provider_code));
      if (!adapter) throw mediaError.channelUnavailable('No channel adapter is registered for this provider');
      const health = await adapter.healthCheck(toChannelAccountRef(row));
      await client.query(
        `UPDATE media_channel_account
            SET last_health_at = now(), last_health_status = $3, last_error = $4, updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [ctx.tenantId, id, health.status, health.status === 'CONNECTED' ? null : health.detail],
      );
      return this.loadView(client, ctx.tenantId, id);
    });
  }

  async pause(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.transition(actor, id, 'pause');
  }

  async resume(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.transition(actor, id, 'resume');
  }

  private async transition(
    actor: MediaActor,
    id: string,
    action: 'pause' | 'resume',
  ): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const current = await client.query(
        `SELECT status FROM media_channel_account WHERE tenant_id = $1 AND id = $2 AND deleted_at IS NULL FOR UPDATE`,
        [ctx.tenantId, id],
      );
      if (current.rowCount === 0) throw mediaError.notFound('Channel account');
      const status = String(current.rows[0].status);
      if (action === 'pause') {
        if (status === 'PAUSED') return this.loadView(client, ctx.tenantId, id);
        if (status !== 'CONNECTED') {
          throw mediaError.stateConflict(`Only a CONNECTED channel account can be paused (current: ${status})`);
        }
        await client.query(
          `UPDATE media_channel_account SET status = 'PAUSED', updated_at = now() WHERE tenant_id = $1 AND id = $2`,
          [ctx.tenantId, id],
        );
      } else {
        if (status === 'CONNECTED') return this.loadView(client, ctx.tenantId, id);
        if (status !== 'PAUSED') {
          throw mediaError.stateConflict(`Only a PAUSED channel account can be resumed (current: ${status})`);
        }
        await client.query(
          `UPDATE media_channel_account SET status = 'CONNECTED', last_error = NULL, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
          [ctx.tenantId, id],
        );
      }
      return this.loadView(client, ctx.tenantId, id);
    });
  }

  async disconnect(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const current = await client.query(
        `SELECT * FROM media_channel_account WHERE tenant_id = $1 AND id = $2 AND deleted_at IS NULL FOR UPDATE`,
        [ctx.tenantId, id],
      );
      if (current.rowCount === 0) throw mediaError.notFound('Channel account');
      const row = current.rows[0];
      if (String(row.status) === 'DISCONNECTED') {
        return this.loadView(client, ctx.tenantId, id);
      }
      const adapter = this.adapters.get(String(row.provider_code));
      const result = adapter ? await adapter.disconnect(toChannelAccountRef(row)) : { status: 'DISCONNECTED' as ChannelStatus };
      await client.query(
        `UPDATE media_channel_account
            SET status = $3, token_expires_at = NULL, last_health_at = now(), last_health_status = $3,
                last_error = NULL, updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [ctx.tenantId, id, result.status],
      );
      return this.loadView(client, ctx.tenantId, id);
    });
  }

  /** Counts used by analytics/overview: {total, connected, attention}. */
  static summarize(rows: ReadonlyArray<{ status: string }>): {
    total: number;
    connected: number;
    attention: number;
  } {
    let connected = 0;
    let attention = 0;
    for (const row of rows) {
      if (row.status === 'CONNECTED') connected += 1;
      if ((CHANNEL_ATTENTION_STATUSES as readonly string[]).includes(row.status)) attention += 1;
    }
    return { total: rows.length, connected, attention };
  }
}
