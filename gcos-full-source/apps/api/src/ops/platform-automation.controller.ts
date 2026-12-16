import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { PlatformGuard, RequirePlatform } from '../platform/platform.guard';
import { OPS_PERMISSIONS, OPS_SUMMARY_PREFIX, OPS_TAG } from './ops.constants';
import { opsHttpException, opsRequestId } from './ops.http';
import { opsForbidden, opsInvalidInput, opsNotFound, opsStateConflict } from './ops.errors';
import { OutboxWorkerService } from './outbox-worker.service';
import { SlaService, type SlaInstanceStatus } from './sla.service';
import { SlaWorkerService } from './sla-worker.service';
import {
  CreateSlaRuleDto,
  SetSlaRuleEnabledDto,
  SlaCompleteDto,
  SlaInstanceListQueryDto,
  StartSlaInstanceDto,
} from './dto/automation.dto';
import { OpsReasonDto } from './dto/ops.dto';

/**
 * Platform automation APIs: automatic Outbox worker health/replay and
 * persistent SLA rules/instances/worker.
 *
 * RBAC uses the dedicated automation bits (migration 0062):
 *   platform:ops:outbox:read / platform:ops:outbox:manage
 *   platform:ops:sla:read    / platform:ops:sla:manage
 * Refund-decision bits are never used to gate infrastructure operations.
 */
@ApiTags(OPS_TAG)
@Controller('platform/ops')
@UseGuards(PlatformGuard)
export class PlatformAutomationController {
  constructor(
    private readonly outboxWorker: OutboxWorkerService,
    private readonly sla: SlaService,
    private readonly slaWorker: SlaWorkerService,
  ) {}

  @Get('outbox/health')
  @RequirePlatform(OPS_PERMISSIONS.OUTBOX_READ)
  @ApiOperation({
    operationId: 'platformOpsOutboxHealth',
    summary: `${OPS_SUMMARY_PREFIX} Outbox 自动 Worker 健康状态与积压`,
  })
  async outboxHealth(@Req() req: Request) {
    return ok(await this.outboxWorker.health(), opsRequestId(req));
  }

  @Post('outbox/worker/run-once')
  @RequirePlatform(OPS_PERMISSIONS.OUTBOX_MUTATE)
  @ApiOperation({
    operationId: 'platformOpsOutboxWorkerRunOnce',
    summary: `${OPS_SUMMARY_PREFIX} 手动触发一次 Outbox Worker 扫描（幂等领取）`,
  })
  async outboxRunOnce(@Req() req: Request) {
    try {
      return ok(await this.outboxWorker.runOnce(), opsRequestId(req));
    } catch {
      throw opsHttpException(opsInvalidInput('Outbox Worker 执行失败'), opsRequestId(req));
    }
  }

