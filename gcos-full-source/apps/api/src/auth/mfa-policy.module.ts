import { Global, Module } from '@nestjs/common';
import { AuthModule } from './auth.module';
import { MfaPolicyService } from './mfa-policy';
import { MfaEnforcementInterceptor } from './mfa-enforcement.interceptor';

/**
 * Global so the Phase 6 D-4 enforcement interceptor and any guard can resolve
 * the same role policy. AuthModule is imported explicitly because
 * MfaPolicyService depends on AccountSecurityService (declared there).
 */
@Global()
@Module({
  imports: [AuthModule],
  providers: [MfaPolicyService, MfaEnforcementInterceptor],
  exports: [MfaPolicyService, MfaEnforcementInterceptor],
})
export class MfaPolicyModule {}
