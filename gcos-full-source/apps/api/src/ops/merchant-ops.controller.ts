import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { SessionGuard } from '../auth/session.guard';
import { OPS_SUMMARY_PREFIX, OPS_TAG } from './ops.constants';
import { AppendEvidenceDto, CreateTicketDto, OpsReasonDto, TicketReplyDto } from './dto/ops.dto';
import { DisputeService } from './ops.dispute.service';
import { opsForbidden } from './ops.errors';
import { opsHttpException, opsRequestId } from './ops.http';
import { NotificationCenterService } from './ops.notification';
import { TicketService } from './ops.ticket.service';
import { merchantActor, type OpsActor } from './ops.types';
import { OpsAtomicService } from './persistence/ops-atomic.service';
import { readPlatformSupportPrincipal } from './ops.platform-recipient';

/**
 * Merchant-scoped internal ops. tenant_id is NEVER read from body/query/header;
 * it is derived exclusively from SessionGuard -> req.auth.tenantId.
 */
@ApiTags(OPS_TAG)
@Controller('merchant/ops')
@UseGuards(SessionGuard)
export class MerchantOpsController {
  constructor(
    private readonly disputes: DisputeService,
    private readonly tickets: TicketService,
    private readonly notifications: NotificationCenterService,
    private readonly atomic: OpsAtomicService,
  ) {}

  private actor(req: Request): OpsActor {
    const tenantId = req.auth?.tenantId;
    const userId = req.auth?.userId;
    if (!tenantId || !userId)
      throw opsHttpException(opsForbidden('需要商户会话'), opsRequestId(req));
    return merchantActor(tenantId, userId);
  }

