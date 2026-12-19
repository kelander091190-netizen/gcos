import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { RequestIdMiddleware } from './common/request-id.middleware';
import { HealthModule } from './health/health.module';
import { DatabaseModule } from './db/database.module';
import { AuthModule } from './auth/auth.module';
import { MerchantModule } from './merchant/merchant.module';
import { StoreModule } from './store/store.module';
import { MinioModule } from './files/minio.module';
import { FileModule } from './files/file.module';
import { ProductModule } from './product/product.module';
import { OrderModule } from './order/order.module';
import { PlatformModule } from './platform/platform.module';
import { WebsiteModule } from './website/website.module';
import { QuoteModule } from './quote/quote.module';
import { CartModule } from './cart/cart.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    DatabaseModule,
    HealthModule,
    AuthModule,
    MerchantModule,
    StoreModule,
    MinioModule,
    FileModule,
    ProductModule,
    OrderModule,
    PlatformModule,
    WebsiteModule,
    QuoteModule,
    CartModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
