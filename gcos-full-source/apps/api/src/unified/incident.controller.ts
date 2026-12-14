import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { PlatformGuard, RequirePlatform } from '../platform/platform.guard';
import type { PlatformAuth } from '../platform/platform.guard';
import { RequireHighRiskStepUp } from '../auth/mfa-enforcement.interceptor';
import { IncidentService } from './incident.service';
import { UnifiedDomainError, unifiedHttpException } from './unified.errors';
import { CreateIncidentDto, TransitionIncidentDto } from './incident.dto';

/** Roles allowed to mutate platform incident state. */
const INCIDENT_WRITE_ROLES: readonly string[] = ['PLATFORM_OWNER', 'PLATFORM_ADMIN'];

function assertWriteRole(platform: PlatformAuth | undefined, requestId: string): void {
  if (!platform || !INCIDENT_WRITE_ROLES.includes(platform.role)) {
    throw unifiedHttpException(
      new UnifiedDomainError(
        'INCIDENT_FORBIDDEN',
        'Only PLATFORM_OWNER or PLATFORM_ADMIN may mutate incidents',
        403,
      ),
      requestId,
    );
  }
}

/**
 * Platform incident + SLA surface. Authentication and the base read permission
 * are enforced by the unmodified frozen PlatformGuard; the write gate on top is
 * an explicit role check, not a new permission string.
 *
 * SLA due dates are derived from the append-only incident event log, so a
 * breached response/resolution is reconstructable after a restart.
 */
@ApiTags('Platform Incidents')
@Controller('platform/ops/incidents')
@UseGuards(PlatformGuard)
@RequirePlatform('platform:audit:read')
export class IncidentController {
  constructor(private readonly incidents: IncidentService) {}

  @Get()
  @ApiOperation({ operationId: 'platformIncidentList', summary: 'List incidents with SLA state' })
  async list(@Query('limit') limit: string | undefined, @Req() req: Request) {
    try {
      return ok(await this.incidents.list(limit), req.requestId);
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get(':id')
  @ApiOperation({ operationId: 'platformIncidentGet', summary: 'Read one incident' })
  async get(@Param('id') id: string, @Req() req: Request) {
    try {
      return ok(await this.incidents.get(id), req.requestId);
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post()
  // Phase31 WS-B Fix #7: write operations carry a dedicated permission bit
  // (reused frozen OWNER/ADMIN bit, no new DB migration) plus an MFA step-up
  // ticket bound to the platform session. The role check below stays as
  // defense in depth. PlatformGuard is not modified.
  @RequirePlatform('platform:refund:resolve')
  @RequireHighRiskStepUp('incident_mutation')
  @ApiOperation({ operationId: 'platformIncidentCreate', summary: 'Detect a new incident' })
  async create(@Body() dto: CreateIncidentDto, @Req() req: Request) {
    assertWriteRole(req.platform, req.requestId ?? 'unknown');
    try {
      return ok(await this.incidents.create(req.platform!.userId, dto), req.requestId);
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post(':id/transitions')
  @RequirePlatform('platform:refund:resolve')
  @RequireHighRiskStepUp('incident_mutation')
  @ApiOperation({
    operationId: 'platformIncidentTransition',
    summary: 'Apply one allowed incident state transition',
  })
  async transition(
    @Param('id') id: string,
    @Body() dto: TransitionIncidentDto,
    @Req() req: Request,
  ) {
    assertWriteRole(req.platform, req.requestId ?? 'unknown');
    try {
      return ok(await this.incidents.transition(id, req.platform!.userId, dto), req.requestId);
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
