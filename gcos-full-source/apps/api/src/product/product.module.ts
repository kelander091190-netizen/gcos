import { Module } from '@nestjs/common';
import { FileModule } from '../files/file.module';
import { ProductService } from './product.service';
import { ProductController } from './product.controller';
import { CategoryPolicyService } from './category-policy.service';

@Module({
  imports: [FileModule],
  controllers: [ProductController],
  providers: [ProductService, CategoryPolicyService],
  exports: [ProductService, CategoryPolicyService],
})
export class ProductModule {}
