import { Injectable } from '@nestjs/common';
import { MediaAnalyticsService } from './media-analytics.service';
import type { MediaActor } from './media.repository';

/**
 * Media facade for the read-only "home" surface (overview + usage). All numbers
 * come from MediaAnalyticsService (SQL over tenant rows, RLS-scoped).
 */
@Injectable()
export class MediaService {
  constructor(private readonly analytics: MediaAnalyticsService) {}

  homeOverview(actor: MediaActor): Promise<{ overview: Record<string, unknown> }> {
    return this.analytics.homeOverview(actor);
  }

  usage(actor: MediaActor): Promise<{ usage: Record<string, unknown> }> {
    return this.analytics.getUsage(actor) as unknown as Promise<{ usage: Record<string, unknown> }>;
  }
}
