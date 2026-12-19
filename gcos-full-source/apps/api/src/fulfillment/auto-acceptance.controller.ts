/**
 * ORD-007 API trigger + scheduler tick surface. Both routes are merchant-
 * session scoped and only read authoritative service-fulfilment state. The
 * actor is derived from the session; no client supplies order facts, dispute
 * flags, refund flags or timestamps.
 */
import { Body, Controller, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import type { Request } from 'express';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { CsrfGuard } from '../common/csrf/csrf.guard';
import { fulfillmentHttpException } from './fulfillment.errors';
import { AutoAcceptanceService } from './auto-acceptance.service';
import { RunDueAcceptanceDto } from './auto-acceptance.dto';

@ApiTags('Merchant Order Acceptance')
@Controller('merchant/fulfillment')
@UseGuards(SessionGuard)
export class AutoAcceptanceController {
  constructor(private readonly runner: AutoAcceptanceService) {}

  @Post('orders/:orderNo/acceptance/run')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantRunOrderAcceptance',
    summary: 'Run and persist an authoritative auto-acceptance decision for one order',
  })
  async run(@Param('orderNo') orderNo: string, @Req() req: Request) {
    try {
      const result = await this.runner.run(req.auth!.tenantId, orderNo, req.auth!.userId);
      return ok(result, req.requestId);
    } catch (error) {
      throw fulfillmentHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('acceptance/run-due')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantRunDueAcceptance',
    summary: 'Scheduler tick: evaluate all DELIVERED orders of the current tenant',
  })
  async runDue(@Req() req: Request, @Body() dto: RunDueAcceptanceDto) {
    try {
      const results = await this.runner.runDue(req.auth!.tenantId, req.auth!.userId);
      const limit = dto.limit ?? results.length;
      return ok({ evaluated: results.slice(0, limit) }, req.requestId);
    } catch (error) {
      throw fulfillmentHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
