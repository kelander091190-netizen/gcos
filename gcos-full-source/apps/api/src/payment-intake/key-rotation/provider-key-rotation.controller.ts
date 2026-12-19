/**
 * PAY-014 platform key-rotation HTTP surface. Only key metadata is accepted
 * and returned; no real Provider credential or secret is ever handled. The
 * actor is derived from the platform session, never from the request body.
 */
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import type { Request } from 'express';
import { CommercialPlatformGuard } from '../../platform/commercial-platform.guard';
import { RequirePlatform } from '../../platform/platform.guard';
import { apiError } from '../../common/api-error';
import { ProviderKeyRotationService } from './provider-key-rotation.service';
import { RotateProviderKeyDto, SeedProviderKeyDto } from './provider-key-rotation.dto';

@ApiTags('Provider Key Rotation')
@Controller('platform/payment/provider-keys')
@UseGuards(CommercialPlatformGuard)
export class ProviderKeyRotationController {
  constructor(private readonly rotation: ProviderKeyRotationService) {}

  @Post('seed')
  @RequirePlatform('platform:account:recovery-approve')
  @ApiOperation({
    operationId: 'platformSeedProviderKey',
    summary: 'Seed a local MOCK_ONLY sandbox key (metadata only)',
  })
  async seed(@Req() req: Request, @Body() dto: SeedProviderKeyDto) {
    const result = await this.rotation.seed({
      providerId: dto.providerId,
      keyId: dto.keyId,
      fingerprint: dto.fingerprint,
      actorId: this.actor(req),
    });
    if (!result.applied) this.deny(req, result.code);
    return ok({ provider_id: dto.providerId, state: result.slot?.state ?? null }, req.requestId);
  }

  @Post('rotate')
  @RequirePlatform('platform:account:recovery-approve')
  @ApiOperation({
    operationId: 'platformRotateProviderKey',
    summary: 'Start/verify/abort a MOCK_ONLY sandbox key rotation',
  })
  async rotate(@Req() req: Request, @Body() dto: RotateProviderKeyDto) {
    const result = await this.rotation.rotate(dto.providerId, dto.action, {
      keyId: dto.keyId,
      fingerprint: dto.fingerprint,
      actorId: this.actor(req),
    });
    if (!result.applied) this.deny(req, result.code);
    const view = await this.rotation.view(dto.providerId);
    return ok(view, req.requestId);
  }

  @Get(':providerId')
  @RequirePlatform('platform:ledger:read')
  @ApiOperation({
    operationId: 'platformGetProviderKeySlot',
    summary: 'Read key slot metadata (no secret field exists)',
  })
  async view(@Req() req: Request, @Param('providerId') providerId: string) {
    const view = await this.rotation.view(providerId);
    if (!view) {
      throw new BadRequestException(
        JSON.stringify(apiError('PROVIDER_NOT_CONFIGURED', 'Key slot not found', req.requestId)),
      );
    }
    return ok(view, req.requestId);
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
