import { Injectable } from '@nestjs/common';
import { PlatformService } from '../platform/platform.service';

/**
 * Injectable step-up boundary for the platform manual review API. Production
 * delegates to the existing PlatformService.verifyStepUp; tests can replace
 * this token with a stub, so no database or real password store is needed to
 * exercise permission and decision logic.
 */
export const IDENTITY_PLATFORM_STEP_UP = Symbol('GCOS_IDENTITY_PLATFORM_STEP_UP');

export interface PlatformStepUpPort {
  verifyStepUp(actorId: string, password: string): Promise<void>;
}

@Injectable()
export class PlatformServiceStepUpAdapter implements PlatformStepUpPort {
  constructor(private readonly platform: PlatformService) {}

  verifyStepUp(actorId: string, password: string): Promise<void> {
    return this.platform.verifyStepUp(actorId, password);
  }
}
