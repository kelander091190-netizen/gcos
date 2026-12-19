import { Body, Controller, Get, Inject, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import {
  MerchantOwnerOnly,
  MerchantRoleGuard,
  RequireMerchantPermission,
} from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { CsrfGuard, issueCsrfCookies } from '../common/csrf/csrf.guard';
import { SubscriptionService } from './subscription.service';
import { unifiedHttpException } from './unified.errors';
import {
  CreateTrialSubscriptionDto,
  EntitlementQueryDto,
  PlanChangeDto,
  PlanPreviewDto,
  RenewalIntentDto,
  SubscriptionTransitionDto,
} from './subscription.dto';

/**
 * Merchant subscription surface. Read/write split is enforced by the existing
 * merchant role matrix: only MERCHANT_OWNER holds SETTINGS_MANAGE.
 *
 * P0-02: this surface can only express RENEW_START intent. RENEW_SUCCEEDED is
 * accepted exclusively by the platform-guarded internal controller.
 */
@ApiTags('Merchant Subscription')
@Controller('merchant/subscription')
@UseGuards(SessionGuard)
export class SubscriptionController {
  constructor(@Inject(SubscriptionService) private readonly subscriptions: SubscriptionService) {}

  @Get()
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantSubscriptionCurrent',
    summary: 'Read current subscription',
  })
  async current(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    issueCsrfCookies(res);
    try {
      return ok(await this.subscriptions.get(req.auth!.tenantId), req.requestId);
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post()
  @RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)
  @MerchantOwnerOnly()
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantSubscriptionCreateTrial',
    summary: 'Create trial from the server-authoritative plan catalogue (no charge)',
  })
  async createTrial(@Body() dto: CreateTrialSubscriptionDto, @Req() req: Request) {
    try {
      return ok(
        await this.subscriptions.createTrial(req.auth!.tenantId, req.auth!.userId, dto),
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('transitions')
  @RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)
  @MerchantOwnerOnly()
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantSubscriptionTransition',
    summary: 'Apply one allowed subscription state transition',
  })
  async transition(@Body() dto: SubscriptionTransitionDto, @Req() req: Request) {
    try {
      return ok(
        await this.subscriptions.transition(req.auth!.tenantId, req.auth!.userId, dto),
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('renewals')
  @RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)
  @MerchantOwnerOnly()
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantSubscriptionRenewalIntent',
    summary: 'Start a renewal intent only; success facts come from trusted internal events',
  })
  async requestRenewal(@Body() dto: RenewalIntentDto, @Req() req: Request) {
    try {
      return ok(
        await this.subscriptions.requestRenewalIntent(req.auth!.tenantId, req.auth!.userId, dto),
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('plan-change')
  @RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)
  @MerchantOwnerOnly()
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantSubscriptionPlanChange',
    summary: 'Apply a server-catalogue upgrade/downgrade with entitlement revoke',
  })
  async changePlan(@Body() dto: PlanChangeDto, @Req() req: Request) {
    try {
      return ok(
        await this.subscriptions.changePlan(req.auth!.tenantId, req.auth!.userId, dto),
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('entitlement')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantSubscriptionEntitlement',
    summary: 'Evaluate an entitlement decision for one feature',
  })
  async entitlement(@Query() query: EntitlementQueryDto, @Req() req: Request) {
    try {
      return ok(
        await this.subscriptions.entitlement(req.auth!.tenantId, query.feature, query.at),
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('plan-preview')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantSubscriptionPlanPreview',
    summary: 'Preview a server-catalogue plan change and the entitlements it would drop',
  })
  async preview(@Body() dto: PlanPreviewDto, @Req() req: Request) {
    try {
      return ok(await this.subscriptions.preview(req.auth!.tenantId, dto), req.requestId);
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('events')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantSubscriptionEvents',
    summary: 'Append-only subscription audit trail',
  })
  async events(@Req() req: Request) {
    try {
      return ok(await this.subscriptions.events(req.auth!.tenantId), req.requestId);
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
