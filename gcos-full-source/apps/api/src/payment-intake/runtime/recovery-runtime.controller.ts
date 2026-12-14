/**
 * Work package D — run-once entry point. The frozen PaymentInternalController
 * is untouched: a separate controller adds only the bounded worker route.
 * Token comparison reuses the same configured internal token and constant-time
 * SHA-256 digest comparison as the frozen controller.
 */
import { Controller, ForbiddenException, Headers, Inject, Post } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { RecoveryOrchestrator } from './recovery-orchestrator';
import { PAYMENT_RECOVERY_ORCHESTRATOR } from './recovery-runtime.tokens';

const INTERNAL_TOKEN_HEADER = 'x-gcos-internal-token';

@Controller('internal/payment-events')
export class RecoveryRuntimeController {
  constructor(
    @Inject(PAYMENT_RECOVERY_ORCHESTRATOR)
    private readonly orchestrator: RecoveryOrchestrator,
  ) {}

  @Post('worker/run-once')
  async runOnce(
    @Headers(INTERNAL_TOKEN_HEADER) token: string | string[] | undefined,
  ): Promise<Record<string, unknown>> {
    this.assertToken(token);
    return (await this.orchestrator.runOnce()) as unknown as Record<string, unknown>;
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
