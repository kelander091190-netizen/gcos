import {
  Body,
  Controller,
  Get,
  Optional,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { RequirePlatform, PlatformGuard } from '../platform/platform.guard';
import { RequireHighRiskStepUp } from '../auth/mfa-enforcement.interceptor';
import { OPS_PERMISSIONS, OPS_SUMMARY_PREFIX, OPS_TAG, type PlatformRole } from './ops.constants';
import {
  DisputeLinkTenantDto,
  DisputeResolveDto,
  OpsReasonDto,
  OutboxListQueryDto,
  OutboxRelayDto,
  PlatformSettingDto,
  PlatformUserRoleDto,
  PlatformUserStatusDto,
  TicketAssignDto,
  TicketReplyDto,
} from './dto/ops.dto';
import { PlatformAdminService } from './ops.admin.service';
import { OpsAuditService } from './ops.audit';
import { DisputeService } from './ops.dispute.service';
import { opsForbidden } from './ops.errors';
import { opsHttpException, opsRequestId } from './ops.http';
import { NotificationCenterService } from './ops.notification';
import { TicketService } from './ops.ticket.service';
import { platformActor, type OpsActor } from './ops.types';
import { platformInboxPrincipal, resolvePlatformRecipient } from './ops.platform-recipient';
import { OpsAtomicService } from './persistence/ops-atomic.service';
import { OpsTaskService, type OpsTaskState } from './ops-task.service';
import { OpsTaskAssignDto, OpsTaskListQueryDto } from './dto/ops-task.dto';

/**
 * Platform internal ops. Permissions are REUSED migration-0026 bits via the
 * frozen PlatformGuard. No new permission bit is introduced.
 */
@ApiTags(OPS_TAG)
@Controller('platform/ops')
@UseGuards(PlatformGuard)
export class PlatformOpsController {
  constructor(
    private readonly disputes: DisputeService,
    private readonly tickets: TicketService,
    private readonly notifications: NotificationCenterService,
    private readonly admin: PlatformAdminService,
    private readonly audit: OpsAuditService,
    @Optional() private readonly atomic?: OpsAtomicService,
    @Optional() private readonly taskCenter?: OpsTaskService,
  ) {}

  private actor(req: Request): OpsActor {
    const userId = req.platform?.userId;
    const role = req.platform?.role;
    if (!userId || !role) throw opsHttpException(opsForbidden('需要平台身份'), opsRequestId(req));
    return platformActor(userId, role);
  }

  /* ----------------------------- Disputes ----------------------------- */

  @Get('disputes')
  @RequirePlatform(OPS_PERMISSIONS.DISPUTE_READ)
  @ApiOperation({
    operationId: 'platformOpsDisputeList',
    summary: `${OPS_SUMMARY_PREFIX} 平台争议列表`,
  })
  listDisputes(@Req() req: Request) {
    try {
      return ok(this.disputes.list(), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('disputes/:id')
  @RequirePlatform(OPS_PERMISSIONS.DISPUTE_READ)
  @ApiOperation({
    operationId: 'platformOpsDisputeGet',
    summary: `${OPS_SUMMARY_PREFIX} 平台争议复核详情`,
  })
  getDispute(@Param('id') id: string, @Req() req: Request) {
    try {
      return ok(this.disputes.get(id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('disputes/:id/link-tenant')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW)
  @ApiOperation({
    operationId: 'platformOpsDisputeLinkTenant',
    summary: `${OPS_SUMMARY_PREFIX} 平台关联争议商户（商户 tenant 仅从会话派生）`,
  })
  linkTenant(@Param('id') id: string, @Body() dto: DisputeLinkTenantDto, @Req() req: Request) {
    try {
      return ok(
        this.disputes.linkTenant({
          id,
          actor: this.actor(req),
          tenantId: dto.tenantId,
          reason: dto.reason,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('disputes/:id/request-evidence')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW)
  @ApiOperation({
    operationId: 'platformOpsDisputeRequestEvidence',
    summary: `${OPS_SUMMARY_PREFIX} 平台要求补充证据`,
  })
  requestEvidence(@Param('id') id: string, @Body() dto: OpsReasonDto, @Req() req: Request) {
    try {
      return ok(
        this.disputes.requestEvidence({
          id,
          actor: this.actor(req),
          reason: dto.reason,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('disputes/:id/under-review')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW)
  @ApiOperation({
    operationId: 'platformOpsDisputeUnderReview',
    summary: `${OPS_SUMMARY_PREFIX} 平台进入复核`,
  })
  underReview(@Param('id') id: string, @Body() dto: OpsReasonDto, @Req() req: Request) {
    try {
      return ok(
        this.disputes.underReview({
          id,
          actor: this.actor(req),
          reason: dto.reason,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('disputes/:id/resolve')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_DECIDE)
  @ApiOperation({
    operationId: 'platformOpsDisputeResolve',
    summary: `${OPS_SUMMARY_PREFIX} 平台裁决争议（终态不可变）`,
  })
  async resolve(@Param('id') id: string, @Body() dto: DisputeResolveDto, @Req() req: Request) {
    try {
      const actor = this.actor(req);
      if (this.atomic?.isPostgres()) {
        return ok(
          await this.atomic.transitionDispute({
            operation: 'DISPUTE_STATUS',
            actor,
            tenantId: null,
            targetId: id,
            nextStatus: dto.decision,
            reason: dto.reason,
            requestId: req.requestId,
            idempotencyKey: req.idempotencyKey,
            notification: {
              dedupeKey: `platform-dispute-resolve:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: resolvePlatformRecipient(this.actor(req)),
              type: 'DISPUTE_RESOLVED',
              title: `争议 ${id} 已裁决`,
              body: dto.reason,
              sourceId: id,
            },
          }),
          opsRequestId(req),
        );
      }
      return ok(
        this.disputes.resolve({
          id,
          actor,
          decision: dto.decision,
          reason: dto.reason,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('disputes/:id/close')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_DECIDE)
  @ApiOperation({
    operationId: 'platformOpsDisputeClose',
    summary: `${OPS_SUMMARY_PREFIX} 平台关闭争议（终态不可变）`,
  })
  async close(@Param('id') id: string, @Body() dto: OpsReasonDto, @Req() req: Request) {
    try {
      const actor = this.actor(req);
      if (this.atomic?.isPostgres()) {
        return ok(
          await this.atomic.transitionDispute({
            operation: 'DISPUTE_STATUS',
            actor,
            tenantId: null,
            targetId: id,
            nextStatus: 'CLOSED',
            reason: dto.reason,
            requestId: req.requestId,
            idempotencyKey: req.idempotencyKey,
            notification: {
              dedupeKey: `platform-dispute-close:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: resolvePlatformRecipient(this.actor(req)),
              type: 'DISPUTE_CLOSED',
              title: `争议 ${id} 已关闭`,
              body: dto.reason,
              sourceId: id,
            },
          }),
          opsRequestId(req),
        );
      }
      return ok(
        this.disputes.close({
          id,
          actor,
          reason: dto.reason,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  /* ------------------------------ Tickets ----------------------------- */

  @Get('tickets')
  @RequirePlatform(OPS_PERMISSIONS.TICKET_READ)
  @ApiOperation({
    operationId: 'platformOpsTicketList',
    summary: `${OPS_SUMMARY_PREFIX} 平台工单列表`,
  })
  async listTickets(@Req() req: Request) {
    try {
      return ok(await this.tickets.listRead(), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('tickets/:id')
  @RequirePlatform(OPS_PERMISSIONS.TICKET_READ)
  @ApiOperation({
    operationId: 'platformOpsTicketGet',
    summary: `${OPS_SUMMARY_PREFIX} 平台工单详情`,
  })
  async getTicket(@Param('id') id: string, @Req() req: Request) {
    try {
      return ok(await this.tickets.getRead(id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('tickets/:id/assign')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW)
  @ApiOperation({
    operationId: 'platformOpsTicketAssign',
    summary: `${OPS_SUMMARY_PREFIX} 平台分派工单`,
  })
  assign(@Param('id') id: string, @Body() dto: TicketAssignDto, @Req() req: Request) {
    try {
      return ok(
        this.tickets.assign({ id, actor: this.actor(req), assigneeId: dto.assigneeId }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('tickets/:id/start')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW)
  @ApiOperation({
    operationId: 'platformOpsTicketStart',
    summary: `${OPS_SUMMARY_PREFIX} 平台开始处理工单`,
  })
  start(@Param('id') id: string, @Req() req: Request) {
    try {
      return ok(this.tickets.startProgress({ id, actor: this.actor(req) }), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('tickets/:id/reply')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW)
  @ApiOperation({
    operationId: 'platformOpsTicketReply',
    summary: `${OPS_SUMMARY_PREFIX} 平台回复工单`,
  })
  async reply(@Param('id') id: string, @Body() dto: TicketReplyDto, @Req() req: Request) {
    try {
      const actor = this.actor(req);
      if (this.atomic?.isPostgres()) {
        return ok(
          await this.atomic.replyTicket({
            operation: 'TICKET_REPLY',
            actor,
            tenantId: null,
            targetId: id,
            body: dto.body,
            requestId: req.requestId,
            idempotencyKey: req.idempotencyKey,
            notification: {
              dedupeKey: `platform-ticket-reply:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: resolvePlatformRecipient(this.actor(req)),
              type: 'TICKET_REPLY',
              title: `工单 ${id} 平台回复`,
              body: '平台回复了工单',
              sourceId: id,
            },
          }),
          opsRequestId(req),
        );
      }
      return ok(
        this.tickets.reply({
          id,
          actor,
          body: dto.body,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('tickets/:id/resolve')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW)
  @ApiOperation({
    operationId: 'platformOpsTicketResolve',
    summary: `${OPS_SUMMARY_PREFIX} 平台办结工单`,
  })
  resolveTicket(@Param('id') id: string, @Body() dto: OpsReasonDto, @Req() req: Request) {
    try {
      return ok(
        this.tickets.resolve({
          id,
          actor: this.actor(req),
          reason: dto.reason,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('tickets/:id/close')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW)
  @ApiOperation({
    operationId: 'platformOpsTicketClose',
    summary: `${OPS_SUMMARY_PREFIX} 平台关闭工单`,
  })
  closeTicket(@Param('id') id: string, @Body() dto: OpsReasonDto, @Req() req: Request) {
    try {
      return ok(
        this.tickets.close({
          id,
          actor: this.actor(req),
          reason: dto.reason,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('tickets/:id/reopen')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW)
  @ApiOperation({
    operationId: 'platformOpsTicketReopen',
    summary: `${OPS_SUMMARY_PREFIX} 平台重开工单`,
  })
  async reopenTicket(@Param('id') id: string, @Body() dto: OpsReasonDto, @Req() req: Request) {
    try {
      const actor = this.actor(req);
      if (this.atomic?.isPostgres()) {
        return ok(
          await this.atomic.reopenTicket({
            operation: 'TICKET_REOPEN',
            actor,
            tenantId: null,
            targetId: id,
            reason: dto.reason,
            requestId: req.requestId,
            idempotencyKey: req.idempotencyKey,
            notification: {
              dedupeKey: `platform-ticket-reopen:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: resolvePlatformRecipient(this.actor(req)),
              type: 'TICKET_REOPENED',
              title: `工单 ${id} 平台重开`,
              body: dto.reason,
              sourceId: id,
            },
          }),
          opsRequestId(req),
        );
      }
      return ok(
        this.tickets.reopen({
          id,
          actor,
          reason: dto.reason,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  /* --------------------------- Notifications -------------------------- */

  @Get('notifications')
  @RequirePlatform(OPS_PERMISSIONS.NOTIFICATION_READ)
  @ApiOperation({
    operationId: 'platformOpsNotifications',
    summary: `${OPS_SUMMARY_PREFIX} 平台通知列表`,
  })
  listNotifications(@Req() req: Request) {
    try {
      // Phase31 Fix #6: per-user platform inbox from the server-resolved session.
      return ok(
        this.notifications.list('PLATFORM', platformInboxPrincipal(req.platform?.userId)),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('notifications/unread')
  @RequirePlatform(OPS_PERMISSIONS.NOTIFICATION_READ)
  @ApiOperation({
    operationId: 'platformOpsNotificationsUnread',
    summary: `${OPS_SUMMARY_PREFIX} 平台未读通知`,
  })
  unread(@Req() req: Request) {
    try {
      return ok(
        this.notifications.listUnread('PLATFORM', platformInboxPrincipal(req.platform?.userId)),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('notifications/:id/read')
  @RequirePlatform(OPS_PERMISSIONS.NOTIFICATION_READ)
  @ApiOperation({
    operationId: 'platformOpsNotificationRead',
    summary: `${OPS_SUMMARY_PREFIX} 平台标记通知已读`,
  })
  async markRead(@Param('id') id: string, @Req() req: Request) {
    try {
      if (this.atomic?.isPostgres()) {
        return ok(
          await this.atomic.markNotificationRead({
            operation: 'NOTIFICATION_READ',
            actor: this.actor(req),
            tenantId: null,
            targetId: id,
            requestId: req.requestId,
            idempotencyKey: req.idempotencyKey,
            notification: {
              dedupeKey: `platform-notification-read:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: resolvePlatformRecipient(this.actor(req)),
              type: 'NOTIFICATION_READ',
              title: '平台通知已读',
              body: `通知 ${id} 已读`,
              sourceId: id,
            },
          }),
          opsRequestId(req),
        );
      }
      return ok(
        this.notifications.markRead(
          id,
          'PLATFORM',
          platformInboxPrincipal(req.platform?.userId),
        ),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  /* --------------------------- Outbox -------------------------------- */

  @Get('outbox')
  @RequirePlatform(OPS_PERMISSIONS.OUTBOX_READ)
  @ApiOperation({
    operationId: 'platformOpsOutboxList',
    summary: `${OPS_SUMMARY_PREFIX} 平台 outbox 列表（可按状态过滤）`,
  })
  listOutbox(@Query() query: OutboxListQueryDto, @Req() req: Request) {
    try {
      return ok(this.notifications.listOutbox(query.status), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('outbox/relay')
  @RequirePlatform(OPS_PERMISSIONS.OUTBOX_MUTATE)
  @ApiOperation({
    operationId: 'platformOpsOutboxRelay',
    summary: `${OPS_SUMMARY_PREFIX} 批量 relay PENDING outbox（服务端限制 batch，NOOP sink）`,
  })
  relayOutbox(@Body() dto: OutboxRelayDto, @Req() req: Request) {
    try {
      return ok(
        this.notifications.relayOutbox(
          dto.limit ?? 100,
          this.actor(req),
          req.requestId,
          dto.reason,
        ),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('outbox/:id/retry')
  @RequirePlatform(OPS_PERMISSIONS.OUTBOX_MUTATE)
  @ApiOperation({
    operationId: 'platformOpsOutboxRetry',
    summary: `${OPS_SUMMARY_PREFIX} 单条重试 PENDING/DEAD_LETTER（SENT 不可倒退）`,
  })
  retryOutbox(@Param('id') id: string, @Body() dto: OpsReasonDto, @Req() req: Request) {
    try {
      return ok(
        this.notifications.retryOutbox(id, this.actor(req), req.requestId, dto.reason),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  /* -------------------------- Platform admin -------------------------- */

  @Get('users')
  @RequirePlatform(OPS_PERMISSIONS.ADMIN_READ)
  @ApiOperation({
    operationId: 'platformOpsUsers',
    summary: `${OPS_SUMMARY_PREFIX} 平台用户只读列表`,
  })
  users(@Req() req: Request) {
    try {
      return ok(this.admin.listUsers(), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('users/:id/status')
  @RequirePlatform(OPS_PERMISSIONS.ADMIN_MUTATE)
  @ApiOperation({
    operationId: 'platformOpsUserStatus',
    summary: `${OPS_SUMMARY_PREFIX} OWNER-only 变更用户状态（env 门控）`,
  })
  userStatus(@Param('id') id: string, @Body() dto: PlatformUserStatusDto, @Req() req: Request) {
    try {
      return ok(
        this.admin.changeUserStatus(
          id,
          dto.status,
          dto.reason,
          this.actor(req),
          process.env,
          req.requestId,
        ),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('users/:id/role')
  @RequireHighRiskStepUp('privilege_elevation')
  @RequirePlatform(OPS_PERMISSIONS.ADMIN_MUTATE)
  @ApiOperation({
    operationId: 'platformOpsUserRole',
    summary: `${OPS_SUMMARY_PREFIX} OWNER-only 变更用户角色（env 门控）`,
  })
  userRole(@Param('id') id: string, @Body() dto: PlatformUserRoleDto, @Req() req: Request) {
    try {
      return ok(
        this.admin.changeUserRole(
          id,
          dto.role as PlatformRole,
          dto.reason,
          this.actor(req),
          process.env,
          req.requestId,
        ),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('roles')
  @RequirePlatform(OPS_PERMISSIONS.ADMIN_READ)
  @ApiOperation({
    operationId: 'platformOpsRoles',
    summary: `${OPS_SUMMARY_PREFIX} 平台角色与 0026 权限位只读列表`,
  })
  roles(@Req() req: Request) {
    try {
      return ok(this.admin.listRoles(), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('settings')
  @RequirePlatform(OPS_PERMISSIONS.SETTINGS_READ)
  @ApiOperation({
    operationId: 'platformOpsSettings',
    summary: `${OPS_SUMMARY_PREFIX} 系统配置只读列表`,
  })
  settings(@Req() req: Request) {
    try {
      return ok(this.admin.listSettings(), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Put('settings/:key')
  @RequirePlatform(OPS_PERMISSIONS.ADMIN_MUTATE)
  @ApiOperation({
    operationId: 'platformOpsSettingPut',
    summary: `${OPS_SUMMARY_PREFIX} OWNER-only 写入系统配置（敏感键拒绝，env 门控）`,
  })
  putSetting(@Param('key') key: string, @Body() dto: PlatformSettingDto, @Req() req: Request) {
    try {
      return ok(
        this.admin.setSetting(
          key,
          dto.value,
          dto.reason,
          this.actor(req),
          process.env,
          req.requestId,
        ),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('audit')
  @RequirePlatform(OPS_PERMISSIONS.AUDIT_READ)
  @ApiOperation({
    operationId: 'platformOpsAudit',
    summary: `${OPS_SUMMARY_PREFIX} 内部运营 append-only 审计条目`,
  })
  auditList(@Req() req: Request) {
    try {
      return ok(this.audit.list(), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  /* ----------------------------- Task centre (real 0048 ops_task) ----------------------------- */

  private requireTaskCenter(req: Request): OpsTaskService {
    if (!this.taskCenter) throw opsHttpException(opsForbidden('任务中心未接线'), opsRequestId(req));
    return this.taskCenter;
  }

  @Get('tasks')
  @RequirePlatform(OPS_PERMISSIONS.DISPUTE_READ)
  @ApiOperation({
    operationId: 'platformOpsTasks',
    summary: `${OPS_SUMMARY_PREFIX} 平台任务中心列表（真实 0048 ops_task，含 SLA 超时标识）`,
  })
  async tasks(@Req() req: Request, @Query() query: OpsTaskListQueryDto) {
    try {
      const service = this.requireTaskCenter(req);
      return ok(
        await service.list(this.actor(req), {
          state: query.state,
          priority: query.priority,
          assigneeRef: query.assigneeRef,
          // Strictly validated integers (400 on any non-canonical input); no
          // Number() coercion happens here.
          limit: query.limit,
          offset: query.offset,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('tasks/:id')
  @RequirePlatform(OPS_PERMISSIONS.DISPUTE_READ)
  @ApiOperation({
    operationId: 'platformOpsTaskDetail',
    summary: `${OPS_SUMMARY_PREFIX} 平台任务详情`,
  })
  async taskDetail(@Param('id') id: string, @Req() req: Request) {
    try {
      const service = this.requireTaskCenter(req);
      const view = await service.get(this.actor(req), id);
      if (!view) throw opsForbidden('任务不存在或无权访问');
      return ok(view, opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  private async mutateTask(
    req: Request,
    id: string,
    target: OpsTaskState,
    action: string,
    assigneeRef: string | null,
  ) {
    try {
      const service = this.requireTaskCenter(req);
      const actor = this.actor(req);
      return ok(
        await service.transition(actor, id, target, assigneeRef, {
          actor,
          action,
          taskId: id,
          requestId: opsRequestId(req),
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('tasks/:id/assign')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_DECIDE)
  @ApiOperation({ operationId: 'platformOpsTaskAssign', summary: `${OPS_SUMMARY_PREFIX} 任务领取/指派` })
  async assignTask(@Param('id') id: string, @Body() dto: OpsTaskAssignDto, @Req() req: Request) {
    return this.mutateTask(req, id, 'ASSIGNED', 'OPS_TASK_ASSIGN', dto.assigneeRef);
  }

  @Post('tasks/:id/start')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_DECIDE)
  @ApiOperation({ operationId: 'platformOpsTaskStart', summary: `${OPS_SUMMARY_PREFIX} 任务开始处理` })
  async startTask(@Param('id') id: string, @Req() req: Request) {
    return this.mutateTask(req, id, 'IN_PROGRESS', 'OPS_TASK_START', null);
  }

  @Post('tasks/:id/complete')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_DECIDE)
  @ApiOperation({ operationId: 'platformOpsTaskComplete', summary: `${OPS_SUMMARY_PREFIX} 任务完成` })
  async completeTask(@Param('id') id: string, @Req() req: Request) {
    return this.mutateTask(req, id, 'DONE', 'OPS_TASK_COMPLETE', null);
  }

  @Post('tasks/:id/cancel')
  @RequirePlatform(OPS_PERMISSIONS.PLATFORM_DECIDE)
  @ApiOperation({ operationId: 'platformOpsTaskCancel', summary: `${OPS_SUMMARY_PREFIX} 任务取消` })
  async cancelTask(@Param('id') id: string, @Req() req: Request) {
    return this.mutateTask(req, id, 'CANCELLED', 'OPS_TASK_CANCEL', null);
  }

}
