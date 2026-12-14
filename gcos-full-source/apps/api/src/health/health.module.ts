import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  controllers: [HealthController],
  providers: [
    {
      provide: HealthService,
      useFactory: () => new HealthService(process.env.API_VERSION ?? '0.1.0-m1a1'),
    },
  ],
})
export class HealthModule {}
