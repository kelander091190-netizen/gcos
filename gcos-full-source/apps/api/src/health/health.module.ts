import { Module } from '@nestjs/common';
import { OpsModule } from '../ops/ops.module';
import { DependencyCheckService } from '../ops/health/dependency-check.service';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  imports: [OpsModule],
  controllers: [HealthController],
  providers: [
    {
      provide: HealthService,
      inject: [DependencyCheckService],
      useFactory: (dependencies: DependencyCheckService) =>
        new HealthService(process.env.API_VERSION ?? '0.1.0-m1a1', dependencies),
    },
  ],
  exports: [HealthService],
})
export class HealthModule {}
