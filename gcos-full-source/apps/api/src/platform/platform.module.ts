import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PlatformService } from './platform.service';
import { PlatformAuditQueryService } from './platform-audit-query.service';
import { PlatformAuthController } from './platform-auth.controller';
import { PlatformController } from './platform.controller';
import { PlatformGuard } from './platform.guard';
import { CategoryPolicyAdminService } from './category-policy.service';

@Module({
  imports: [AuthModule],
  controllers: [PlatformAuthController, PlatformController],
  providers: [PlatformService, PlatformAuditQueryService, PlatformGuard, CategoryPolicyAdminService],
  exports: [PlatformService, PlatformAuditQueryService, CategoryPolicyAdminService],
})
export class PlatformModule {}
