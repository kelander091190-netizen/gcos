import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { MerchantRoleGuard } from '../../auth/merchant-role.guard';
import { CommercialPlatformGuard } from '../../platform/commercial-platform.guard';
import { PlatformGuard } from '../../platform/platform.guard';
import { PlatformModule } from '../../platform/platform.module';
import { FinanceGovernanceController } from './finance-governance.controller';
import { FinanceGovernanceService } from './finance-governance.service';

/** Phase 24 C4/C5 governance HTTP + persistence module. */
@Module({
  imports: [AuthModule, PlatformModule],
  controllers: [FinanceGovernanceController],
  providers: [FinanceGovernanceService, MerchantRoleGuard, PlatformGuard, CommercialPlatformGuard],
  exports: [FinanceGovernanceService],
})
export class FinanceGovernanceModule {}
