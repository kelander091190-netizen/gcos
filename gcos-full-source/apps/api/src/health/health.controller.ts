import { Controller, Get, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { HealthService } from './health.service';

@ApiTags('Ops')
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get('live')
  @ApiOperation({ operationId: 'healthLive', summary: 'Liveness probe' })
  live(@Req() req: Request) {
    return this.health.live(req.requestId);
  }

  @Get('ready')
  @ApiOperation({ operationId: 'healthReady', summary: 'Readiness probe' })
  ready(@Req() req: Request) {
    return this.health.ready(req.requestId);
  }
}
