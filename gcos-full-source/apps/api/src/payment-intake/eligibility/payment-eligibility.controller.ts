/**
 * PAY-003/PAY-013 read-only HTTP surface for the merchant payment eligibility
 * gate. Tenant is derived from the server session; the provider/capability pair
 * is a query request only — no real provider is contacted and no secret is
 * returned. Denial codes reuse the existing API error vocabulary.
 */
import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import type { Request } from 'express';
import { SessionGuard } from '../../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../../auth/merchant-role.guard';
import { MerchantPermission } from '../../auth/merchant-permissions';
import { MerchantPaymentEligibilityGate } from './payment-eligibility.gate';
import { PaymentEligibilityQueryDto } from './payment-eligibility.dto';

@ApiTags('Merchant Payment Eligibility')
@Controller('merchant/payment')
@UseGuards(SessionGuard)
export class PaymentEligibilityController {
  constructor(private readonly gate: MerchantPaymentEligibilityGate) {}

  @Get('eligibility')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantPaymentEligibility',
    summary: 'Evaluate mock/sandbox provider-capability payment eligibility (fail-closed)',
  })
  async eligibility(@Req() req: Request, @Query() dto: PaymentEligibilityQueryDto) {
    return ok(
      this.gate.evaluate({ providerId: dto.providerId, capability: dto.capability }),
      req.requestId,
    );
  }
}
