import { Body, Controller, Get, Inject, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { PlatformGuard, RequirePlatform, type PlatformAuth } from '../platform/platform.guard';
import { SubscriptionService } from './subscription.service';
import { UsageService } from './usage.service';
import { QuotaEnforcementService } from './quota-enforcement.service';
import { unifiedHttpException, UnifiedDomainError } from './unified.errors';
import {
  InternalBusinessActionDto,
  InternalQuotaQueryDto,
  InternalRenewalEventDto,
} from './subscription.dto';

const INTERNAL_WRITE_ROLES = ['PLATFORM_OWNER', 'PLATFORM_ADMIN'];

function assertInternalWriteRole(platform: PlatformAuth | undefined, requestId: string): void {
  if (!platform || !INTERNAL_WRITE_ROLES.includes(platform.role)) {
    throw unifiedHttpException(
      new UnifiedDomainError(
        'SUBSCRIPTION_FORBIDDEN',
        'Only PLATFORM_OWNER / PLATFORM_ADMIN may emit trusted SaaS facts',
        403,
      ),
      requestId,
    );
  }
}

/**
 * Trusted internal SaaS fact surface. Merchant sessions CANNOT authenticate
 * here: the frozen PlatformGuard reads the dedicated gcos_platform_session
 * cookie and validates live permissions from the database. All responses stay
 * INTERNAL_SIMULATION until a real Payment Core is integrated.
 */
@ApiTags('Internal Trusted SaaS Facts')
@Controller('internal/saas')
@UseGuards(PlatformGuard)
@RequirePlatform('platform:refund:resolve')
export class InternalSaasController {
  constructor(
    @Inject(SubscriptionService) private readonly subscriptions: SubscriptionService,
    @Inject(UsageService) private readonly usage: UsageService,
    @Inject(QuotaEnforcementService) private readonly quota: QuotaEnforcementService,
  ) {}

  @Post('subscription/renewal-events')
  @ApiOperation({
    operationId: 'internalTrustedRenewalEvent',
    summary: 'Trusted renewal success/failure fact (INTERNAL_SIMULATION only)',
  })
  async renewal(@Body() dto: InternalRenewalEventDto, @Req() req: Request) {
    assertInternalWriteRole(req.platform, req.requestId ?? 'unknown');
    try {
      return ok(
        await this.subscriptions.renewFromTrustedEvent(dto.tenantId, req.platform!.userId, dto),
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('usage/business-actions')
  @ApiOperation({
    operationId: 'internalTrustedBusinessAction',
    summary: 'Meter a successful trusted business action with quota reserve/confirm/release',
  })
  async businessAction(@Body() dto: InternalBusinessActionDto, @Req() req: Request) {
    assertInternalWriteRole(req.platform, req.requestId ?? 'unknown');
    try {
      const result = await this.quota.execute(
        dto.tenantId,
        dto.action,
        dto.businessRef,
        async () => {
          if (dto.simulateFailure) throw new Error('SIMULATED_BUSINESS_FAILURE');
          return { status: 'SUCCESS' as const };
        },
      );
      return ok(result, req.requestId);
    } catch (error) {
      if (error instanceof Error && error.message === 'SIMULATED_BUSINESS_FAILURE') {
        throw unifiedHttpException(
          new UnifiedDomainError('USAGE_INVALID', 'Simulated business action failed', 422),
          req.requestId ?? 'unknown',
        );
      }
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('usage/quota')
  @ApiOperation({
    operationId: 'internalAuthoritativeQuota',
    summary: 'Read server-authoritative quota for a tenant (diagnostic, no client limit)',
  })
  async quotaRead(@Query() query: InternalQuotaQueryDto, @Req() req: Request) {
    assertInternalWriteRole(req.platform, req.requestId ?? 'unknown');
    try {
      return ok(await this.usage.authoritativeQuota(query.tenantId, query), req.requestId);
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
