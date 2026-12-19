import { Body, Controller, Get, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { OrderService } from './order.service';
import { BuyerOrderQueryDto, CreateOrderDto, MockPayDto } from './order.dto';

/**
 * Public storefront + buyer endpoints. NO SessionGuard: buyers are guests.
 * Security relies on the public store slug and the high-entropy access token,
 * never on a merchant session. Every business read is tenant-scoped in the
 * service layer (RLS). No internal ids/keys/credentials are exposed.
 */
@ApiTags('Public Storefront')
@Controller('public')
export class PublicOrderController {
  constructor(private readonly orders: OrderService) {}

  @Get('stores/:slug')
  @ApiOperation({ operationId: 'publicStoreGet', summary: 'Get a public store' })
  async store(@Param('slug') slug: string, @Req() req: Request) {
    return ok(await this.orders.getPublicStore(slug), req.requestId);
  }

  @Get('stores/:slug/products')
  @ApiOperation({ operationId: 'publicProducts', summary: 'List published products of a public store' })
  async products(@Param('slug') slug: string, @Req() req: Request) {
    return ok(await this.orders.listPublicProducts(slug), req.requestId);
  }

  @Get('stores/:slug/products/:id')
  @ApiOperation({ operationId: 'publicProductGet', summary: 'Get a published product detail' })
  async product(
    @Param('slug') slug: string,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return ok(await this.orders.getPublicProduct(slug, id), req.requestId);
  }

  @Post('orders')
  @ApiOperation({ operationId: 'publicOrderCreate', summary: 'Create a one-product order' })
  async create(@Body() dto: CreateOrderDto, @Req() req: Request) {
    return ok(await this.orders.createOrder(dto), req.requestId);
  }

  @Post('orders/:orderNo/pay')
  @ApiOperation({ operationId: 'publicOrderMockPay', summary: 'Mock payment (dev/test only)' })
  async pay(
    @Param('orderNo') orderNo: string,
    @Body() dto: MockPayDto,
    @Req() req: Request,
  ) {
    return ok(await this.orders.mockPay(orderNo, dto), req.requestId);
  }

  @Post('orders/:orderNo/query')
  @ApiOperation({ operationId: 'publicOrderQuery', summary: 'Query an order with access credential' })
  async query(
    @Param('orderNo') orderNo: string,
    @Body() dto: BuyerOrderQueryDto,
    @Req() req: Request,
  ) {
    return ok(await this.orders.getBuyerOrder(orderNo, dto), req.requestId);
  }

  @Post('orders/:orderNo/download-url')
  @ApiOperation({ operationId: 'publicOrderDownloadUrl', summary: 'Get a presigned download URL after full authorization' })
  async downloadUrl(
    @Param('orderNo') orderNo: string,
    @Body() dto: BuyerOrderQueryDto,
    @Req() req: Request,
  ) {
    return ok(await this.orders.getBuyerDownload(orderNo, dto), req.requestId);
  }
}
