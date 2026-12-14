import { Body, Controller, ForbiddenException, Headers, Inject, Post } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { RawPaymentEvent } from './types';
// Value import is required so emitted design:paramtypes resolves the class token.
// PaymentRecoveryWorker remains type-only because its token is injected explicitly.
import { PaymentIntakeService } from './payment-intake.service';
import type { PaymentRecoveryWorker } from './payment-worker';
import { PAYMENT_RECOVERY_WORKER } from './payment-intake.tokens';

/**
 * Internal, token-gated event intake for the authorized integration scope.
 * There is no Provider signature verification here and no production secret is
 * accepted; real Provider webhooks remain outside the current authorization.
 */
@Controller('internal/payment-events')
export class PaymentInternalController {
  constructor(
    private readonly intake: PaymentIntakeService,
    @Inject(PAYMENT_RECOVERY_WORKER) private readonly worker: PaymentRecoveryWorker,
  ) {}

  @Post()
  async ingest(
    @Body() body: Record<string, unknown>,
    @Headers('x-gcos-internal-token') token: string | string[] | undefined,
  ): Promise<Record<string, unknown>> {
    this.assertToken(token);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ForbiddenException('PAYMENT_EVENT_INVALID');
    }
    const result = await this.intake.ingest(body as unknown as RawPaymentEvent);
    return result as unknown as Record<string, unknown>;
  }

  @Post('worker/tick')
  async tick(
    @Headers('x-gcos-internal-token') token: string | string[] | undefined,
  ): Promise<Record<string, unknown>> {
    this.assertToken(token);
    return this.worker.tick() as unknown as Record<string, unknown>;
  }

  @Post('worker/treap')
  async treap(
    @Headers('x-gcos-internal-token') token: string | string[] | undefined,
  ): Promise<Record<string, unknown>> {
    this.assertToken(token);
    return { reaped: await this.worker.tReap() };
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
