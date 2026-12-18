import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/auth.module';
import { MerchantRoleGuard } from '../../auth/merchant-role.guard';
import { CommercialPlatformGuard } from '../../platform/commercial-platform.guard';
import { PlatformGuard } from '../../platform/platform.guard';
import { PlatformModule } from '../../platform/platform.module';
import { FinancialObservationModule } from '../observation/financial-observation.module';
import { FinanceGovernanceController } from './finance-governance.controller';
import { FinanceGovernanceService } from './finance-governance.service';
import { FinanceExportService } from './finance-export.service';

/** Phase 24 C4/C5 governance HTTP + persistence module. */
@Module({
  imports: [AuthModule, PlatformModule, FinancialObservationModule],
  controllers: [FinanceGovernanceController],
  providers: [
    FinanceGovernanceService,
    FinanceExportService,
    MerchantRoleGuard,
    PlatformGuard,
    CommercialPlatformGuard,
  ],
  exports: [FinanceGovernanceService, FinanceExportService],
})
export class FinanceGovernanceModule {}
