import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import {
  MerchantOwnerOnly,
  MerchantRoleGuard,
  RequireMerchantPermission,
} from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { ProductService } from './product.service';
import { CreateProductDto, UpdateProductDto } from './product.dto';

@ApiTags('Product')
@Controller('products')
@UseGuards(SessionGuard)
export class ProductController {
  constructor(private readonly products: ProductService) {}

  @Get()
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'productList', summary: 'List products of current tenant' })
  async list(
    @Req() req: Request,
    @Query('storeId') storeId?: string,
    @Query('includeArchived') includeArchived?: string,
  ) {
    const data = await this.products.list(req.auth!.userId, req.auth!.tenantId, {
      storeId,
      includeArchived: includeArchived === 'true',
    });
    return ok(data, req.requestId);
  }

  @Get(':id')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'productGet', summary: 'Get a product detail' })
  async get(@Param('id') id: string, @Req() req: Request) {
    const data = await this.products.get(req.auth!.userId, req.auth!.tenantId, id);
    return ok(data, req.requestId);
  }

  @Post()
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'productCreate', summary: 'Create a product' })
  async create(@Body() dto: CreateProductDto, @Req() req: Request) {
    const data = await this.products.create(req.auth!.userId, req.auth!.tenantId, dto);
    return ok(data, req.requestId);
  }

  @Patch(':id')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'productUpdate', summary: 'Update a product' })
  async update(@Param('id') id: string, @Body() dto: UpdateProductDto, @Req() req: Request) {
    const data = await this.products.update(req.auth!.userId, req.auth!.tenantId, id, dto);
    return ok(data, req.requestId);
  }

  @Patch(':id/status')
  @RequireMerchantPermission(MerchantPermission.PUBLISH)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'productChangeStatus',
    summary: 'Change product status (unlist/archive/restore)',
  })
  async changeStatus(@Param('id') id: string, @Body('status') status: string, @Req() req: Request) {
    const data = await this.products.changeStatus(req.auth!.userId, req.auth!.tenantId, id, status);
    return ok(data, req.requestId);
  }

  /** Owner-only soft delete. No hard delete grant exists in the product domain. */
  @Delete(':id')
  @RequireMerchantPermission(MerchantPermission.DELETE)
  @MerchantOwnerOnly()
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'productDelete',
    summary: 'Archive a product (owner only, no hard delete)',
  })
  async remove(@Param('id') id: string, @Req() req: Request) {
    const data = await this.products.changeStatus(
      req.auth!.userId,
      req.auth!.tenantId,
      id,
      'archived',
    );
    return ok(data, req.requestId);
  }
}
