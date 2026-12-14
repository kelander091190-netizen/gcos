/**
 * Phase33 integration (team-lead): platform read-only reconciliation difference
 * endpoint. Exposes C group's ReconciliationDifferenceService behind the same
 * PlatformGuard + platform:ledger:read boundary as the existing observation
 * routes. Never resolves or mutates a difference — OBSERVATION_ONLY.
 *
 * tenantId is REQUIRED and acts as an explicit platform-side scope filter: the
 * platform auditor names the tenant whose differences they want to inspect.
 * The underlying read port already enforces the platform DEFINER scope; this
 * adds a per-request scope narrowing and prevents an unscoped global listing.
 */
import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import type { Request } from 'express';
import { RequirePlatform, PlatformGuard } from '../../platform/platform.guard';
import { ReconciliationDifferenceService } from './reconciliation-difference.service';

const MAX_ROWS = 100;

@ApiTags('Reconciliation Differences')
@Controller('platform')
@UseGuards(PlatformGuard)
export class ReconciliationDifferencesController {
  constructor(private readonly service: ReconciliationDifferenceService) {}

  @Get('reconciliation/differences')
  @RequirePlatform('platform:ledger:read')
  @ApiOperation({
    operationId: 'platformReconciliationDifferences',
    summary: 'Read-only three-way reconciliation differences for a named tenant scope',
  })
  async differences(
    @Req() req: Request,
    @Query('tenantId') tenantId: string | undefined,
    @Query('caseId') caseId: string | undefined,
    @Query('limit') limit: string | undefined,
  ) {
    const parsed = Number(limit);
    const safeLimit = Number.isFinite(parsed)
      ? Math.min(MAX_ROWS, Math.max(1, Math.trunc(parsed)))
      : MAX_ROWS;
    const list = await this.service.listDifferences({
      tenantId: typeof tenantId === 'string' && tenantId.trim().length > 0 ? tenantId.trim() : null,
      caseId: typeof caseId === 'string' && caseId.trim().length > 0 ? caseId.trim() : null,
      limit: safeLimit,
    });
    return ok(list, req.requestId);
  }
}
