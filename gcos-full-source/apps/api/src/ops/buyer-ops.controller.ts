import { Body, Controller, Get, Inject, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { BuyerCsrfGuard } from '../buyer/buyer-csrf.guard';
import { BuyerSessionGuard } from '../buyer/buyer-session.guard';
import { DisputeService } from './ops.dispute.service';
import {
  AppendEvidenceDto,
  CreateDisputeDto,
  CreateTicketDto,
  OpsReasonDto,
  TicketReplyDto,
} from './dto/ops.dto';
import { opsForbidden } from './ops.errors';
import { NotificationCenterService } from './ops.notification';
import { OPS_SUMMARY_PREFIX, OPS_TAG } from './ops.constants';
import type { DisputeOrderBindingPort } from './ops.ports';
import { OPS_DISPUTE_ORDER_BINDING } from './ops.tokens';
import { opsHttpException, opsRequestId } from './ops.http';
import { TicketService } from './ops.ticket.service';
import { buyerActor, type OpsActor } from './ops.types';
import { OpsAtomicService } from './persistence/ops-atomic.service';
import { readPlatformSupportPrincipal } from './ops.platform-recipient';

/** Buyer-scoped internal ops. Identity is derived from BuyerSessionGuard only. */
@ApiTags(OPS_TAG)
@Controller('buyer/ops')
@UseGuards(BuyerSessionGuard)
export class BuyerOpsController {
  constructor(
    private readonly disputes: DisputeService,
    private readonly tickets: TicketService,
    private readonly notifications: NotificationCenterService,
    @Inject(OPS_DISPUTE_ORDER_BINDING) private readonly orderBinding: DisputeOrderBindingPort,
    private readonly atomic: OpsAtomicService,
  ) {}

  private actor(req: Request): OpsActor {
    const buyerRef = req.buyer?.buyerRef;
    if (!buyerRef) throw opsHttpException(opsForbidden('需要买家身份'), opsRequestId(req));
    return buyerActor(buyerRef);
  }

  @Post('disputes')
  @UseGuards(BuyerCsrfGuard)
  @ApiOperation({
    operationId: 'buyerOpsDisputeCreate',
    summary: `${OPS_SUMMARY_PREFIX} 买家提交争议`,
  })
  async createDispute(@Body() dto: CreateDisputeDto, @Req() req: Request) {
    try {
      // The actor is derived ONLY from BuyerSessionGuard. CreateDisputeDto has
      // no buyerRef/scope/principalId/tenantId fields and the global
      // ValidationPipe (forbidNonWhitelisted) rejects any such body field.
      const actor = this.actor(req);
      // The order number is a reference only: the trust anchor must confirm it
      // is bound to this exact buyer before any dispute is persisted.
      await this.orderBinding.assertBuyerOrderBinding(actor.id, dto.orderNo);
      const input = {
        actor,
        buyerRef: actor.id,
        orderNo: dto.orderNo,
        reason: dto.reason,
        requestId: req.requestId,
        idempotencyKey: dto.idempotencyKey,
      };
      // Phase 7: in postgres mode the real call site writes business row +
      // outbox + audit in ONE transaction. In shadow mode the atomic sequence
      // is projected and rolled back for comparison; memory stays authority.
      if (this.atomic.isPostgres()) {
        return ok(await this.atomic.createDispute(input), opsRequestId(req));
      }
      if (this.atomic.getMode() === 'shadow') {
        await this.atomic.projectDispute(input);
      }
      return ok(this.disputes.createBuyer(input), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('disputes')
  @ApiOperation({
    operationId: 'buyerOpsDisputeList',
    summary: `${OPS_SUMMARY_PREFIX} 买家查看自己的争议`,
  })
  listDisputes(@Req() req: Request) {
    try {
      return ok(this.disputes.listForBuyer(this.actor(req).id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('disputes/:id')
  @ApiOperation({
    operationId: 'buyerOpsDisputeGet',
    summary: `${OPS_SUMMARY_PREFIX} 买家争议详情`,
  })
  getDispute(@Param('id') id: string, @Req() req: Request) {
    try {
      return ok(this.disputes.getForBuyer(id, this.actor(req).id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('disputes/:id/evidence')
  @UseGuards(BuyerCsrfGuard)
  @ApiOperation({
    operationId: 'buyerOpsDisputeEvidence',
    summary: `${OPS_SUMMARY_PREFIX} 买家追加争议证据（append-only，含 sha256）`,
  })
  async appendEvidence(
    @Param('id') id: string,
    @Body() dto: AppendEvidenceDto,
    @Req() req: Request,
  ) {
    try {
      const actor = this.actor(req);
      if (this.atomic.isPostgres()) {
        return ok(
          await this.atomic.appendEvidence({
            operation: 'DISPUTE_EVIDENCE_APPEND',
            actor,
            tenantId: null,
            targetId: id,
            content: dto.content,
            requestId: req.requestId,
            idempotencyKey: req.idempotencyKey,
            notification: {
              dedupeKey: `buyer-evidence:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: readPlatformSupportPrincipal(),
              type: 'DISPUTE_EVIDENCE_APPENDED',
              title: `争议 ${id} 新增证据`,
              body: '买家补充了争议证据',
              sourceId: id,
            },
          }),
          opsRequestId(req),
        );
      }
      return ok(
        this.disputes.appendBuyerEvidence({
          id,
          actor,
          content: dto.content,
          requestId: req.requestId,
        }),
        opsRequestId(req),
      );
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('disputes/:id/cancel')
  @UseGuards(BuyerCsrfGuard)
  @ApiOperation({
    operationId: 'buyerOpsDisputeCancel',
    summary: `${OPS_SUMMARY_PREFIX} 买家撤回争议`,
  })
  async cancelDispute(@Param('id') id: string, @Body() dto: OpsReasonDto, @Req() req: Request) {
    try {
      const actor = this.actor(req);
      if (this.atomic.isPostgres()) {
        return ok(
          await this.atomic.transitionDispute({
            operation: 'DISPUTE_STATUS',
            actor,
            tenantId: null,
            targetId: id,
            nextStatus: 'CANCELLED',
            reason: dto.reason,
            requestId: req.requestId,
            idempotencyKey: req.idempotencyKey,
            notification: {
              dedupeKey: `buyer-dispute-cancel:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: readPlatformSupportPrincipal(),
              type: 'DISPUTE_CANCELLED',
              title: `争议 ${id} 已撤回`,
              body: dto.reason,
              sourceId: id,
            },
          }),
          opsRequestId(req),
        );
      }
      return ok(
        this.disputes.cancelBuyer({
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

  @Post('tickets')
  @UseGuards(BuyerCsrfGuard)
  @ApiOperation({
    operationId: 'buyerOpsTicketCreate',
    summary: `${OPS_SUMMARY_PREFIX} 买家创建客服工单`,
  })
  async createTicket(@Body() dto: CreateTicketDto, @Req() req: Request) {
    try {
      const actor = this.actor(req);
      if (this.atomic.isPostgres()) {
        return ok(
          await this.atomic.createTicket({
            ownerScope: actor.scope === 'MERCHANT' ? 'MERCHANT' : 'BUYER',
            ownerId: actor.id,
            tenantId: actor.scope === 'MERCHANT' ? actor.id : null,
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
    operationId: 'buyerOpsTicketList',
    summary: `${OPS_SUMMARY_PREFIX} 买家查看自己的工单`,
  })
  async listTickets(@Req() req: Request) {
    try {
      return ok(await this.tickets.listForOwnerRead(this.actor(req)), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('tickets/:id')
  @ApiOperation({ operationId: 'buyerOpsTicketGet', summary: `${OPS_SUMMARY_PREFIX} 买家工单详情` })
  async getTicket(@Param('id') id: string, @Req() req: Request) {
    try {
      return ok(await this.tickets.getForOwnerRead(id, this.actor(req)), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('tickets/:id/reply')
  @UseGuards(BuyerCsrfGuard)
  @ApiOperation({
    operationId: 'buyerOpsTicketReply',
    summary: `${OPS_SUMMARY_PREFIX} 买家回复工单（append-only）`,
  })
  async replyTicket(@Param('id') id: string, @Body() dto: TicketReplyDto, @Req() req: Request) {
    try {
      const actor = this.actor(req);
      if (this.atomic.isPostgres()) {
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
              dedupeKey: `buyer-ticket-reply:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: readPlatformSupportPrincipal(),
              type: 'TICKET_REPLY',
              title: `工单 ${id} 新回复`,
              body: '买家回复了工单',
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

  @Post('tickets/:id/reopen')
  @UseGuards(BuyerCsrfGuard)
  @ApiOperation({
    operationId: 'buyerOpsTicketReopen',
    summary: `${OPS_SUMMARY_PREFIX} 买家重开工单`,
  })
  async reopenTicket(@Param('id') id: string, @Body() dto: OpsReasonDto, @Req() req: Request) {
    try {
      const actor = this.actor(req);
      if (this.atomic.isPostgres()) {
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
              dedupeKey: `buyer-ticket-reopen:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: readPlatformSupportPrincipal(),
              type: 'TICKET_REOPENED',
              title: `工单 ${id} 已重开`,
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

  @Get('notifications')
  @ApiOperation({
    operationId: 'buyerOpsNotifications',
    summary: `${OPS_SUMMARY_PREFIX} 买家通知列表`,
  })
  listNotifications(@Req() req: Request) {
    try {
      const a = this.actor(req);
      return ok(this.notifications.list('BUYER', a.id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Get('notifications/unread')
  @ApiOperation({
    operationId: 'buyerOpsNotificationsUnread',
    summary: `${OPS_SUMMARY_PREFIX} 买家未读通知`,
  })
  unread(@Req() req: Request) {
    try {
      const a = this.actor(req);
      return ok(this.notifications.listUnread('BUYER', a.id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }

  @Post('notifications/:id/read')
  @UseGuards(BuyerCsrfGuard)
  @ApiOperation({
    operationId: 'buyerOpsNotificationRead',
    summary: `${OPS_SUMMARY_PREFIX} 标记自己的通知已读`,
  })
  async markRead(@Param('id') id: string, @Req() req: Request) {
    try {
      const a = this.actor(req);
      if (this.atomic.isPostgres()) {
        return ok(
          await this.atomic.markNotificationRead({
            operation: 'NOTIFICATION_READ',
            actor: a,
            tenantId: null,
            targetId: id,
            requestId: req.requestId,
            idempotencyKey: req.idempotencyKey,
            notification: {
              dedupeKey: `buyer-notification-read:${id}:${req.idempotencyKey ?? 'auto'}`,
              scope: 'PLATFORM',
              principalId: readPlatformSupportPrincipal(),
              type: 'NOTIFICATION_READ',
              title: '买家通知已读',
              body: `通知 ${id} 已读`,
              sourceId: id,
            },
          }),
          opsRequestId(req),
        );
      }
      return ok(this.notifications.markRead(id, 'BUYER', a.id), opsRequestId(req));
    } catch (error) {
      throw opsHttpException(error, opsRequestId(req));
    }
  }
}
