import { Injectable } from '@nestjs/common';
import { INTERNAL_SIMULATION_MARKERS, type InternalSimulationMarkers } from './identity.types';

/**
 * Explicitly isolated Mock Provider boundary.
 *
 * This is NOT a KYC/KYB provider integration. It performs no network call,
 * holds no credentials, accepts no document bytes and returns no verification
 * result. Every response carries the internal-simulation markers so no caller
 * can present it as real third-party verification.
 */
export const IDENTITY_PROVIDER = Symbol('GCOS_IDENTITY_PROVIDER');

export interface IdentityVerificationRequest {
  readonly caseId: string;
  readonly subjectType: 'ENTITY' | 'PERSON';
}

export interface MockIdentityVerificationResult extends InternalSimulationMarkers {
  readonly provider_verification_result: 'NOT_PERFORMED';
  readonly case_id: string;
  readonly note: string;
}

export interface IdentityProviderPort {
  verify(request: IdentityVerificationRequest): Promise<MockIdentityVerificationResult>;
}

@Injectable()
export class MockIdentityProvider implements IdentityProviderPort {
  async verify(request: IdentityVerificationRequest): Promise<MockIdentityVerificationResult> {
    return {
      ...INTERNAL_SIMULATION_MARKERS,
      provider_verification_result: 'NOT_PERFORMED',
      case_id: request.caseId,
      note: 'INTERNAL_SIMULATION only. No Provider was contacted and no KYC/KYB verification was performed.',
    };
  }
}
