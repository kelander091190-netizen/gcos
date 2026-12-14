import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { OpsModule } from '../ops/ops.module';
import { CommercialPlatformGuard } from '../platform/commercial-platform.guard';
import { MerchantReportingController, PlatformReportingController } from './reporting.controller';
import { ReportingService } from './reporting.service';

/**
 * Phase 13 read-only reporting module.
 *
 * The main agent owns app.module.ts and must add `ReportingModule` to imports.
 * This module imports OpsModule solely for the read-only OPS_READ_STORE port;
 * it does not change Ops write paths or the runtime default mode.
 */
@Module({
  imports: [AuthModule, OpsModule],
  controllers: [MerchantReportingController, PlatformReportingController],
  providers: [CommercialPlatformGuard, ReportingService],
  exports: [ReportingService],
})
export class ReportingModule {}
