import { Module, forwardRef } from '@nestjs/common';
import { UnifiedModule } from '../unified/unified.module';
import { MerchantRoleGuard } from '../auth/merchant-role.guard';
import { PlatformGuard } from '../platform/platform.guard';
import { PlatformDatabaseModule } from '../db/platform-database.module';
import { MediaController } from './media.controller';
import { MediaPublicController } from './media-public.controller';
import { PlatformMediaController, PlatformMediaService } from './platform-media.controller';
import { MediaPublicTrackingService } from './media-public-tracking.service';
import { MediaNoStoreInterceptor } from './media-no-store.interceptor';
import { MediaService } from './media.service';
import { MediaChannelsService } from './media-channels.service';
import { MediaAssetsService } from './media-assets.service';
import { MediaDistributionsService } from './media-distributions.service';
import { MediaAnalyticsService } from './media-analytics.service';
import { MediaGrowthService } from './media-growth.service';
import { MediaLeadsService } from './media-leads.service';
import { MediaCampaignsService } from './media-campaigns.service';
import { MediaAttributionService } from './media-attribution.service';
import { MediaDistributionWorker } from './distribution.worker';
import { MediaRepository } from './media.repository';
import { ChannelAdapterRegistry } from './channel-adapter/channel-adapter.registry';
import { MockChannelAdapter } from './channel-adapter/mock-channel.adapter';

/**
 * GCOS Media native module (Phase 36-37).
 *
 *  - SessionGuard (reused as-is, class-level on MediaController) resolves
 *    {userId, tenantId, role} from app_session + membership.
 *  - MerchantRoleGuard (reused as-is) is declared here exactly like WebsiteModule
 *    so per-route @RequireMerchantPermission(...) capability gates resolve.
 *  - DATABASE_POOL is provided globally by DatabaseModule.
 *  - MediaDistributionWorker only starts polling on MEDIA_WORKER_ENABLED=1.
 */
@Module({
  imports: [PlatformDatabaseModule, forwardRef(() => UnifiedModule)],
  controllers: [MediaController, MediaPublicController, PlatformMediaController],
  providers: [
    MediaNoStoreInterceptor,
    MediaRepository,
    MockChannelAdapter,
    ChannelAdapterRegistry,
    MediaChannelsService,
    MediaAssetsService,
    MediaDistributionsService,
    MediaAnalyticsService,
    MediaGrowthService,
    MediaLeadsService,
    MediaCampaignsService,
    MediaAttributionService,
    MediaDistributionWorker,
    MediaPublicTrackingService,
    PlatformMediaService,
    MediaService,
    MerchantRoleGuard,
    PlatformGuard,
  ],
  exports: [MediaService, MediaAnalyticsService, MediaDistributionWorker],
})
export class MediaModule {}
