import { Module } from '@nestjs/common';
import { RefundModule } from '../refund/refund.module';
import { CommercialPlatformGuard } from './commercial-platform.guard';
import { PlatformModule } from './platform.module';
import { PlatformOperationsController } from './platform-operations.controller';
import { PlatformOperationsService } from './platform-operations.service';

/**
 * Platform operations read module. It deliberately imports existing modules
 * instead of duplicating business logic or touching frozen SQL.
 */
@Module({
  imports: [PlatformModule, RefundModule],
  controllers: [PlatformOperationsController],
  providers: [PlatformOperationsService, CommercialPlatformGuard],
})
export class PlatformOperationsModule {}
