import { Module } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { AccountSecurityService } from './account-security.service';
import { AccountSecurityController } from './account-security.controller';
import { SessionGuard } from './session.guard';
import { StepUpService } from './step-up.service';

@Module({
  controllers: [AuthController, AccountSecurityController],
  providers: [AuthService, AccountSecurityService, SessionGuard, StepUpService],
  exports: [AuthService, AccountSecurityService, SessionGuard, StepUpService],
})
export class AuthModule {}