  @Get('disputes')
  @ApiOperation({
    operationId: 'merchantOpsDisputeList',
    summary: `${OPS_SUMMARY_PREFIX} 商户查看本店争议`,
  })
  listDisputes(@Req() req: Request) {
    try {
      return ok(this.disputes.listForMerchant(this.actor(req).id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('disputes/:id')
  @ApiOperation({
    operationId: 'merchantOpsDisputeGet',
    summary: `${OPS_SUMMARY_PREFIX} 商户争议详情（仅本店）`,
  })
  getDispute(@Param('id') id: string, @Req() req: Request) {
    try {
      return ok(this.disputes.getForMerchant(id, this.actor(req).id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('disputes/:id/respond')
  @ApiOperation({
    operationId: 'merchantOpsDisputeRespond',
    summary: `${OPS_SUMMARY_PREFIX} 商户回应争议证据`,
  })
  async respond(@Param('id') id: string, @Body() dto: AppendEvidenceDto, @Req() req: Request) {
    try {
      const a = this.actor(req);
      if (this.atomic.isPostgres()) {
        return ok(
          await this.atomic.appendEvidence({
            operation: 'DISPUTE_EVIDENCE_APPEND',
            actor: a,
            tenantId: a.id,
            targetId: id,
            content: dto.content,
            nextStatus: 'RESPONDED',
            requestId: req.requestId,
            idempotencyKey: req.idempotencyKey,
            notification: {
              dedupeKey: `merchant-dispute-respond:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: readPlatformSupportPrincipal(),
              type: 'DISPUTE_RESPONDED',
              title: `争议 ${id} 商户已回应`,
              body: '商户提交了争议证据',
              sourceId: id,
            },
          }),
          opsRequestId(req),
        );
      }
      return ok(
        this.disputes.respondMerchant({
          id,
          actor: a,
          tenantId: a.id,
          content: dto.content,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('tickets')
  @ApiOperation({
    operationId: 'merchantOpsTicketCreate',
    summary: `${OPS_SUMMARY_PREFIX} 商户创建客服工单`,
  })
  async createTicket(@Body() dto: CreateTicketDto, @Req() req: Request) {
    try {
      const actor = this.actor(req);
      // Phase 10: merchant ticket creation uses the same database-level
      // idempotency claim and atomic PG path as buyer ticket creation.
      if (this.atomic.isPostgres()) {
        return ok(
          await this.atomic.createTicket({
            ownerScope: 'MERCHANT',
            ownerId: actor.id,
            tenantId: actor.id,
            subject: dto.subject,
            body: dto.body,
            actor,
            requestId: req.requestId,
            idempotencyKey: dto.idempotencyKey,
          }),
          opsRequestId(req),
        );
      }
      return ok(
        this.tickets.create({
          actor,
          subject: dto.subject,
          body: dto.body,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('tickets')
  @ApiOperation({
    operationId: 'merchantOpsTicketList',
    summary: `${OPS_SUMMARY_PREFIX} 商户查看本店工单`,
  })
  async listTickets(@Req() req: Request) {
    try {
      return ok(await this.tickets.listForOwnerRead(this.actor(req)), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('tickets/:id')
  @ApiOperation({
    operationId: 'merchantOpsTicketGet',
    summary: `${OPS_SUMMARY_PREFIX} 商户工单详情（仅本店）`,
  })
  async getTicket(@Param('id') id: string, @Req() req: Request) {
    try {
      return ok(await this.tickets.getForOwnerRead(id, this.actor(req)), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('tickets/:id/reply')
  @ApiOperation({
    operationId: 'merchantOpsTicketReply',
    summary: `${OPS_SUMMARY_PREFIX} 商户回复工单（append-only）`,
  })
  async replyTicket(@Param('id') id: string, @Body() dto: TicketReplyDto, @Req() req: Request) {
    try {
      const a = this.actor(req);
      if (this.atomic.isPostgres()) {
        return ok(
          await this.atomic.replyTicket({
            operation: 'TICKET_REPLY',
            actor: a,
            tenantId: a.id,
            targetId: id,
            body: dto.body,
            requestId: req.requestId,
            idempotencyKey: req.idempotencyKey,
            notification: {
              dedupeKey: `merchant-ticket-reply:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: readPlatformSupportPrincipal(),
              type: 'TICKET_REPLY',
              title: `工单 ${id} 商户回复`,
              body: '商户回复了工单',
              sourceId: id,
            },
          }),
          opsRequestId(req),
        );
      }
      return ok(
        this.tickets.reply({
          id,
          actor: a,
          body: dto.body,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('tickets/:id/reopen')
  @ApiOperation({
    operationId: 'merchantOpsTicketReopen',
    summary: `${OPS_SUMMARY_PREFIX} 商户重开本店工单`,
  })
  async reopenTicket(@Param('id') id: string, @Body() dto: OpsReasonDto, @Req() req: Request) {
    try {
      const a = this.actor(req);
      if (this.atomic.isPostgres()) {
        return ok(
          await this.atomic.reopenTicket({
            operation: 'TICKET_REOPEN',
            actor: a,
            tenantId: a.id,
            targetId: id,
            reason: dto.reason,
            requestId: req.requestId,
            idempotencyKey: req.idempotencyKey,
            notification: {
              dedupeKey: `merchant-ticket-reopen:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: readPlatformSupportPrincipal(),
              type: 'TICKET_REOPENED',
              title: `工单 ${id} 商户重开`,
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
          actor: a,
          reason: dto.reason,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('notifications')
  @ApiOperation({
    operationId: 'merchantOpsNotifications',
    summary: `${OPS_SUMMARY_PREFIX} 商户通知列表`,
  })
  listNotifications(@Req() req: Request) {
    try {
      const a = this.actor(req);
      return ok(this.notifications.list('MERCHANT', a.id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('notifications/unread')
  @ApiOperation({
    operationId: 'merchantOpsNotificationsUnread',
    summary: `${OPS_SUMMARY_PREFIX} 商户未读通知`,
  })
  unread(@Req() req: Request) {
    try {
      const a = this.actor(req);
      return ok(this.notifications.listUnread('MERCHANT', a.id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('notifications/:id/read')
  @ApiOperation({
    operationId: 'merchantOpsNotificationRead',
    summary: `${OPS_SUMMARY_PREFIX} 标记本店通知已读`,
  })
  async markRead(@Param('id') id: string, @Req() req: Request) {
    try {
      const a = this.actor(req);
      if (this.atomic.isPostgres()) {
        return ok(
          await this.atomic.markNotificationRead({
            operation: 'NOTIFICATION_READ',
            actor: a,
            tenantId: a.id,
            targetId: id,
            requestId: req.requestId,
            idempotencyKey: req.idempotencyKey,
            notification: {
              dedupeKey: `merchant-notification-read:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: readPlatformSupportPrincipal(),
              type: 'NOTIFICATION_READ',
              title: '商户通知已读',
              body: `通知 ${id} 已读`,
              sourceId: id,
            },
          }),
          opsRequestId(req),
        );
      }
      return ok(this.notifications.markRead(id, 'MERCHANT', a.id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }
}
