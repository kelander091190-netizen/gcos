import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { RateLimit } from '../common/rate-limit/rate-limit-rule';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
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
  @ApiOperation({
    operationId: 'publicProducts',
    summary: 'List published products of a public store (optional q/category filter)',
  })
  async products(
    @Param('slug') slug: string,
    @Req() req: Request,
    @Query('q') q?: string,
    @Query('category') category?: string,
  ) {
    return ok(await this.orders.listPublicProducts(slug, { q, category }), req.requestId);
  }

  @Get('stores/:slug/products/:id')
  @ApiOperation({ operationId: 'publicProductGet', summary: 'Get a published product detail' })
  async product(@Param('slug') slug: string, @Param('id') id: string, @Req() req: Request) {
    return ok(await this.orders.getPublicProduct(slug, id), req.requestId);
  }

  @Post('orders')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: 'public-order-create',
    limit: 20,
    windowMs: 5 * 60 * 1000,
    dimensions: ['ip', 'principal', 'business', 'endpoint'],
    failClosed: true,
  })
  /**
   * @deprecated GAP-LEGACY-01: no quote/cart context. Strong idempotency only
   * applies when a validated `idempotencyKey` is supplied (0051). New buyers
   * should use `POST /buyer/checkout` (checkout_attempt fully idempotent).
   */
  @ApiOperation({ operationId: 'publicOrderCreate', summary: 'Create a one-product order' })
  async create(@Body() dto: CreateOrderDto, @Req() req: Request) {
    return ok(await this.orders.createOrder(dto), req.requestId);
  }

  @Post('orders/:orderNo/pay')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: 'public-order-pay',
    limit: 10,
    windowMs: 5 * 60 * 1000,
    dimensions: ['ip', 'business', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({ operationId: 'publicOrderMockPay', summary: 'Mock payment (dev/test only)' })
  async pay(@Param('orderNo') orderNo: string, @Body() dto: MockPayDto, @Req() req: Request) {
    return ok(await this.orders.mockPay(orderNo, dto), req.requestId);
  }

  @Post('orders/:orderNo/cancel')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: 'public-order-cancel',
    limit: 10,
    windowMs: 5 * 60 * 1000,
    dimensions: ['ip', 'business', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({
    operationId: 'publicOrderCancel',
    summary: 'Cancel a pending_payment order with its access credential (idempotent)',
  })
  async cancel(
    @Param('orderNo') orderNo: string,
    @Body() dto: BuyerOrderQueryDto,
    @Req() req: Request,
  ) {
    return ok(await this.orders.cancelBuyerOrder(orderNo, dto), req.requestId);
  }

  @Post('orders/:orderNo/query')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: 'public-order-query',
    limit: 10,
    windowMs: 5 * 60 * 1000,
    dimensions: ['ip', 'business', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({
    operationId: 'publicOrderQuery',
    summary: 'Query an order with access credential',
  })
  async query(
    @Param('orderNo') orderNo: string,
    @Body() dto: BuyerOrderQueryDto,
    @Req() req: Request,
  ) {
    return ok(await this.orders.getBuyerOrder(orderNo, dto), req.requestId);
  }

  @Post('orders/:orderNo/download-url')
  @UseGuards(RateLimitGuard)
  @RateLimit({
    name: 'public-order-download-url',
    limit: 10,
    windowMs: 5 * 60 * 1000,
    dimensions: ['ip', 'business', 'endpoint'],
    failClosed: true,
  })
  @ApiOperation({
    operationId: 'publicOrderDownloadUrl',
    summary: 'Get a presigned download URL after full authorization',
  })
  async downloadUrl(
    @Param('orderNo') orderNo: string,
    @Body() dto: BuyerOrderQueryDto,
    @Req() req: Request,
  ) {
    return ok(await this.orders.getBuyerDownload(orderNo, dto), req.requestId);
  }
}
