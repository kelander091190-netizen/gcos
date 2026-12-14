import { Module } from '@nestjs/common';
import { MerchantRoleGuard } from '../auth/merchant-role.guard';
import { CsrfGuard } from '../common/csrf/csrf.guard';
import { SettlementCenterController } from './settlement-center.controller';
import { SettlementCenterService } from './settlement-center.service';

/**
 * Phase 13 module. Registration in AppModule is handled by the coordinating
 * agent; this module has no side effects and touches no frozen module.
 */
@Module({
  controllers: [SettlementCenterController],
  providers: [SettlementCenterService, MerchantRoleGuard, CsrfGuard],
  exports: [SettlementCenterService],
})
export class SettlementModule {}
