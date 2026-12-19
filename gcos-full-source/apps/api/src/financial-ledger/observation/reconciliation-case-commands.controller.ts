/**
 * FIN-003/FIN-006 platform HTTP surface. FIN-003 opens a persisted case only
 * when the frozen three-way detector finds a real difference; FIN-006 records
 * human escalation events with separation of duties. No journal is posted and
 * no fund is moved. The actor is derived from the platform session.
 */
import { BadRequestException, Body, Controller, Get, Param, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import type { Request } from 'express';
import { CommercialPlatformGuard } from '../../platform/commercial-platform.guard';
import { RequirePlatform } from '../../platform/platform.guard';
import { apiError } from '../../common/api-error';
import { ReconciliationCaseCommandService } from './reconciliation-case-commands';
import { EscalateReconciliationCaseDto, OpenReconciliationCaseDto } from './reconciliation-case-commands.dto';

@ApiTags('Reconciliation Case Commands')
@Controller('platform/finance/reconciliation/cases')
@UseGuards(CommercialPlatformGuard)
export class ReconciliationCaseCommandsController {
  constructor(private readonly commands: ReconciliationCaseCommandService) {}

  @Post('open')
  @RequirePlatform('platform:ledger:read')
  @ApiOperation({
    operationId: 'platformOpenReconciliationCase',
    summary: 'Detect a three-way difference and persist a case (observation only)',
  })
  async open(@Req() req: Request, @Body() dto: OpenReconciliationCaseDto) {
    const result = await this.commands.openFromDiff({
      tenantId: dto.tenantId ?? null,
      sourceEventId: dto.sourceEventId ?? null,
      actorId: this.actor(req),
      order: dto.order,
      payments: dto.payments,
      ledger: dto.ledger,
      evidenceRefs: dto.evidenceRefs,
    });
    return ok(result, req.requestId);
  }

  @Post(':caseId/escalate')
  @RequirePlatform('platform:account:recovery-approve')
  @ApiOperation({
    operationId: 'platformEscalateReconciliationCase',
    summary: 'Record a human escalation decision with separation of duties',
  })
  async escalate(
    @Req() req: Request,
    @Param('caseId') caseId: string,
    @Body() dto: EscalateReconciliationCaseDto,
  ) {
    const verdict = await this.commands.escalate({
      caseId,
      actorId: this.actor(req),
      action: dto.action,
      reason: dto.reason,
    });
    if (!verdict.allowed) this.deny(req, verdict.code);
    return ok(await this.commands.escalationView(caseId), req.requestId);
  }

  @Get(':caseId/escalation')
  @RequirePlatform('platform:ledger:read')
  @ApiOperation({ operationId: 'platformGetCaseEscalation', summary: 'Read escalation state' })
  async view(@Req() req: Request, @Param('caseId') caseId: string) {
    return ok(await this.commands.escalationView(caseId), req.requestId);
  }

  private actor(req: Request): string {
    const actor = req.platform?.userId;
    if (!actor) {
      throw new UnauthorizedException(
        JSON.stringify(apiError('PLATFORM_UNAUTHENTICATED', 'Platform actor required', req.requestId)),
      );
    }
    return actor;
  }

  private deny(req: Request, code: string): never {
    throw new BadRequestException(JSON.stringify(apiError(code as never, code, req.requestId)));
  }
}
