import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { RequireHighRiskStepUp } from '../auth/mfa-enforcement.interceptor';
import { PlatformGuard, RequirePlatform } from '../platform/platform.guard';
import { OPS_PERMISSIONS, OPS_SUMMARY_PREFIX, OPS_TAG } from './ops.constants';
import {
  FeatureFlagCreateDto,
  FeatureFlagEvaluationQueryDto,
  FeatureFlagMutationDto,
} from './dto/feature-flag.dto';
import { opsHttpException, opsRequestId } from './ops.http';
import { FeatureFlagService, type FeatureFlagActor } from './feature-flag/feature-flag.service';

/**
 * ADM-006 runtime gate. Reads reuse the frozen 0026 dashboard-read bit; writes
 * reuse the frozen role-manage bit and require an operation-bound MFA step-up
 * ticket. Maker-checker is enforced in FeatureFlagService, not in the DTO.
 */
@ApiTags(OPS_TAG)
@Controller('platform/ops')
@UseGuards(PlatformGuard)
export class FeatureFlagController {
  constructor(private readonly flags: FeatureFlagService) {}

  private actor(req: Request): FeatureFlagActor {
    const userId = req.platform?.userId;
    const role = req.platform?.role;
    if (!userId || !role) {
      throw opsHttpException(new Error('PLATFORM_IDENTITY_REQUIRED'), opsRequestId(req));
    }
    return {
      scope: 'PLATFORM',
      id: userId,
      role,
      permissions: req.platform?.permissions ?? [],
    };
  }

  @Post('feature-flags')
  @RequirePlatform(OPS_PERMISSIONS.FEATURE_FLAG_MUTATE)
  @RequireHighRiskStepUp('feature_flag_change')
  @ApiOperation({
    operationId: 'platformFeatureFlagCreate',
    summary: `${OPS_SUMMARY_PREFIX} 创建 feature flag（默认关闭）`,
  })
  async create(@Body() dto: FeatureFlagCreateDto, @Req() req: Request) {
    try {
      const flag = await this.flags.create(
        {
          key: dto.key,
          description: dto.description,
          module: dto.module,
          kind: dto.kind,
          defaultEnabled: dto.defaultEnabled,
          scopes: dto.scopes ?? [],
          ...(dto.effectiveFrom !== undefined ? { effectiveFrom: dto.effectiveFrom } : {}),
          ...(dto.expiresAt !== undefined ? { expiresAt: dto.expiresAt } : {}),
          reason: dto.reason,
          traceId: opsRequestId(req),
          idempotencyKey: req.idempotencyKey,
        },
        this.actor(req),
      );
      return ok(flag, opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('feature-flags/mutations')
  @RequirePlatform(OPS_PERMISSIONS.FEATURE_FLAG_MUTATE)
  @RequireHighRiskStepUp('feature_flag_change')
  @ApiOperation({
    operationId: 'platformFeatureFlagMutate',
    summary: `${OPS_SUMMARY_PREFIX} feature flag 状态变更（双人批准 + MFA）`,
  })
  async mutate(@Body() dto: FeatureFlagMutationDto, @Req() req: Request) {
    try {
      const flag = await this.flags.mutate(
        {
          key: dto.key,
          action: dto.action,
          expectedVersion: dto.expectedVersion,
          ...(dto.scopes !== undefined ? { scopes: dto.scopes } : {}),
          ...(dto.effectiveFrom !== undefined ? { effectiveFrom: dto.effectiveFrom } : {}),
          ...(dto.expiresAt !== undefined ? { expiresAt: dto.expiresAt } : {}),
          reason: dto.reason,
          traceId: opsRequestId(req),
          idempotencyKey: req.idempotencyKey,
        },
        this.actor(req),
      );
      return ok(flag, opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('feature-flags')
  @RequirePlatform(OPS_PERMISSIONS.FEATURE_FLAG_READ)
  @ApiOperation({
    operationId: 'platformFeatureFlagList',
    summary: `${OPS_SUMMARY_PREFIX} feature flag 列表`,
  })
  async list(@Req() req: Request) {
    try {
      return ok(await this.flags.list(), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('feature-flags/:key/events')
  @RequirePlatform(OPS_PERMISSIONS.AUDIT_READ)
  @ApiOperation({
    operationId: 'platformFeatureFlagEvents',
    summary: `${OPS_SUMMARY_PREFIX} feature flag append-only 事件`,
  })
  async events(@Param('key') key: string, @Req() req: Request) {
    try {
      return ok(await this.flags.events(key), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  /** Acceptance evidence for "kill switch takes effect within target time". */
  @Get('feature-flags/:key/evaluation')
  @RequirePlatform(OPS_PERMISSIONS.FEATURE_FLAG_READ)
  @ApiOperation({
    operationId: 'platformFeatureFlagEvaluation',
    summary: `${OPS_SUMMARY_PREFIX} feature flag 五维 scope 生效验证`,
  })
  async evaluate(
    @Param('key') key: string,
    @Query() query: FeatureFlagEvaluationQueryDto,
    @Req() req: Request,
  ) {
    try {
      return ok(await this.flags.evaluate(key, query), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }
}
