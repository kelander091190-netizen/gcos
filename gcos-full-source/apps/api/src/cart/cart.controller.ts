import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { err, ok } from '@gcos/shared';
import { Request } from 'express';
import { SessionGuard } from '../auth/session.guard';
import { CartService } from './cart.service';
import { AddCartItemDto, CancelCartDto, CreateCartDto, UpdateCartItemDto } from './cart.dto';

function parseExpectedVersion(raw: string | undefined, requestId: string): number {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new BadRequestException(
      JSON.stringify(
        err('VALIDATION_ERROR', 'expectedVersion must be a positive integer', requestId),
      ),
    );
  }
  return value;
}

/**
 * S2 Cart API. Tenant is ALWAYS derived from SessionGuard; no client field may
 * carry tenant/store/money/currency/order/payment data.
 *
 * NO /public/orders fallback is used for cart or checkout input.
 */
@ApiTags('Carts')
@Controller('carts')
@UseGuards(SessionGuard)
export class CartController {
  constructor(private readonly carts: CartService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    operationId: 'cartCreate',
    summary: 'Create a single-merchant cart anchored by a valid Quote',
  })
  async create(@Body() dto: CreateCartDto, @Req() req: Request) {
    return ok(await this.carts.create(dto, req.auth!, req.requestId), req.requestId);
  }

  @Get(':cartId')
  @ApiOperation({ operationId: 'cartGet', summary: 'Read a tenant-scoped cart' })
  async get(@Param('cartId') cartId: string, @Req() req: Request) {
    return ok(await this.carts.get(cartId, req.auth!, req.requestId), req.requestId);
  }

  @Post(':cartId/items')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'cartAddItem',
    summary: 'Add a saleable product from the same merchant',
  })
  async add(@Param('cartId') cartId: string, @Body() dto: AddCartItemDto, @Req() req: Request) {
    return ok(await this.carts.add(cartId, dto, req.auth!, req.requestId), req.requestId);
  }

  @Patch(':cartId/items/:productId')
  @ApiOperation({
    operationId: 'cartUpdateQuantity',
    summary: 'Change item quantity with optimistic concurrency',
  })
  async setQuantity(
    @Param('cartId') cartId: string,
    @Param('productId') productId: string,
    @Body() dto: UpdateCartItemDto,
    @Req() req: Request,
  ) {
    return ok(
      await this.carts.setQuantity(cartId, productId, dto, req.auth!, req.requestId),
      req.requestId,
    );
  }

  @Delete(':cartId/items/:productId')
  @ApiOperation({
    operationId: 'cartRemoveItem',
    summary: 'Remove an item with optimistic concurrency',
  })
  async remove(
    @Param('cartId') cartId: string,
    @Param('productId') productId: string,
    @Query('expectedVersion') rawVersion: string | undefined,
    @Req() req: Request,
  ) {
    const expectedVersion = parseExpectedVersion(rawVersion, req.requestId);
    return ok(
      await this.carts.remove(cartId, productId, expectedVersion, req.auth!, req.requestId),
      req.requestId,
    );
  }

  @Post(':cartId/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'cartCancel',
    summary: 'Cancel an active cart (explicit transition)',
  })
  async cancel(@Param('cartId') cartId: string, @Body() dto: CancelCartDto, @Req() req: Request) {
    return ok(await this.carts.cancel(cartId, dto, req.auth!, req.requestId), req.requestId);
  }

  @Get(':cartId/checkout-input')
  @ApiOperation({
    operationId: 'cartCheckoutInput',
    summary: 'Build stable, read-only Checkout input',
  })
  async checkoutInput(@Param('cartId') cartId: string, @Req() req: Request) {
    return ok(await this.carts.checkoutInput(cartId, req.auth!, req.requestId), req.requestId);
  }
}