  @Get('outbox/:id')
  @RequirePlatform(OPS_PERMISSIONS.OUTBOX_READ)
  @ApiOperation({
    operationId: 'platformOpsOutboxDetail',
    summary: `${OPS_SUMMARY_PREFIX} Outbox 条目详情（含投递尝试列表）`,
  })
  async outboxDetail(@Param('id') id: string, @Req() req: Request) {
    try {
      const entry = await this.outboxWorker.getEntry(id);
      const deliveryAttempts = await this.outboxWorker.listDeliveryAttempts(id);
      return ok({ ...entry, delivery_attempts: deliveryAttempts }, opsRequestId(req));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('OPS_OUTBOX_NOT_FOUND')) {
        throw opsHttpException(opsNotFound('Outbox 条目'), opsRequestId(req));
      }
      throw opsHttpException(err, opsRequestId(req));
    }
  }

  @Post('outbox/:id/replay')
  @RequirePlatform(OPS_PERMISSIONS.OUTBOX_MUTATE)
  @ApiOperation({
    operationId: 'platformOpsOutboxReplay',
    summary: `${OPS_SUMMARY_PREFIX} 死信重放：DEAD_LETTER -> PENDING（v3，数据库侧二次授权）`,
  })
  async outboxReplay(@Param('id') id: string, @Body() dto: OpsReasonDto, @Req() req: Request) {
    // Actor identity comes from the platform session only — never from the body.
    const actorId = req.platform?.userId ?? 'unknown';
    const actorRole = req.platform?.role ?? 'PLATFORM';
    const requestId = opsRequestId(req);
    try {
      const result = await this.outboxWorker.replay(id, dto.reason, actorId, requestId, actorRole);
      return ok({ ...result.entry, audit: result.audit }, requestId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('OPS_OUTBOX_NOT_FOUND')) throw opsHttpException(opsNotFound('Outbox 条目'), requestId);
      if (msg.includes('OPS_OUTBOX_REPLAY_FORBIDDEN')) {
        throw opsHttpException(opsForbidden('平台身份未通过数据库侧授权校验'), requestId);
      }
      if (msg.includes('OPS_OUTBOX_REPLAY_INVALID')) {
        throw opsHttpException(opsInvalidInput('重放理由非法'), requestId);
      }
      if (msg.includes('OPS_OUTBOX_REPLAY_NOT_DEAD_LETTER')) {
        throw opsHttpException(opsStateConflict('NOT_DEAD_LETTER', 'REPLAY'), requestId);
      }
      throw opsHttpException(err, requestId);
    }
  }

  @Get('sla/rules')
  @RequirePlatform(OPS_PERMISSIONS.SLA_READ)
  @ApiOperation({ operationId: 'platformOpsSlaRules', summary: `${OPS_SUMMARY_PREFIX} SLA 规则（版本化）` })
  async slaRules(@Req() req: Request) {
    try {
      return ok(await this.sla.listRules(), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('sla/rules')
  @RequirePlatform(OPS_PERMISSIONS.SLA_MUTATE)
  @ApiOperation({ operationId: 'platformOpsSlaRuleCreate', summary: `${OPS_SUMMARY_PREFIX} 新建 SLA 规则版本` })
  async slaRuleCreate(@Body() dto: CreateSlaRuleDto, @Req() req: Request) {
    try {
      return ok(
        await this.sla.createRuleVersion({
          code: dto.code,
          businessType: dto.business_type,
          triggerEvent: dto.trigger_event,
          durationSeconds: dto.duration_seconds ?? null,
          pauseAllowed: dto.pause_allowed,
          priority: dto.priority,
          warnRatio: dto.warn_percent != null ? dto.warn_percent / 100 : undefined,
          escalationRole: dto.escalation_role ?? null,
          decisionStatus: dto.decision_status,
          enabled: dto.enabled,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('sla/rules/:code/:version/enabled')
  @RequirePlatform(OPS_PERMISSIONS.SLA_MUTATE)
  @ApiOperation({ operationId: 'platformOpsSlaRuleEnable', summary: `${OPS_SUMMARY_PREFIX} 启用/停用 SLA 规则版本` })
  async slaRuleEnable(
    @Param('code') code: string,
    @Param('version', ParseIntPipe) version: number,
    @Body() dto: SetSlaRuleEnabledDto,
    @Req() req: Request,
  ) {
    try {
      return ok(await this.sla.setRuleEnabled(code, version, dto.enabled), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('sla/summary')
  @RequirePlatform(OPS_PERMISSIONS.SLA_READ)
  @ApiOperation({ operationId: 'platformOpsSlaSummary', summary: `${OPS_SUMMARY_PREFIX} SLA 概览` })
  async slaSummary(@Req() req: Request) {
    try {
      return ok(await this.sla.summary(), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('sla/worker/health')
  @RequirePlatform(OPS_PERMISSIONS.SLA_READ)
  @ApiOperation({ operationId: 'platformOpsSlaWorkerHealth', summary: `${OPS_SUMMARY_PREFIX} SLA Worker 健康状态` })
  async slaHealth(@Req() req: Request) {
    return ok(await this.slaWorker.health(), opsRequestId(req));
  }

  @Post('sla/worker/run-once')
  @RequirePlatform(OPS_PERMISSIONS.SLA_MUTATE)
  @ApiOperation({ operationId: 'platformOpsSlaWorkerRunOnce', summary: `${OPS_SUMMARY_PREFIX} 手动触发一次 SLA 扫描` })
  async slaRunOnce(@Req() req: Request) {
    try {
      return ok(await this.slaWorker.runOnce(), opsRequestId(req));
    } catch {
      throw opsHttpException(opsInvalidInput('SLA Worker 执行失败'), opsRequestId(req));
    }
  }

  @Get('sla/instances')
  @RequirePlatform(OPS_PERMISSIONS.SLA_READ)
  @ApiOperation({ operationId: 'platformOpsSlaInstances', summary: `${OPS_SUMMARY_PREFIX} SLA 实例列表` })
  async slaInstances(@Query() query: SlaInstanceListQueryDto, @Req() req: Request) {
    try {
      return ok(
        (await this.sla.listInstances({ status: query.status, tenantId: query.tenant_id })).map((row) => ({
          ...row,
          classification: undefined,
        })),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('sla/instances')
  @RequirePlatform(OPS_PERMISSIONS.SLA_MUTATE)
  @ApiOperation({ operationId: 'platformOpsSlaInstanceStart', summary: `${OPS_SUMMARY_PREFIX} 启动/获取 SLA 计时（幂等）` })
  async slaStart(@Body() dto: StartSlaInstanceDto, @Req() req: Request) {
    try {
      return ok(
        await this.sla.startInstance({
          ruleCode: dto.rule_code,
          businessType: dto.business_type,
          businessRef: dto.business_ref,
          tenantId: dto.tenant_id ?? null,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('sla/instances/:id')
  @RequirePlatform(OPS_PERMISSIONS.SLA_READ)
  @ApiOperation({ operationId: 'platformOpsSlaInstanceDetail', summary: `${OPS_SUMMARY_PREFIX} SLA 实例详情（含事件）` })
  async slaInstance(@Param('id') id: string, @Req() req: Request) {
    try {
      return ok(await this.sla.getInstance(id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('sla/instances/:id/pause')
  @RequirePlatform(OPS_PERMISSIONS.SLA_MUTATE)
  @ApiOperation({ operationId: 'platformOpsSlaPause', summary: `${OPS_SUMMARY_PREFIX} 暂停 SLA 计时` })
  async slaPause(@Param('id') id: string, @Req() req: Request) {
    try {
      return ok(await this.sla.pauseInstance(id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('sla/instances/:id/resume')
  @RequirePlatform(OPS_PERMISSIONS.SLA_MUTATE)
  @ApiOperation({ operationId: 'platformOpsSlaResume', summary: `${OPS_SUMMARY_PREFIX} 恢复 SLA 计时并顺延截止` })
  async slaResume(@Param('id') id: string, @Req() req: Request) {
    try {
      return ok(await this.sla.resumeInstance(id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('sla/instances/:id/complete')
  @RequirePlatform(OPS_PERMISSIONS.SLA_MUTATE)
  @ApiOperation({ operationId: 'platformOpsSlaComplete', summary: `${OPS_SUMMARY_PREFIX} 关闭 SLA 实例（MET/CANCELLED）` })
  async slaComplete(@Param('id') id: string, @Body() dto: SlaCompleteDto, @Req() req: Request) {
    try {
      return ok(await this.sla.completeInstance(id, dto.outcome), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }
}

export type { SlaInstanceStatus };
