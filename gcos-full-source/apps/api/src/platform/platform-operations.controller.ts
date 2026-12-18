import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequireHighRiskStepUp } from '../auth/mfa-enforcement.interceptor';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { hashToken } from '../auth/crypto';
import { apiError } from '../common/api-error';
import { PLATFORM_SESSION_COOKIE, RequirePlatform } from './platform.guard';
import { CommercialPlatformGuard } from './commercial-platform.guard';
import { PlatformOperationsService } from './platform-operations.service';
import { PlatformService } from './platform.service';

/** Platform operations assembled from existing controlled DEFINER functions. */
@ApiTags('Platform Operations')
@Controller('platform')
@UseGuards(CommercialPlatformGuard)
export class PlatformOperationsController {
  constructor(
    private readonly operations: PlatformOperationsService,
    private readonly platform: PlatformService,
  ) {}

  private token(req: Request): string {
    return hashToken((req.cookies?.[PLATFORM_SESSION_COOKIE] ?? '') as string);
  }

  @Get('orders/:orderNo/detail')
  @RequirePlatform('platform:order:read')
  @ApiOperation({
    operationId: 'platformOrderDetail',
    summary: 'Platform order detail with delivery state',
  })
  async orderDetail(@Param('orderNo') orderNo: string, @Req() req: Request) {
    return ok(await this.operations.orderDetail(this.token(req), orderNo), req.requestId);
  }

  @Get('ledger')
  @RequirePlatform('platform:ledger:read')
  @ApiOperation({
    operationId: 'platformLedgerIndex',
    summary: 'Read-only financial event and refund index',
  })
  async ledger(@Req() req: Request) {
    return ok(await this.operations.ledgerIndex(this.token(req)), req.requestId);
  }

  @Get('risk')
  @RequirePlatform('platform:risk:read')
  @ApiOperation({ operationId: 'platformRisk', summary: 'Operational exception and risk index' })
  async risk(@Req() req: Request) {
    return ok(await this.operations.risk(this.token(req)), req.requestId);
  }

  /** Migration 0026 M26-B: dedicated platform ledger projection (read-only). */
  @Get('ledger/projection')
  @RequirePlatform('platform:ledger:read')
  @ApiOperation({
    operationId: 'platformLedgerProjection',
    summary: 'Read-only ledger event/journal projection',
  })
  async ledgerProjection(
    @Req() req: Request,
    @Query('afterEvents') afterEvents?: string,
    @Query('afterJournals') afterJournals?: string,
  ) {
    return ok(
      await this.operations.platformLedger(
        this.token(req),
        100,
        afterEvents ?? null,
        afterJournals ?? null,
      ),
      req.requestId,
    );
  }

  /** Migration 0026 M26-A: KYB review list (token-hash DEFINER). */
  @Get('merchant-reviews')
  @RequirePlatform('platform:merchant:read')
  @ApiOperation({
    operationId: 'platformMerchantReviews',
    summary: 'List merchant KYB review states',
  })
  async merchantReviews(@Req() req: Request) {
    return ok(await this.operations.merchantReviews(this.token(req), 100), req.requestId);
  }

  /**
   * Migration 0026 M26-A: KYB decision. Requires password step-up; the SQL
   * function independently enforces the PENDING->* transition whitelist and
   * writes an append-only PLATFORM audit line. APPROVED never auto-activates
   * the merchant (operational status stays authoritative).
   */
  @Post('merchant-reviews/:tenantId/decide')
  @RequireHighRiskStepUp('merchant_review_decision')
  @RequirePlatform('platform:merchant:suspend')
  @ApiOperation({
    operationId: 'platformMerchantReviewDecide',
    summary: 'Decide a merchant KYB review',
  })
  async decideMerchantReview(
    @Param('tenantId') tenantId: string,
    @Body() dto: { decision: string; reasonCode?: string; confirmPassword: string },
    @Req() req: Request,
  ) {
    const actorId = req.platform?.userId;
    if (!actorId) {
      throw new UnauthorizedException(
        JSON.stringify(
          apiError('PLATFORM_UNAUTHENTICATED', 'Platform actor required', req.requestId),
        ),
      );
    }
    await this.platform.verifyStepUp(actorId, dto?.confirmPassword ?? '');
    const result = await this.operations.decideMerchantReview(
      this.token(req),
      tenantId,
      dto.decision,
      dto.reasonCode ?? '',
      actorId,
    );
    return ok(result, req.requestId);
  }
}
