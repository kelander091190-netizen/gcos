import { Controller, ForbiddenException, Get, Headers, Param, Query } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { PaymentQueryService } from './payment-query.service';
import type {
  PaymentDetailDto,
  PaymentStatusDto,
  PaymentTimelineEntryDto,
} from './payment-query.dto';

/**
 * Phase33 read-only payment query routes (contract §2.1 【P33新增】).
 *
 * INTEGRATION NEED FOR TEAM LEAD: register this controller in app.module.ts
 * `controllers: [...]` (this group does not own app.module.ts), and provide
 * PaymentQueryService. It sits behind the same internal token gate as
 * PaymentInternalController. Production tenancy must ultimately be derived
 * from the auth guard rather than a raw `tenant_id` query param; TenantGate
 * still enforces it server-side on every read.
 *
 * Routes:
 *  - GET /internal/payments/:id            -> detail (status + timeline)
 *  - GET /internal/payments/:id/status     -> status only
 *  - GET /internal/payments/:id/timeline   -> transition audit timeline
 */
@Controller('internal/payments')
export class PaymentQueryController {
  constructor(private readonly query: PaymentQueryService) {}

  @Get(':id')
  async detail(
    @Param('id') paymentIntentId: string,
    @Query('tenant_id') tenantId: string,
    @Headers('x-gcos-internal-token') token: string | string[] | undefined,
  ): Promise<PaymentDetailDto> {
    this.assertToken(token);
    this.assertIds(tenantId, paymentIntentId);
    return this.query.getDetail(tenantId, paymentIntentId);
  }

  @Get(':id/status')
  async status(
    @Param('id') paymentIntentId: string,
    @Query('tenant_id') tenantId: string,
    @Headers('x-gcos-internal-token') token: string | string[] | undefined,
  ): Promise<PaymentStatusDto> {
    this.assertToken(token);
    this.assertIds(tenantId, paymentIntentId);
    return this.query.getStatus(tenantId, paymentIntentId);
  }

  @Get(':id/timeline')
  async timeline(
    @Param('id') paymentIntentId: string,
    @Query('tenant_id') tenantId: string,
    @Headers('x-gcos-internal-token') token: string | string[] | undefined,
  ): Promise<PaymentTimelineEntryDto[]> {
    this.assertToken(token);
    this.assertIds(tenantId, paymentIntentId);
    return this.query.getTimeline(tenantId, paymentIntentId);
  }

  private assertIds(tenantId: string, paymentIntentId: string): void {
    if (
      typeof tenantId !== 'string' ||
      tenantId.trim().length === 0 ||
      typeof paymentIntentId !== 'string' ||
      paymentIntentId.trim().length === 0
    ) {
      throw new ForbiddenException('PAYMENT_QUERY_INVALID');
    }
  }

  private assertToken(value: string | string[] | undefined): void {
    const configured = process.env.PAYMENT_EVENT_INTAKE_TOKEN;
    if (!configured || typeof value !== 'string' || value.length === 0) {
      throw new ForbiddenException('PAYMENT_EVENT_INTAKE_FORBIDDEN');
    }
    const left = createHash('sha256').update(value).digest();
    const right = createHash('sha256').update(configured).digest();
    if (!timingSafeEqual(left, right)) {
      throw new ForbiddenException('PAYMENT_EVENT_INTAKE_FORBIDDEN');
    }
  }
}
