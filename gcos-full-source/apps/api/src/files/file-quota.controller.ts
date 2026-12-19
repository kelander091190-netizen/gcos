import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { SessionGuard } from '../auth/session.guard';
import { PlatformGuard, RequirePlatform } from '../platform/platform.guard';
import { FileQuotaQueryDto } from './file.dto';
import { FileQuotaService } from './file-quota.service';

/** FILE-006: tenant-scoped capacity read. Tenant comes from SessionGuard only. */
@ApiTags('File Capacity')
@Controller('files/quota')
@UseGuards(SessionGuard)
export class FileQuotaController {
  constructor(private readonly quota: FileQuotaService) {}

  @Get('me')
  @ApiOperation({
    operationId: 'fileQuotaMine',
    summary: 'Current tenant internal capacity usage and estimate (INTERNAL_ESTIMATE)',
  })
  mine(@Req() req: Request) {
    return ok(this.quota.usageFor(req.auth!.tenantId), req.requestId);
  }
}

/** OPS-006: platform-wide internal capacity statistics; no real billing. */
@ApiTags('Platform Capacity')
@Controller('platform/files')
@UseGuards(PlatformGuard)
export class PlatformCapacityController {
  constructor(private readonly quota: FileQuotaService) {}

  @Get('capacity')
  @RequirePlatform('platform:dashboard:read')
  @ApiOperation({
    operationId: 'platformCapacity',
    summary: 'Internal-only capacity/cost statistics; no provider bill or real FX',
  })
  capacity(@Query() query: FileQuotaQueryDto, @Req() req: Request) {
    return ok(
      query.tenant_id ? this.quota.usageFor(query.tenant_id) : this.quota.platformSummary(),
      req.requestId,
    );
  }
}
