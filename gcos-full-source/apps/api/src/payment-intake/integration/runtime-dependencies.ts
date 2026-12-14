import { Injectable } from '@nestjs/common';
import { isUlid } from '@gcos/shared';
import type { Clock, TenantGate } from '../types';

/**
 * Runtime tenant gate for PAY-EI. The authoritative isolation remains the
 * database RLS context set by withTenant(); this gate only rejects malformed
 * tenant identifiers before any database work is attempted.
 */
@Injectable()
export class PaymentTenantGate implements TenantGate {
  assertTenant(tenantId: string): void {
    if (!isUlid(tenantId)) {
      throw new Error('PAY_EI_TENANT_INVALID');
    }
  }
}

/** Injectable system clock. Tests may substitute a deterministic clock. */
@Injectable()
export class SystemClock implements Clock {
  nowMs(): number {
    return Date.now();
  }
}
