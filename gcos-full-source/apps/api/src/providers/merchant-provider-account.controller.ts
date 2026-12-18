import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import type { Request } from 'express';
import { SessionGuard } from '../auth/session.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import {
  MerchantOwnerOnly,
  MerchantRoleGuard,
  RequireMerchantPermission,
} from '../auth/merchant-role.guard';
import { RequireHighRiskStepUp } from '../auth/mfa-enforcement.interceptor';
import { MerchantProviderAccountService } from './merchant-provider-account.service';
import { ActivateProviderBindingDto, UpsertProviderAccountDto } from './provider.dto';

@ApiTags('Merchant Provider Account')
@Controller('merchant/provider-account')
@UseGuards(SessionGuard)
export class MerchantProviderAccountController {
  constructor(private readonly service: MerchantProviderAccountService) {}

  @Post()
  @RequireHighRiskStepUp('provider_account_upsert')
  @RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)
  // Phase 17 P1 / RISK-05: provider account writes are OWNER-only. Authoritative
  // status is server-controlled in the service (client values are ignored).
  @MerchantOwnerOnly()
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantUpsertProviderAccount',
    summary: 'Upsert provider-neutral merchant account state (OWNER only)',
  })
  async upsert(@Body() dto: UpsertProviderAccountDto, @Req() req: Request) {
    const data = await this.service.upsertAccount({
      ...dto,
      tenantId: req.auth!.tenantId,
      actorId: req.auth!.userId,
    });
    return ok(data, req.requestId);
  }

  @Get()
  @ApiOperation({
    operationId: 'merchantGetProviderAccount',
    summary: 'Get current merchant provider account',
  })
  async get(@Req() req: Request) {
    return ok(await this.service.getAccount(req.auth!.tenantId), req.requestId);
  }

  @Get('binding')
  @ApiOperation({
    operationId: 'merchantGetProviderBinding',
    summary: 'Get active provider binding',
  })
  async binding(@Req() req: Request) {
    return ok(await this.service.getActiveBinding(req.auth!.tenantId), req.requestId);
  }

  @Post('binding/activate')
  @RequireHighRiskStepUp('provider_live_switch')
  @MerchantOwnerOnly()
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantActivateProviderBinding',
    summary: 'Activate explicit sandbox provider binding',
  })
  async activate(@Body() dto: ActivateProviderBindingDto, @Req() req: Request) {
    const data = await this.service.activateBinding({
      ...dto,
      tenantId: req.auth!.tenantId,
      actorId: req.auth!.userId,
    });
    return ok(data, req.requestId);
  }

  @Get('capabilities')
  @ApiOperation({
    operationId: 'merchantProviderCapabilities',
    summary: 'List fail-closed provider capabilities',
  })
  async capabilities(@Req() req: Request) {
    return ok(await this.service.getCapabilities('airwallex'), req.requestId);
  }
}
