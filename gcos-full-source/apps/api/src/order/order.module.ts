import { Module } from '@nestjs/common';
import { OrderService } from './order.service';
import { OrderController } from './order.controller';
import { PublicOrderController } from './public-order.controller';

/** MVP-03 orders & delivery. MinioModule is global (S3_CLIENT/S3_BUCKET). */
@Module({
  controllers: [OrderController, PublicOrderController],
  providers: [OrderService],
  exports: [OrderService],
})
export class OrderModule {}
