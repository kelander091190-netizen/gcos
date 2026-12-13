import { Injectable, Optional } from '@nestjs/common';
import type { FlagScopeDims } from './feature-flag.types';
import { FeatureFlagService } from './feature-flag.service';

/**
 * ADM-006 runtime gate consumption point.
 *
 * Business capability code calls isCapabilityEnabled()/assertCapabilityEnabled()
 * instead of reading a bare env flag. The decision comes from the real
 * FeatureFlagService.evaluate() five-dimension matcher
 * (environment / country / tenant / provider / module). Fail-closed contract:
 *   - repository unavailable / flag not found  -> DISABLED (never thrown by the
 *     boolean form, so a broken flag store can never open a dangerous feature);
 *   - KILL_SWITCH kind -> enabled ONLY on an explicit enabled scope match;
 *   - default-off -> no implicit enable from missing dims.
 *
 * The strict form throws FLAG_CAPABILITY_DISABLED for call sites that must not
 * proceed silently. No frozen guard / PAY-SM code is modified by this module.
 */
export const CAPABILITY_DISABLED_ERROR = 'FLAG_CAPABILITY_DISABLED';

export class CapabilityDisabledError extends Error {
  readonly code = CAPABILITY_DISABLED_ERROR;
  constructor(readonly key: string) {
    super(`FLAG_CAPABILITY_DISABLED: ${key}`);
    this.name = 'CapabilityDisabledError';
    Object.setPrototypeOf(this, CapabilityDisabledError.prototype);
  }
}

@Injectable()
export class FeatureFlagGate {
  constructor(@Optional() private readonly flags?: FeatureFlagService) {}

  async isCapabilityEnabled(key: string, dims: FlagScopeDims = {}): Promise<boolean> {
    if (!this.flags) return false;
    try {
      const result = await this.flags.evaluate(key, dims);
      return result.enabled === true;
    } catch {
      // Fail closed: any evaluation error (unavailable repository, missing flag,
      // malformed dims) resolves to DISABLED. No dangerous capability is opened.
      return false;
    }
  }

  async assertCapabilityEnabled(key: string, dims: FlagScopeDims = {}): Promise<void> {
    if (!(await this.isCapabilityEnabled(key, dims))) throw new CapabilityDisabledError(key);
  }
}
