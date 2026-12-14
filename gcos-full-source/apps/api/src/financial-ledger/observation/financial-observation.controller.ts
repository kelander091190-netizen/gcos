/**
 * Work package D — platform observation endpoints.
 * The guarded routes expose observation rows and explicit fact-mode labels
 * only. They contain no spendable funds state and no write operation.
 */
import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import type { Request } from 'express';
import { RequirePlatform, PlatformGuard } from '../../platform/platform.guard';
import { FinancialObservationReadService } from './financial-observation-read.service';

const MAX_ROWS = 100;

@ApiTags('Financial Observation')
@Controller('platform')
@UseGuards(PlatformGuard)
export class FinancialObservationController {
  constructor(private readonly service: FinancialObservationReadService) {}

  @Get('financial-observation')
  @RequirePlatform('platform:ledger:read')
  @ApiOperation({
    operationId: 'platformFinancialObservation',
    summary: 'Read-only observation rows with fact-mode labels',
  })
  async observation(
    @Req() req: Request,
    @Query('limit') limit?: string,
    @Query('afterObservationId') afterObservationId?: string,
  ) {
    const parsed = Number(limit);
    const safeLimit = Number.isFinite(parsed)
      ? Math.min(MAX_ROWS, Math.max(1, Math.trunc(parsed)))
      : MAX_ROWS;
    return ok(
      await this.service.read({ limit: safeLimit, afterObservationId: afterObservationId ?? null }),
      req.requestId,
    );
  }

  @Get('reconciliation')
  @RequirePlatform('platform:ledger:read')
  @ApiOperation({
    operationId: 'platformReconciliation',
    summary: 'Read-only reconciliation comparison view',
  })
  async reconciliation(@Req() req: Request) {
    return ok(await this.service.reconciliationView(), req.requestId);
  }
}
