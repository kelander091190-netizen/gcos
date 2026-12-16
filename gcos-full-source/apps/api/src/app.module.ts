import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { RequestIdMiddleware } from './common/request-id.middleware';
import { MfaEnforcementInterceptor } from './auth/mfa-enforcement.interceptor';
import { RateLimitModule } from './common/rate-limit/rate-limit.module';
import { HealthModule } from './health/health.module';
import { DatabaseModule } from './db/database.module';
import { AuthModule } from './auth/auth.module';
import { MfaPolicyModule } from './auth/mfa-policy.module';
import { MerchantModule } from './merchant/merchant.module';
import { StoreModule } from './store/store.module';
import { MinioModule } from './files/minio.module';
import { FileModule } from './files/file.module';
import { ProductModule } from './product/product.module';
import { OrderModule } from './order/order.module';
import { PlatformModule } from './platform/platform.module';
import { PlatformOperationsModule } from './platform/platform-operations.module';
import { WebsiteModule } from './website/website.module';
import { QuoteModule } from './quote/quote.module';
import { CartModule } from './cart/cart.module';
import { BuyerModule } from './buyer/buyer.module';
import { PaymentIntakeModule } from './payment-intake/payment-intake.module';
import { FinancialLedgerModule } from './financial-ledger/financial-ledger.module';
import { FinanceGovernanceModule } from './financial-ledger/governance/finance-governance.module';
import { RefundModule } from './refund/refund.module';
import { IdentityModule } from './identity/identity.module';
import { OrderBindingModule } from './order-binding/order-binding.module';
import { OpsModule } from './ops/ops.module';
import { RecoveryRuntimeModule } from './payment-intake/runtime/recovery-runtime.module';
import { FinancialObservationModule } from './financial-ledger/observation/financial-observation.module';
import { FinancialRecoveryModule } from './financial-ledger/observation/financial-recovery.module';
import { ProvidersModule } from './providers/providers.module';
import { SettlementModule } from './settlement/settlement.module';
import { ReportingModule } from './reporting/reporting.module';
import { UnifiedModule } from './unified/unified.module';
import { FeesModule } from './fees/fees.module';
import { MediaModule } from './media/media.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    RateLimitModule,
    DatabaseModule,
    MfaPolicyModule,
    HealthModule,
    AuthModule,
    MerchantModule,
    StoreModule,
    MinioModule,
    FileModule,
    ProductModule,
    OrderModule,
    PlatformModule,
    PlatformOperationsModule,
    WebsiteModule,
    QuoteModule,
    CartModule,
    BuyerModule,
    PaymentIntakeModule,
    FinancialLedgerModule,
    FinanceGovernanceModule,
    RefundModule,
    IdentityModule,
    OrderBindingModule,
    OpsModule,
    RecoveryRuntimeModule,
    FinancialObservationModule,
    FinancialRecoveryModule,
    ProvidersModule,
    SettlementModule,
    ReportingModule,
    UnifiedModule,
    FeesModule,
    MediaModule,
  ],
  providers: [
    {
      provide: APP_INTERCEPTOR,
      useClass: MfaEnforcementInterceptor,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
