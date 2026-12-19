import { Module } from '@nestjs/common';
import { MerchantRoleGuard } from '../auth/merchant-role.guard';
import { WebsiteController } from './website.controller';
import { WebsiteService } from './website.service';
import { PublicWebsiteController } from './public-website.controller';
import { PublicWebsiteService } from './public-website.service';
import { TemplateService } from './template.service';
import { PlatformGuard } from '../platform/platform.guard';
import { CmsContentService } from './cms/cms-content.service';
import { PlatformCmsController, PublicCmsController } from './cms/cms.controller';
import { GeoLocalizationService } from './geo/geo-localization.service';
import { GeoController } from './geo/geo.controller';

/**
 * GCOS Website Builder module.
 *  - W1-A: merchant editor API (SessionGuard).
 *  - W1-C: anonymous public website read API + authorized image proxy.
 */
@Module({
  controllers: [
    WebsiteController,
    PublicWebsiteController,
    PlatformCmsController,
    PublicCmsController,
    GeoController,
  ],
  providers: [
    WebsiteService,
    PublicWebsiteService,
    TemplateService,
    MerchantRoleGuard,
    PlatformGuard,
    CmsContentService,
    GeoLocalizationService,
  ],
  exports: [CmsContentService, GeoLocalizationService],
})
export class WebsiteModule {}
