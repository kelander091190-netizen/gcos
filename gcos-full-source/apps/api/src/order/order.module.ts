import { Module } from '@nestjs/common';
import { OrderService } from './order.service';
import { OrderController } from './order.controller';
import { PublicOrderController } from './public-order.controller';
import { PaymentIntakeModule } from '../payment-intake/payment-intake.module';

/**
 * MVP-03 orders & delivery. MinioModule is global (S3_CLIENT/S3_BUCKET).
 * PaymentIntakeModule supplies the D-7 MOCK_ONLY authoritative payment bridge.
 */
@Module({
  imports: [PaymentIntakeModule],
  controllers: [OrderController, PublicOrderController],
  providers: [OrderService],
  exports: [OrderService],
})
export class OrderModule {}
