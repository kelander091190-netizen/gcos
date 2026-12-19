import { Body, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { PlatformGuard, RequirePlatform } from '../platform/platform.guard';
import { CapabilityRegistryService } from './capability/capability-registry.service';
import {
  CapabilityQueryDto,
  DependencyCheckQueryDto,
  RecoveryDrillDto,
  RiskQueueQueryDto,
  RiskScoreDto,
  SetCapabilityDto,
} from './dto/internal-ops.dto';
import { DependencyCheckService } from './health/dependency-check.service';
import { OPS_PERMISSIONS, OPS_SUMMARY_PREFIX, OPS_TAG } from './ops.constants';
import { opsDependencyUnavailable } from './ops.errors';
import { opsHttpException, opsRequestId } from './ops.http';
import { RecoveryDrillService } from './durability/recovery-drill.service';
import { RiskQueueService, scoreRisk } from './risk/risk-rule.service';

/**
 * OPS-001 / OPS-004 / ADM-003 / ADM-005 internal capability APIs.
 * Every endpoint uses an existing frozen permission bit; no new DB bit is
 * invented. No production target or external channel is accepted.
 */
@ApiTags(OPS_TAG)
@Controller('platform/ops')
@UseGuards(PlatformGuard)
export class OpsInternalController {
  constructor(
    private readonly dependencies: DependencyCheckService,
    private readonly drills: RecoveryDrillService,
    private readonly capabilities: CapabilityRegistryService,
    private readonly riskQueue: RiskQueueService,
  ) {}

  @Get('health/dependencies')
  @RequirePlatform(OPS_PERMISSIONS.NOTIFICATION_READ)
  @ApiOperation({
    operationId: 'platformOpsDependencies',
    summary: `${OPS_SUMMARY_PREFIX} 真实依赖探测（DB/Redis），非无条件 ready`,
  })
  async dependenciesCheck(@Query() query: DependencyCheckQueryDto, @Req() req: Request) {
    const report = await this.dependencies.check(query.timeout_ms);
    if (!report.ok) {
      throw opsHttpException(
        opsDependencyUnavailable(
          `${report.dependencies.database.status}/${report.dependencies.redis.status}`,
        ),
        opsRequestId(req),
      );
    }
    return ok(report, opsRequestId(req));
  }

  @Get('recovery-drill/evidence')
  @RequirePlatform(OPS_PERMISSIONS.ADMIN_READ)
  @ApiOperation({
    operationId: 'platformOpsRecoveryDrillEvidence',
    summary: `${OPS_SUMMARY_PREFIX} 内部恢复演练证据列表（非生产灾备）`,
  })
  drillEvidence(@Req() req: Request) {
    return ok(this.drills.list(), opsRequestId(req));
  }

  @Post('recovery-drill/run')
  @RequirePlatform(OPS_PERMISSIONS.ADMIN_MUTATE)
  @ApiOperation({
    operationId: 'platformOpsRecoveryDrillRun',
    summary: `${OPS_SUMMARY_PREFIX} 执行一次内部 outbox 恢复演练并留存证据`,
  })
  runDrill(@Body() dto: RecoveryDrillDto, @Req() req: Request) {
    try {
      return ok(this.drills.run(dto.drill_id, dto.notes), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('capabilities')
  @RequirePlatform(OPS_PERMISSIONS.SETTINGS_READ)
  @ApiOperation({
    operationId: 'platformOpsCapabilities',
    summary: `${OPS_SUMMARY_PREFIX} 国家政策与 capability registry（仅内部决策记录）`,
  })
  listCapabilities(@Query() query: CapabilityQueryDto, @Req() req: Request) {
    try {
      const policy = query.country ? this.capabilities.country(query.country) : null;
      return ok(
        policy
          ? { policies: [policy] }
          : { policies: this.capabilities.listCountries() },
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('capabilities/decision')
  @RequirePlatform(OPS_PERMISSIONS.ADMIN_MUTATE)
  @ApiOperation({
    operationId: 'platformOpsCapabilityDecision',
    summary: `${OPS_SUMMARY_PREFIX} 记录内部能力决策（不会启用真实渠道）`,
  })
  capabilityDecision(
    @Query() query: CapabilityQueryDto,
    @Body() dto: SetCapabilityDto,
    @Req() req: Request,
  ) {
    try {
      return ok(
        this.capabilities.setCapability({
          country: query.country,
          capability: dto.capability,
          decision: dto.decision,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('risk/score')
  @RequirePlatform(OPS_PERMISSIONS.RISK_READ)
  @ApiOperation({
    operationId: 'platformOpsRiskScore',
    summary: `${OPS_SUMMARY_PREFIX} 确定性风险评分（仅内部复核，不执行处置）`,
  })
  riskScore(@Body() dto: RiskScoreDto, @Req() req: Request) {
    try {
      return ok(
        scoreRisk({
          subjectType: dto.subject_type,
          subjectId: dto.subject_id,
          disputeCount: dto.dispute_count,
          slaBreachCount: dto.sla_breach_count,
          outboxDeadLetterCount: dto.outbox_dead_letter_count,
          merchantRiskBand: dto.merchant_risk_band,
          identityVerified: dto.identity_verified,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('risk/queue')
  @RequirePlatform(OPS_PERMISSIONS.RISK_READ)
  @ApiOperation({
    operationId: 'platformOpsRiskQueue',
    summary: `${OPS_SUMMARY_PREFIX} 内部风险复核队列`,
  })
  listRiskQueue(@Query() query: RiskQueueQueryDto, @Req() req: Request) {
    return ok(
      this.riskQueue.list({ severity: query.severity, limit: query.limit }),
      opsRequestId(req),
    );
  }

  @Post('risk/queue')
  @RequirePlatform(OPS_PERMISSIONS.ADMIN_MUTATE)
  @ApiOperation({
    operationId: 'platformOpsRiskQueueEnqueue',
    summary: `${OPS_SUMMARY_PREFIX} 将评分对象加入内部复核队列`,
  })
  enqueueRisk(@Body() dto: RiskScoreDto, @Req() req: Request) {
    try {
      return ok(
        this.riskQueue.enqueue({
          subjectType: dto.subject_type,
          subjectId: dto.subject_id,
          disputeCount: dto.dispute_count,
          slaBreachCount: dto.sla_breach_count,
          outboxDeadLetterCount: dto.outbox_dead_letter_count,
          merchantRiskBand: dto.merchant_risk_band,
          identityVerified: dto.identity_verified,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }
}
