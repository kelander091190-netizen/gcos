import { Module } from '@nestjs/common';
import { MerchantRoleGuard } from '../auth/merchant-role.guard';
import { WebsiteController } from './website.controller';
import { WebsiteService } from './website.service';
import { PublicWebsiteController } from './public-website.controller';
import { PublicWebsiteService } from './public-website.service';
import { TemplateService } from './template.service';

/**
 * GCOS Website Builder module.
 *  - W1-A: merchant editor API (SessionGuard).
 *  - W1-C: anonymous public website read API + authorized image proxy.
 */
@Module({
  controllers: [WebsiteController, PublicWebsiteController],
  providers: [WebsiteService, PublicWebsiteService, TemplateService, MerchantRoleGuard],
})
export class WebsiteModule {}
