import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { StoreService } from './store.service';
import { CreateStoreDto, UpdateStoreDto } from './store.dto';

@ApiTags('Store')
@Controller('store')
@UseGuards(SessionGuard)
export class StoreController {
  constructor(private readonly stores: StoreService) {}

  /** Read own tenant store (null when not yet created). */
  @Get()
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'storeGetMine', summary: 'Get current tenant store' })
  async mine(@Req() req: Request) {
    const data = await this.stores.getMyStore(req.auth!.userId, req.auth!.tenantId);
    return ok(data, req.requestId);
  }

  @Post()
  @RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'storeCreate', summary: 'Create the tenant store' })
  async create(@Body() dto: CreateStoreDto, @Req() req: Request) {
    const data = await this.stores.create(req.auth!.userId, req.auth!.tenantId, dto);
    return ok(data, req.requestId);
  }

  @Patch(':id')
  @RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'storeUpdate', summary: 'Update the tenant store' })
  async update(@Param('id') id: string, @Body() dto: UpdateStoreDto, @Req() req: Request) {
    const data = await this.stores.update(req.auth!.userId, req.auth!.tenantId, id, dto);
    return ok(data, req.requestId);
  }

  /** Server-validated publish. A public URL is derived from the tenant-owned slug. */
  @Post(':id/publish')
  @RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'storePublish', summary: 'Publish the tenant store' })
  async publish(@Param('id') id: string, @Req() req: Request) {
    const data = await this.stores.publish(req.auth!.userId, req.auth!.tenantId, id);
    return ok({ ...data, public_url: `/s/${data.slug}` }, req.requestId);
  }

  @Post(':id/pause')
  @RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'storePause', summary: 'Pause public store availability' })
  async pause(@Param('id') id: string, @Req() req: Request) {
    const data = await this.stores.pause(req.auth!.userId, req.auth!.tenantId, id);
    return ok({ ...data, public_url: data.is_public ? `/s/${data.slug}` : null }, req.requestId);
  }

  @Post(':id/resume')
  @RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'storeResume', summary: 'Resume a paused store' })
  async resume(@Param('id') id: string, @Req() req: Request) {
    const data = await this.stores.resume(req.auth!.userId, req.auth!.tenantId, id);
    return ok({ ...data, public_url: data.is_public ? `/s/${data.slug}` : null }, req.requestId);
  }
}
