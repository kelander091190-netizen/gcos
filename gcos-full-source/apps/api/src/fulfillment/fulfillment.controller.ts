import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import {
  CreateServiceOrderDto,
  CreateServiceProfileDto,
  RecordServiceEventDto,
} from './fulfillment.dto';
import { fulfillmentHttpException } from './fulfillment.errors';
import { FulfillmentService } from './fulfillment.service';

/**
 * Merchant internal fulfillment workbench API. There are intentionally NO
 * payment, refund, settlement, publication or public-checkout routes here.
 */
@ApiTags('Merchant Service Fulfillment')
@Controller('merchant/fulfillment')
@UseGuards(SessionGuard)
export class FulfillmentController {
  constructor(private readonly fulfillment: FulfillmentService) {}

  @Post('service-profiles')
  @ApiOperation({
    operationId: 'createServiceProfile',
    summary: 'Create an internal-only service profile',
  })
  async createProfile(@Body() dto: CreateServiceProfileDto, @Req() req: Request) {
    try {
      return ok(
        await this.fulfillment.createProfile(
          req.auth!.tenantId,
          req.auth!.userId,
          req.auth!.role,
          dto,
        ),
        req.requestId,
      );
    } catch (error) {
      throw fulfillmentHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('service-profiles')
  @ApiOperation({
    operationId: 'listServiceProfiles',
    summary: 'List internal-only service profiles',
  })
  async profiles(@Req() req: Request) {
    try {
      return ok(
        await this.fulfillment.listProfiles(req.auth!.tenantId, req.auth!.role),
        req.requestId,
      );
    } catch (error) {
      throw fulfillmentHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('orders')
  @ApiOperation({
    operationId: 'createServiceOrder',
    summary: 'Open fulfillment only for a paid MOCK_ONLY binding',
  })
  async createOrder(@Body() dto: CreateServiceOrderDto, @Req() req: Request) {
    try {
      return ok(
        await this.fulfillment.createOrder(
          req.auth!.tenantId,
          req.auth!.userId,
          req.auth!.role,
          dto,
        ),
        req.requestId,
      );
    } catch (error) {
      throw fulfillmentHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('orders')
  @ApiOperation({
    operationId: 'listServiceOrders',
    summary: 'List service orders for this tenant',
  })
  async orders(@Req() req: Request) {
    try {
      return ok(
        await this.fulfillment.listOrders(req.auth!.tenantId, req.auth!.role),
        req.requestId,
      );
    } catch (error) {
      throw fulfillmentHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('orders/:orderNo')
  @ApiOperation({ operationId: 'getServiceOrder', summary: 'Read one service order' })
  async order(@Param('orderNo') orderNo: string, @Req() req: Request) {
    try {
      return ok(
        await this.fulfillment.getOrder(req.auth!.tenantId, req.auth!.role, orderNo),
        req.requestId,
      );
    } catch (error) {
      throw fulfillmentHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('orders/:orderNo/events')
  @ApiOperation({
    operationId: 'listServiceOrderEvents',
    summary: 'Append-only fulfillment event history',
  })
  async events(@Param('orderNo') orderNo: string, @Req() req: Request) {
    try {
      return ok(
        await this.fulfillment.listEvents(req.auth!.tenantId, req.auth!.role, orderNo),
        req.requestId,
      );
    } catch (error) {
      throw fulfillmentHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('orders/:orderNo/events')
  @ApiOperation({
    operationId: 'recordServiceOrderEvent',
    summary: 'Record a fulfillment state transition',
  })
  async recordEvent(
    @Param('orderNo') orderNo: string,
    @Body() dto: RecordServiceEventDto,
    @Req() req: Request,
  ) {
    try {
      return ok(
        await this.fulfillment.recordEvent(
          req.auth!.tenantId,
          req.auth!.userId,
          req.auth!.role,
          orderNo,
          dto.type,
          dto.note,
        ),
        req.requestId,
      );
    } catch (error) {
      throw fulfillmentHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
