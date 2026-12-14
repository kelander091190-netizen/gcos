import { Body, Controller, Get, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { CsrfGuard, issueCsrfCookies } from '../common/csrf/csrf.guard';
import {
  buildExportScope,
  evaluateTenantClosure,
  type TenantClosureCheck,
} from './tenant-lifecycle';
import { UnifiedDomainError, unifiedHttpException } from './unified.errors';
import {
  TenantClosureCheckQueryDto,
  TenantClosureRequestDto,
  TenantExportRequestDto,
} from './tenant-lifecycle.dto';

/**
 * TEN-007 tenant-level lifecycle surface. Deliberately DISTINCT from the
 * personal account lifecycle (`identity/account-lifecycle.controller.ts`,
 * `@Controller('merchant/account-lifecycle')`) — these routes operate on the
 * tenant aggregate only, never a natural person.
 *
 * tenantId is ALWAYS derived server-side from SessionGuard (req.auth.tenantId);
 * it is never read from header/query/body. Every outcome is an evaluation/request
 * record only: no export payload is produced and deletionPerformed is always
 * false. authoritative=false, NOT_LIVE. No second deletion/fulfillment channel.
 *
 * Eligibility counters are a caller-supplied SNAPSHOT for a read-only decision
 * (no data source or migration is introduced here); the decision is advisory and
 * must be re-derived by the platform at real closure time.
 */
@ApiTags('Merchant Tenant Lifecycle')
@Controller('merchant/tenant-lifecycle')
@UseGuards(SessionGuard)
export class TenantLifecycleController {
  @Get('closure-eligibility')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantTenantClosureEligibility',
    summary: 'Evaluate tenant closure eligibility (read-only decision, no deletion)',
  })
  async closureEligibility(
    @Query() query: TenantClosureCheckQueryDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    issueCsrfCookies(res);
    try {
      const input: TenantClosureCheck = {
        tenantId: req.auth!.tenantId,
        legalHold: query.legalHold === 'true',
        openOrders: Number(query.openOrders),
        pendingRefunds: Number(query.pendingRefunds),
        unsettledFinancialRecords: Number(query.unsettledFinancialRecords),
        activeEntitlements: Number(query.activeEntitlements),
        requiredEvidenceComplete: query.requiredEvidenceComplete === 'true',
      };
      return ok(
        {
          ...evaluateTenantClosure(input),
          authoritative: false,
          mode: 'INTERNAL_SIMULATION',
        },
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('export-request')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantTenantExportRequest',
    summary: 'Record a scoped tenant export request (no payload produced)',
  })
  async exportRequest(@Body() dto: TenantExportRequestDto, @Req() req: Request) {
    try {
      const scope = buildExportScope(req.auth!.tenantId, dto.scopes, dto.expiresAt ?? null);
      if (!scope) {
        throw new UnifiedDomainError('VALIDATION_ERROR', 'Invalid export scope or expiry', 422);
      }
      // Auditable request reference derived from server inputs only. No payload,
      // no storage write, authoritative=false, NOT_LIVE.
      const requestReference = createHash('sha256')
        .update(
          JSON.stringify({
            tenantId: req.auth!.tenantId,
            scopes: scope.scopes,
            expiresAt: scope.expiresAt,
            reason: dto.reason,
          }),
        )
        .digest('hex');
      return ok(
        {
          requestReference,
          scope,
          status: 'RECORDED_PENDING_REVIEW',
          authoritative: false,
          mode: 'INTERNAL_SIMULATION',
          deletionPerformed: false,
        },
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('closure-request')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantTenantClosureRequest',
    summary: 'Record a tenant closure request (no deletion performed)',
  })
  async closureRequest(@Body() dto: TenantClosureRequestDto, @Req() req: Request) {
    try {
      const requestReference = createHash('sha256')
        .update(JSON.stringify({ tenantId: req.auth!.tenantId, reason: dto.reason }))
        .digest('hex');
      return ok(
        {
          requestReference,
          status: 'RECORDED_PENDING_REVIEW',
          authoritative: false,
          mode: 'INTERNAL_SIMULATION',
          deletionPerformed: false,
        },
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
