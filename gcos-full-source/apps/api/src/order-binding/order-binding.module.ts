import { Module } from '@nestjs/common';
import { OrderBindingService } from './order-binding.service';
import { PostgresOrderBindingRepository } from './postgres-order-binding.repository';

/** E-stage read-side module. Writes remain transactional inside settlement. */
@Module({
  providers: [PostgresOrderBindingRepository, OrderBindingService],
  exports: [OrderBindingService, PostgresOrderBindingRepository],
})
export class OrderBindingModule {}
