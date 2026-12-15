import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { CsrfGuard } from '../common/csrf/csrf.guard';
import { IsSupportedCurrency } from '../common/validators/is-supported-currency.validator';
import { UnifiedDomainError, unifiedHttpException } from './unified.errors';
import { simulateFee } from './fee-simulation';

/**
 * Fee simulation surface. Every response is INTERNAL_SIMULATION with
 * monetaryEffect NONE: nothing is charged, no authoritative fee ledger is
 * written, and no provider is contacted.
 */
class SimulateFeeDto {
  @IsInt()
  @Min(0)
  orderAmountMinor!: number;

  @IsString()
  @IsSupportedCurrency()
  currency!: string;

  @IsInt()
  @Min(0)
  platformFeeBps!: number;

  @IsInt()
  @Min(0)
  planFeeMinor!: number;

  @IsEnum(['NONE', 'FULL', 'PARTIAL'] as const)
  refundScenario!: 'NONE' | 'FULL' | 'PARTIAL';

  @IsOptional()
  @IsInt()
  @Min(0)
  refundAmountMinor?: number;

  @IsEnum(['MERCHANT', 'BUYER'] as const)
  feeBearer!: 'MERCHANT' | 'BUYER';

  @IsString()
  ruleVersion!: string;
}

@ApiTags('Merchant Fee Simulation')
@Controller('merchant/fees')
@UseGuards(SessionGuard)
export class FeeSimulationController {
  @Post('simulate')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantFeeSimulate',
    summary: 'Simulate fee split (INTERNAL_SIMULATION, no monetary effect)',
  })
  async simulate(@Body() dto: SimulateFeeDto, @Req() req: Request) {
    try {
      const outcome = simulateFee({
        orderAmountMinor: dto.orderAmountMinor,
        currency: dto.currency,
        platformFeeBps: dto.platformFeeBps,
        planFeeMinor: dto.planFeeMinor,
        refundScenario: dto.refundScenario,
        refundAmountMinor: dto.refundAmountMinor,
        feeBearer: dto.feeBearer,
        ruleVersion: dto.ruleVersion,
      });
      if (!outcome.ok) {
        // Business-invalid simulation input must be a 4xx, never a 500.
        throw new UnifiedDomainError(
          'VALIDATION_ERROR',
          `FEE_SIMULATION_${outcome.code}`,
          400,
        );
      }
      return ok(
        {
          ...outcome.result,
          audit: {
            ruleVersion: outcome.result.ruleVersion,
            tenantId: req.auth!.tenantId,
            actorId: req.auth!.userId ?? null,
            at: new Date().toISOString(),
            ledgerWritten: false,
            note: 'Simulation audit projection only; no authoritative fee ledger write.',
          },
        },
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
