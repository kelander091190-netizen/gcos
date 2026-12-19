import { Controller, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { SessionGuard } from '../auth/session.guard';
import { DATABASE_POOL, withAuthenticatedTenant } from '../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import { PlatformGuard, RequirePlatform } from '../platform/platform.guard';
import {
  AuditQueryService,
  AUDIT_SOURCES,
  type AuditQuery,
} from '../audit/audit-query';
import type { Pool } from 'pg';
import { AuditSearchQueryDto } from './dto/internal-ops.dto';
import { OPS_PERMISSIONS, OPS_SUMMARY_PREFIX, OPS_TAG } from './ops.constants';
import { opsInvalidInput } from './ops.errors';
import { opsHttpException, opsRequestId } from './ops.http';

/**
 * SEC-005 read-only wiring for the unified audit query service owned by
 * security-db-dev. No file under src/audit/** is modified here.
 *
 * Platform path uses PLATFORM_DATABASE_POOL (broader cross-source visibility).
 * Merchant path uses the tenant-scoped DATABASE_POOL and HARD-FORCES the two
 * merchant-visible sources; client `sources` input is never honoured there.
 */
export const MERCHANT_AUDIT_SOURCES = ['identity_access_audit', 'provider_webhook_audit'] as const;

const ALL_SOURCE_IDS = AUDIT_SOURCES.map((source) => source.id);

export function toQuery(dto: AuditSearchQueryDto, forcedSources?: readonly string[]): AuditQuery {
  const sources = forcedSources ?? (dto.sources?.length ? dto.sources : ALL_SOURCE_IDS);
  const unknown = sources.filter((s) => !ALL_SOURCE_IDS.includes(s));
  if (unknown.length > 0) throw opsInvalidInput('审计来源不在白名单内');
  return {
    sources,
    tenantId: dto.tenant_id,
    actorScope: dto.actor_scope,
    actorId: dto.actor_id,
    action: dto.action,
    from: dto.from ? new Date(dto.from) : undefined,
    to: dto.to ? new Date(dto.to) : undefined,
    limit: dto.limit,
    cursor:
      dto.cursor_at && dto.cursor_id
        ? { occurredAt: new Date(dto.cursor_at), id: dto.cursor_id }
        : undefined,
  };
}

@ApiTags(OPS_TAG)
@Controller('platform/ops')
@UseGuards(PlatformGuard)
export class PlatformAuditSearchController {
  constructor(
    @Inject(PLATFORM_DATABASE_POOL) private readonly platformPool: Pool,
  ) {}

  @Get('audit/search')
  @RequirePlatform(OPS_PERMISSIONS.AUDIT_READ)
  @ApiOperation({
    operationId: 'platformOpsAuditSearch',
    summary: `${OPS_SUMMARY_PREFIX} 统一审计检索（只读，参数化 UNION + keyset）`,
  })
  async search(@Query() dto: AuditSearchQueryDto, @Req() req: Request) {
    try {
      const query = toQuery(dto);
      if (query.from && Number.isNaN(query.from.getTime())) throw opsInvalidInput('from 非法');
      if (query.to && Number.isNaN(query.to.getTime())) throw opsInvalidInput('to 非法');
      const rows = await new AuditQueryService(this.platformPool).search(query);
      return ok(rows, opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error instanceof Error && error.message.startsWith('AUDIT_') ? opsInvalidInput(error.message) : error, opsRequestId(req));
    }
  }
}

@ApiTags('Merchant Audit')
@Controller('merchant/ops/audit')
@UseGuards(SessionGuard)
export class MerchantAuditSearchController {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  @Get('search')
  @ApiOperation({
    operationId: 'merchantOpsAuditSearch',
    summary: 'Tenant-scoped audit search; only merchant-visible sources are allowed',
  })
  async search(@Query() dto: AuditSearchQueryDto, @Req() req: Request) {
    try {
      // Client-supplied sources/tenant_id/actor filters are ignored on this
      // path; the tenant is derived from SessionGuard and sources are fixed.
      const query = toQuery(
        { ...dto, tenant_id: req.auth!.tenantId, actor_id: undefined },
        MERCHANT_AUDIT_SOURCES,
      );
      if (query.from && Number.isNaN(query.from.getTime())) throw opsInvalidInput('from 非法');
      if (query.to && Number.isNaN(query.to.getTime())) throw opsInvalidInput('to 非法');
      const rows = await withAuthenticatedTenant(this.pool, req.auth!, async (client) =>
        new AuditQueryService(client as unknown as Pool).search(query),
      );
      return ok(rows, req.requestId);
    } catch (error) {
      throw opsHttpException(error instanceof Error && error.message.startsWith('AUDIT_') ? opsInvalidInput(error.message) : error, req.requestId);
    }
  }
}
