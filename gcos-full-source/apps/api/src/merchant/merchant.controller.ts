import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { MerchantService } from './merchant.service';
import { UpdateProfileDto } from './merchant.dto';

@ApiTags('Merchant')
@Controller('merchant')
@UseGuards(SessionGuard)
export class MerchantController {
  constructor(private readonly merchant: MerchantService) {}

  @Get('overview')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'merchantOverview', summary: 'Merchant dashboard overview' })
  async overview(@Req() req: Request) {
    const data = await this.merchant.overview(req.auth!.userId, req.auth!.tenantId);
    return ok(data, req.requestId);
  }

  /** Read the current tenant's merchant profile (MVP-04.2A-B4). */
  @Get('profile')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'merchantGetProfile', summary: 'Get current merchant profile' })
  async getProfile(@Req() req: Request) {
    const data = await this.merchant.getProfile(req.auth!.userId, req.auth!.tenantId);
    return ok(data, req.requestId);
  }

  /**
   * Tenant customer directory. No query/body tenant or buyer filter is
   * accepted: both the tenant and the acting user come from SessionGuard.
   */
  @Get('customers')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantCustomers',
    summary: 'List current tenant customers aggregated from orders',
  })
  async customers(@Req() req: Request) {
    const data = await this.merchant.listCustomers(req.auth!.userId, req.auth!.tenantId);
    return ok(data, req.requestId);
  }

  /** Update display_name / contact_email only. tenant_id is never accepted. */
  @Patch('profile')
  @RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'merchantUpdateProfile', summary: 'Update merchant profile' })
  async updateProfile(@Body() dto: UpdateProfileDto, @Req() req: Request) {
    const data = await this.merchant.updateProfile(req.auth!.userId, req.auth!.tenantId, dto);
    return ok(data, req.requestId);
  }
}
