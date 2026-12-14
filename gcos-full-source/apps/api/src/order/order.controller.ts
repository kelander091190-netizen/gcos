import { Controller, Get, Param, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { OrderService } from './order.service';

/**
 * Merchant order admin. Tenant is derived from the server session; merchants
 * can only see their own tenant's orders and CANNOT change payment status or
 * create entitlements (no such endpoints).
 */
@ApiTags('Merchant Orders')
@Controller('orders')
@UseGuards(SessionGuard)
export class OrderController {
  constructor(private readonly orders: OrderService) {}

  @Get()
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'orderList', summary: 'List orders of current tenant' })
  async list(
    @Req() req: Request,
    @Query('orderNo') orderNo?: string,
    @Query('status') status?: string,
    @Query('paymentStatus') paymentStatus?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const data = await this.orders.listMerchantOrders(req.auth!.userId, req.auth!.tenantId, {
      orderNo,
      status,
      paymentStatus,
      from,
      to,
    });
    return ok(data, req.requestId);
  }

  /** Paginated variant. Declared before ':orderNo' so the static path wins.
   *  tenant/user come ONLY from the session guard, never from the query. */
  @Get('page')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'orderListPage',
    summary: 'List orders of current tenant (paginated)',
  })
  async listPage(
    @Req() req: Request,
    @Query('orderNo') orderNo?: string,
    @Query('status') status?: string,
    @Query('paymentStatus') paymentStatus?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    const data = await this.orders.listMerchantOrdersPage(req.auth!.userId, req.auth!.tenantId, {
      orderNo,
      status,
      paymentStatus,
      from,
      to,
      page: page === undefined ? undefined : Number(page),
      pageSize: pageSize === undefined ? undefined : Number(pageSize),
    });
    return ok(data, req.requestId);
  }

  @Get(':orderNo')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'orderGet', summary: 'Get an order detail of current tenant' })
  async get(@Param('orderNo') orderNo: string, @Req() req: Request) {
    const data = await this.orders.getMerchantOrder(req.auth!.userId, req.auth!.tenantId, orderNo);
    return ok(data, req.requestId);
  }
}
