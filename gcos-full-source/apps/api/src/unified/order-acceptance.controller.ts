import { Body, Controller, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { CsrfGuard } from '../common/csrf/csrf.guard';
import { unifiedHttpException } from './unified.errors';
import { evaluateAutoAcceptance } from './order-acceptance';

/**
 * Read-only acceptance evaluation. This controller NEVER changes order state.
 * The single authoritative fulfilment success exit remains `fact.to` in
 * payment-intake.service.ts; no second success channel is introduced here.
 */
class EvaluateAcceptanceDto {
  @IsString()
  orderState!: string;

  @IsBoolean()
  hasOpenDispute!: boolean;

  @IsBoolean()
  hasPendingRefund!: boolean;

  @IsOptional()
  @IsString()
  deliveryConfirmedAt?: string | null;

  @IsOptional()
  @IsString()
  lastFulfilledAt?: string | null;

  @IsInt()
  @Min(0)
  autoAcceptDays!: number;
}

@ApiTags('Merchant Order Acceptance')
@Controller('merchant/orders')
@UseGuards(SessionGuard)
export class OrderAcceptanceController {
  @Post(':orderNo/acceptance/evaluate')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantOrderAcceptanceEvaluate',
    summary: 'Evaluate auto-acceptance eligibility without mutating order state',
  })
  async evaluate(
    @Param('orderNo') orderNo: string,
    @Body() dto: EvaluateAcceptanceDto,
    @Req() req: Request,
  ) {
    try {
      const decision = evaluateAutoAcceptance({
        orderState: dto.orderState,
        hasOpenDispute: dto.hasOpenDispute,
        hasPendingRefund: dto.hasPendingRefund,
        deliveryConfirmedAt: dto.deliveryConfirmedAt ?? null,
        lastFulfilledAt: dto.lastFulfilledAt ?? null,
        autoAcceptDays: dto.autoAcceptDays,
        now: new Date().toISOString(),
      });
      return ok(
        {
          orderNo,
          tenantId: req.auth!.tenantId,
          ...decision,
          stateChanged: false as const,
          fulfilmentExit: 'fact.to',
          note: 'Read-only evaluation. No state transition and no second fulfilment exit.',
        },
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
