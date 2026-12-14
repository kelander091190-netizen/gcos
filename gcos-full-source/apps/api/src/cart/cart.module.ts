import { Module } from '@nestjs/common';
import { CartController } from './cart.controller';
import { CartService } from './cart.service';
import { PostgresCartCatalog, PostgresCartQuotes, PostgresCartRepository } from './cart.postgres';
import { CART_CATALOG, CART_QUOTES, CART_REPOSITORY } from './cart.ports';

/**
 * Production Cart wiring. All three ports are PostgreSQL adapters sharing the
 * global DATABASE_POOL. Every read/write runs through withTenant(), which binds
 * app.tenant_id with SET LOCAL and rolls back on failure. In-memory adapters
 * remain available only to explicitly constructed unit tests.
 */
@Module({
  controllers: [CartController],
  providers: [
    CartService,
    { provide: CART_CATALOG, useClass: PostgresCartCatalog },
    { provide: CART_QUOTES, useClass: PostgresCartQuotes },
    { provide: CART_REPOSITORY, useClass: PostgresCartRepository },
  ],
  exports: [CartService],
})
export class CartModule {}
