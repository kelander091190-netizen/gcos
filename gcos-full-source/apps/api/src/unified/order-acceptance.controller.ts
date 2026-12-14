import { Controller, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { CsrfGuard } from '../common/csrf/csrf.guard';
import { unifiedHttpException } from './unified.errors';

/**
 * ORD-007 order acceptance surface.
 *
 * AUDIT FIX (GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-IMPLEMENTATION-001):
 * the previous version accepted client-supplied order facts (orderState,
 * hasOpenDispute, hasPendingRefund, delivery timestamps, autoAcceptDays) and
 * produced a trusted ACCEPT decision. There is NO server-side authoritative
 * order read repository (findByOrderNo/getByOrderNo = 0 matches), so every such
 * fact was forgeable. This release therefore returns ONLY a fail-closed
 * UNVERIFIED decision. No order state is read, trusted or mutated.
 *
 * The single authoritative fulfilment success exit remains `fact.to` in
 * payment-intake.service.ts; this controller introduces no second exit and
 * never returns a trusted ACCEPT.
 */
@ApiTags('Merchant Order Acceptance')
@Controller('merchant/orders')
@UseGuards(SessionGuard)
export class OrderAcceptanceController {
  @Post(':orderNo/acceptance/evaluate')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantOrderAcceptanceEvaluate',
    summary: 'Fail-closed acceptance evaluation (no authoritative order source wired)',
  })
  async evaluate(@Param('orderNo') orderNo: string, @Req() req: Request) {
    try {
      return ok(
        {
          orderNo,
          tenantId: req.auth!.tenantId,
          code: 'UNVERIFIED',
          accepted: false,
          stateChanged: false,
          authoritative: false,
          mode: 'INTERNAL_SIMULATION',
          fulfilmentExit: 'fact.to',
          reason: 'NO_AUTHORITATIVE_ORDER_SOURCE',
          errors: [
            'No server-side authoritative order read source is available; order state, disputes, refunds and delivery timestamps cannot be verified.',
            'This advisory result must never be treated as ACCEPT and performs no state transition. Real acceptance must be re-derived by the platform from authoritative order data when available.',
          ],
        },
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
