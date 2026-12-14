import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { hashToken } from '../auth/crypto';
import { RequireHighRiskStepUp } from '../auth/mfa-enforcement.interceptor';
import {
  PLATFORM_SESSION_COOKIE,
  PlatformGuard,
  RequirePlatform,
} from '../platform/platform.guard';
import { CommercialPlatformGuard } from '../platform/commercial-platform.guard';
import { PlatformService } from '../platform/platform.service';
import { toRefundView } from './refund.types';
import { RefundDomainError, refundHttpException } from './refund.errors';
import {
  PlatformRefundDecisionDto,
  PlatformRefundReviewDto,
  PlatformRefundSubmitDto,
  PlatformUnknownResolutionDto,
} from './refund.dto';
import { RefundService } from './refund.service';

/** Platform-only refund operations. No merchant decision endpoint exists. */
@ApiTags('Refund / Platform')
@Controller('platform/refunds')
@UseGuards(PlatformGuard, CommercialPlatformGuard)
export class PlatformRefundController {
  constructor(
    private readonly refunds: RefundService,
    private readonly platform: PlatformService,
  ) {}

  private actor(req: Request): string {
    return (
      req.platform?.userId ?? hashToken((req.cookies?.[PLATFORM_SESSION_COOKIE] ?? '') as string)
    );
  }

  @Get()
  @RequirePlatform('platform:refund:read')
  @ApiOperation({ operationId: 'platformRefundList', summary: 'List refunds (platform read-only)' })
  async list(@Req() req: Request, @Query('tenantId') tenantId?: string) {
    const requestId = req.requestId ?? 'unknown';
    try {
      // The dedicated platform refund reader role requires a separate DB role
      // and GUC that are not authorized in this phase. Enumerate tenants via
      // the existing permission-gated platform function, then read each
      // tenant's refunds through the validated tenant-scoped DEFINER path.
      const merchants = (await this.platform.merchants(
        hashToken((req.cookies?.[PLATFORM_SESSION_COOKIE] ?? '') as string),
        '',
      )) as Array<{ id: string }> | null;
      const visibleTenantIds = (merchants ?? []).map((m) => String(m.id)).filter(Boolean);
      // Phase 17 P1 / RISK-08: a client-supplied tenantId must be within the
      // platform session's visible merchant set. Previously it bypassed the
      // merchants() enumeration, letting a low-privilege reader query any tenant.
      if (tenantId && !visibleTenantIds.includes(tenantId)) {
        throw new RefundDomainError(
          'REFUND_FORBIDDEN',
          'Tenant is outside the platform reviewer scope',
          403,
        );
      }
      const tenantIds = tenantId ? [tenantId] : visibleTenantIds;
      const rows = [];
      for (const id of tenantIds) {
        rows.push(...(await this.refunds.listForTenant(id)));
      }
      return ok(rows.map(toRefundView), requestId);
    } catch (error) {
      throw refundHttpException(error, requestId);
    }
  }

  @Get(':refundId/result')
  @RequirePlatform('platform:refund:read')
  @ApiOperation({ operationId: 'platformRefundResult', summary: 'Query refund result' })
  async result(@Req() req: Request, @Param('refundId') refundId: string) {
    const requestId = req.requestId ?? 'unknown';
    try {
      const record = await this.refunds.get(refundId);
      if (!record) throw new RefundDomainError('REFUND_NOT_FOUND', 'Refund not found', 404);
      return ok(toRefundView(record), requestId);
    } catch (error) {
      throw refundHttpException(error, requestId);
    }
  }

  @Post(':refundId/review')
  @RequirePlatform('platform:refund:decide')
  @ApiOperation({ operationId: 'platformRefundReview', summary: 'Move refund to UNDER_REVIEW' })
  async review(
    @Req() req: Request,
    @Param('refundId') refundId: string,
    @Body() dto: PlatformRefundReviewDto,
  ) {
    const requestId = req.requestId ?? 'unknown';
    try {
      await this.platform.verifyStepUp(req.platform!.userId, dto.confirmPassword);
      const record = await this.refunds.startReview({
        refundId,
        actorId: this.actor(req),
        reasonCode: 'PLATFORM_REVIEW_STARTED',
      });
      return ok(toRefundView(record), requestId);
    } catch (error) {
      throw refundHttpException(error, requestId);
    }
  }

  @Post(':refundId/decision')
  @RequireHighRiskStepUp('large_refund')
  @RequirePlatform('platform:refund:decide')
  @ApiOperation({
    operationId: 'platformRefundDecision',
    summary: 'Approve/reject refund (platform only)',
  })
  async decision(
    @Req() req: Request,
    @Param('refundId') refundId: string,
    @Body() dto: PlatformRefundDecisionDto,
  ) {
    const requestId = req.requestId ?? 'unknown';
    try {
      await this.platform.verifyStepUp(req.platform!.userId, dto.confirmPassword);
      const record = await this.refunds.decide({
        refundId,
        decision: dto.decision,
        reasonCode: dto.reasonCode,
        actorId: this.actor(req),
        expectedGeneration: dto.expectedGeneration,
      });
      return ok(toRefundView(record), requestId);
    } catch (error) {
      throw refundHttpException(error, requestId);
    }
  }

  @Post(':refundId/submit')
  @RequireHighRiskStepUp('large_refund')
  @RequirePlatform('platform:refund:submit')
  @ApiOperation({
    operationId: 'platformRefundSubmit',
    summary: 'Submit Mock refund and confirm result',
  })
  async submit(
    @Req() req: Request,
    @Param('refundId') refundId: string,
    @Body() dto: PlatformRefundSubmitDto,
  ) {
    const requestId = req.requestId ?? 'unknown';
    try {
      await this.platform.verifyStepUp(req.platform!.userId, dto.confirmPassword);
      const result = await this.refunds.executeMockRefund({
        refundId,
        scenario: dto.scenario,
        actorId: this.actor(req),
        expectedGeneration: dto.expectedGeneration,
      });
      return ok(
        {
          ...toRefundView(result.record),
          duplicate: result.duplicate,
          conflict: result.conflict,
          mockReasonCode: result.mockResult.reasonCode,
        },
        requestId,
      );
    } catch (error) {
      throw refundHttpException(error, requestId);
    }
  }

  @Post(':refundId/resolve-unknown')
  @RequirePlatform('platform:refund:resolve')
  @ApiOperation({
    operationId: 'platformRefundResolveUnknown',
    summary: 'Resolve UNKNOWN with authoritative evidence',
  })
  async resolveUnknown(
    @Req() req: Request,
    @Param('refundId') refundId: string,
    @Body() dto: PlatformUnknownResolutionDto,
  ) {
    const requestId = req.requestId ?? 'unknown';
    try {
      await this.platform.verifyStepUp(req.platform!.userId, dto.confirmPassword);
      const record = await this.refunds.resolveUnknown({
        refundId,
        resolution: dto.resolution,
        evidenceSha256: dto.evidenceSha256,
        reasonCode: dto.reasonCode,
        actorId: this.actor(req),
        expectedGeneration: dto.expectedGeneration,
      });
      return ok(toRefundView(record), requestId);
    } catch (error) {
      throw refundHttpException(error, requestId);
    }
  }
}
