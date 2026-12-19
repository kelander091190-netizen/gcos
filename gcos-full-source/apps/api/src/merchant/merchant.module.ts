import { Module } from '@nestjs/common';
import { OrderModule } from '../order/order.module';
import { RefundModule } from '../refund/refund.module';
import { PlatformModule } from '../platform/platform.module';
import { ProductModule } from '../product/product.module';
import { PlatformGuard } from '../platform/platform.guard';
import { MerchantController } from './merchant.controller';
import { MerchantOperationsController } from './merchant-operations.controller';
import { MerchantOperationsService } from './merchant-operations.service';
import { MerchantTeamController } from './merchant-team.controller';
import { MerchantTeamService } from './merchant-team.service';
import { OnboardingService } from './onboarding.service';
import { OnboardingController, PlatformOnboardingController } from './onboarding.controller';
import { MerchantService } from './merchant.service';

@Module({
  imports: [OrderModule, RefundModule, PlatformModule, ProductModule],
  controllers: [
    MerchantController,
    MerchantOperationsController,
    MerchantTeamController,
    OnboardingController,
    PlatformOnboardingController,
  ],
  providers: [
    MerchantService,
    MerchantOperationsService,
    MerchantTeamService,
    OnboardingService,
    PlatformGuard,
  ],
  exports: [MerchantService, MerchantTeamService, OnboardingService],
})
export class MerchantModule {}
