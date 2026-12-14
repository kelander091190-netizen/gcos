import { Module } from '@nestjs/common';
import { ProductModule } from '../product/product.module';
import { QuoteService } from './quote.service';
import { QuoteController } from './quote.controller';

/**
 * S1-B Quote module. DATABASE_POOL is provided globally by DatabaseModule;
 * SessionGuard and PlatformGuard resolve their own dependencies from it.
 * ProductModule is imported for the ONB-004 CategoryPolicyService gate.
 */
@Module({
  imports: [ProductModule],
  controllers: [QuoteController],
  providers: [QuoteService],
  exports: [QuoteService],
})
export class QuoteModule {}
