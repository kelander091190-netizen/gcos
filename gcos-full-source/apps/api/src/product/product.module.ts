import { Module } from '@nestjs/common';
import { FileModule } from '../files/file.module';
import { ProductService } from './product.service';
import { ProductController } from './product.controller';
import { CategoryPolicyService } from './category-policy.service';
import { CatalogAuthorizationBoundary } from './catalog-authorization-boundary';
import { CatalogInternalPolicy } from './catalog-internal-policy';

@Module({
  imports: [FileModule],
  controllers: [ProductController],
  providers: [ProductService, CategoryPolicyService, CatalogAuthorizationBoundary, CatalogInternalPolicy],
  exports: [ProductService, CategoryPolicyService, CatalogAuthorizationBoundary, CatalogInternalPolicy],
})
export class ProductModule {}
