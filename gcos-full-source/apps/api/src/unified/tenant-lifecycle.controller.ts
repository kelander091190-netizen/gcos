import { Body, Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { CsrfGuard, issueCsrfCookies } from '../common/csrf/csrf.guard';
import { unifiedHttpException } from './unified.errors';
import { TenantClosureRequestDto, TenantExportRequestDto } from './tenant-lifecycle.dto';

/**
 * TEN-007 tenant-level lifecycle surface. Deliberately DISTINCT from the
 * personal account lifecycle (`identity/account-lifecycle.controller.ts`,
 * `@Controller('merchant/account-lifecycle')`) — these routes operate on the
 * tenant aggregate only, never a natural person.
 *
 * AUDIT REMEDIATION (fail-closed): no client-supplied business counter is
 * trusted, no request is claimed as recorded, and no export payload or deletion
 * is produced. There is NO server-side authoritative data source and NO approved
 * persistence path wired in this release. Every decision is UNVERIFIED,
 * authoritative=false, NOT_LIVE. Real closure/export must be re-evaluated by the
 * platform once an authoritative source and an approved persistence path exist.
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
    summary: 'Fail-closed eligibility: UNVERIFIED until an authoritative source is wired',
  })
  async closureEligibility(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    issueCsrfCookies(res);
    try {
      const unverified = 'UNVERIFIED' as const;
      return ok(
        {
          code: 'UNVERIFIED',
          eligible: false,
          deletionPerformed: false,
          authoritative: false,
          mode: 'INTERNAL_SIMULATION',
          reason: 'NO_AUTHORITATIVE_SOURCE',
          checks: {
            legalHold: unverified,
            openOrders: unverified,
            pendingRefunds: unverified,
            unsettledFinancialRecords: unverified,
            activeEntitlements: unverified,
            requiredEvidenceComplete: unverified,
          },
          errors: [
            'NO_AUTHORITATIVE_SOURCE: no server-side source provides legal hold, open orders, pending refunds, unsettled financial records, active entitlements or evidence completeness.',
            'Real closure eligibility must be re-derived by the platform when an authoritative data source is available; this advisory result must never be treated as ELIGIBLE_FOR_REQUEST.',
          ],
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
    summary: 'Fail-closed export request: NOT_IMPLEMENTED, nothing is recorded or exported',
  })
  async exportRequest(@Body() _dto: TenantExportRequestDto, @Req() req: Request) {
    try {
      return ok(
        {
          status: 'NOT_IMPLEMENTED',
          persisted: false,
          authoritative: false,
          mode: 'INTERNAL_SIMULATION',
          deletionPerformed: false,
          reason: 'NO_APPROVED_PERSISTENCE_PATH',
          errors: [
            'No approved persistence path exists for tenant export requests; this request was NOT recorded and no export payload was produced.',
          ],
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
    summary: 'Fail-closed closure request: NOT_IMPLEMENTED, nothing is recorded or deleted',
  })
  async closureRequest(@Body() _dto: TenantClosureRequestDto, @Req() req: Request) {
    try {
      return ok(
        {
          status: 'NOT_IMPLEMENTED',
          persisted: false,
          authoritative: false,
          mode: 'INTERNAL_SIMULATION',
          deletionPerformed: false,
          reason: 'NO_APPROVED_PERSISTENCE_PATH',
          errors: [
            'No approved persistence path exists for tenant closure requests; this request was NOT recorded and no tenant data was deleted.',
          ],
        },
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
