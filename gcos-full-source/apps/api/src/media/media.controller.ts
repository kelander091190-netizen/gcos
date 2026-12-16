import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantOwnerOnly, MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { mediaError, mediaHttpException } from './media.errors';
import { isValidMediaId } from './media.logic';
import type { MediaActor } from './media.repository';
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
import { MediaNoStoreInterceptor } from './media-no-store.interceptor';
import {
  AddLeadActivityDto,
  AddLeadNoteDto,
  AnalyticsOverviewQueryDto,
  AnalyticsRangeQueryDto,
  BatchDistributionsDto,
  BindChannelDto,
  CampaignStatusDto,
  ComputeOrderAttributionDto,
  CreateAssetVersionDto,
  CreateCampaignDto,
  CreateDistributionDto,
  CreateLeadDto,
  CreateTrackingLinkDto,
  DispatchDistributionsDto,
  ImportAssetDto,
  IngestAttributionDto,
  InsightActionDto,
  InsightDismissDto,
  ListAssetsQueryDto,
  ListAttributionOrdersQueryDto,
  ListCampaignsQueryDto,
  ListChannelsQueryDto,
  ListDistributionsQueryDto,
  ListInsightsQueryDto,
  ListLeadsQueryDto,
  LeadRetentionPolicyDto,
  ListTrackingLinksQueryDto,
  MediaWindowQueryDto,
  QueueDistributionDto,
  ReconcileDistributionDto,
  RefreshAnalyticsDto,
  UpdateTrackingLinkDto,
  ReviewAssetDto,
  UpdateAssetDto,
  UpdateCampaignDto,
  UpdateLeadDto,
} from './media.dto';

const ORDER_NO_RE = /^GC-[0-9]{8}-[A-Z0-9]{8}$/;

/**
 * GCOS Media native merchant API (prefix /api/v1/media).
 *
 * Security posture:
 *  - Class-level SessionGuard. tenantId / userId come ONLY from req.auth
 *    (server-derived from app_session + membership), never from params/query/body.
 *  - Mutations add MerchantRoleGuard with an explicit capability from the frozen
 *    MerchantPermission matrix (READ/CREATE/UPDATE/DELETE/PUBLISH/REVIEW).
 *  - Every read is RLS-scoped (withTenant SET LOCAL app.tenant_id), so an id
 *    owned by another tenant resolves to 404 MEDIA_NOT_FOUND.
 *  - All responses are Cache-Control: no-store and carry `request_id`
 *    (ok() envelope: { ok: true, data, request_id }).
 *  - Errors are thrown as JSON envelopes { error: { code, message, request_id, retryable, details? } }.
 */
@ApiTags('Media')
@Controller('media')
@UseGuards(SessionGuard)
@UseInterceptors(MediaNoStoreInterceptor)
export class MediaController {
  constructor(
    private readonly media: MediaService,
    private readonly channels: MediaChannelsService,
    private readonly assets: MediaAssetsService,
    private readonly distributions: MediaDistributionsService,
    private readonly analytics: MediaAnalyticsService,
    private readonly growth: MediaGrowthService,
    private readonly leads: MediaLeadsService,
    private readonly campaigns: MediaCampaignsService,
    private readonly attribution: MediaAttributionService,
    private readonly worker: MediaDistributionWorker,
  ) {}

  /* ------------------------------ helpers ------------------------------- */

  private actor(req: Request): MediaActor {
    const auth = req.auth;
    if (!auth) throw mediaError.forbidden('Authentication context is missing');
    return { tenantId: auth.tenantId, userId: auth.userId, role: auth.role, sessionId: auth.sessionId };
  }

  private requestId(req: Request): string {
    return req.requestId || 'unknown';
  }

  /** Validate a path id before it reaches SQL (returns 400 MEDIA_INVALID_INPUT). */
  private id(value: string, name = 'id'): string {
    if (!isValidMediaId(value)) throw mediaError.invalidInput(`${name} must be a 26-character ULID`);
    return value;
  }

  private orderNo(value: string): string {
    if (!ORDER_NO_RE.test(value)) {
      throw mediaError.invalidInput('orderNo must match GC-YYYYMMDD-XXXXXXXX');
    }
    return value;
  }

  /** Run a handler, wrapping the payload in ok() and mapping domain errors to HTTP. */
  private async respond<T>(req: Request, fn: () => Promise<T>): Promise<unknown> {
    const requestId = this.requestId(req);
    try {
      return ok(await fn(), requestId);
    } catch (error) {
      throw mediaHttpException(error, requestId);
    }
  }

  /* --------------------------- home + usage ---------------------------- */

  @Get('home/overview')
  async homeOverview(@Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.media.homeOverview(this.actor(req)));
  }

  @Get('usage')
  async usage(@Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.media.usage(this.actor(req)));
  }

  /* ------------------------------ channels ------------------------------ */

  @Get('channels/providers')
  async listProviders(@Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.channels.listProviders(this.actor(req)));
  }

  @Get('channels')
  async listChannels(@Query() query: ListChannelsQueryDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.channels.listChannels(this.actor(req), query));
  }

  @Post('channels')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  async bindChannel(@Body() dto: BindChannelDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.channels.bindChannel(this.actor(req), dto));
  }

  @Get('channels/:id')
  async getChannel(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.channels.getChannel(this.actor(req), this.id(id)));
  }

  @Post('channels/:id/health-check')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async healthCheckChannel(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.channels.healthCheck(this.actor(req), this.id(id)));
  }

  @Post('channels/:id/pause')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async pauseChannel(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.channels.pause(this.actor(req), this.id(id)));
  }

  @Post('channels/:id/resume')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async resumeChannel(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.channels.resume(this.actor(req), this.id(id)));
  }

  @Post('channels/:id/disconnect')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async disconnectChannel(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.channels.disconnect(this.actor(req), this.id(id)));
  }

  /* ------------------------------- assets ------------------------------- */

  @Get('assets')
  async listAssets(@Query() query: ListAssetsQueryDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.assets.listAssets(this.actor(req), query));
  }

  @Post('assets/import')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  async importAsset(@Body() dto: ImportAssetDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.assets.importAsset(this.actor(req), dto));
  }

  @Get('assets/:id')
  async getAsset(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.assets.getAsset(this.actor(req), this.id(id)));
  }

  @Patch('assets/:id')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async updateAsset(
    @Param('id') id: string,
    @Body() dto: UpdateAssetDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.assets.updateAsset(this.actor(req), this.id(id), dto));
  }

  @Post('assets/:id/archive')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async archiveAsset(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.assets.archiveAsset(this.actor(req), this.id(id)));
  }

  @Delete('assets/:id')
  @RequireMerchantPermission(MerchantPermission.DELETE)
  @UseGuards(MerchantRoleGuard)
  async deleteAsset(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.assets.deleteAsset(this.actor(req), this.id(id)));
  }

  @Post('assets/:id/versions')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async createAssetVersion(
    @Param('id') id: string,
    @Body() dto: CreateAssetVersionDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.assets.createVersion(this.actor(req), this.id(id), dto));
  }

  @Post('assets/:id/review')
  @RequireMerchantPermission(MerchantPermission.REVIEW)
  @UseGuards(MerchantRoleGuard)
  async reviewAsset(
    @Param('id') id: string,
    @Body() dto: ReviewAssetDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.assets.reviewAsset(this.actor(req), this.id(id), dto));
  }

  /* ---------------------------- distributions --------------------------- */

  @Post('distributions/batch')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  async createDistributionBatch(
    @Body() dto: BatchDistributionsDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<unknown> {
    res.status(200);
    return this.respond(req, () =>
      this.distributions.createBatch(this.actor(req), dto, { requestId: this.requestId(req) }),
    );
  }

  @Post('distributions/dispatch')
  @RequireMerchantPermission(MerchantPermission.PUBLISH)
  @MerchantOwnerOnly()
  @UseGuards(MerchantRoleGuard)
  async dispatchDistributions(
    @Body() dto: DispatchDistributionsDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, async () => {
      // R-4: the merchant-triggered dispatch is scoped to the caller's own tenant.
      const summary = await this.worker.runOnce(new Date(), {
        limit: dto?.limit ?? undefined,
        tenantId: this.actor(req).tenantId,
      });
      // Aggregate counters only: never expose other tenants' ids from this trigger.
      return {
        dispatch: {
          claimed: summary.claimed,
          succeeded: summary.succeeded,
          failed: summary.failed,
          retry_wait: summary.retry_wait,
          dead_letter: summary.dead_letter,
          unknown_result: summary.unknown_result,
          reconciled: summary.reconciled,
          fenced: summary.fenced,
          skipped: summary.skipped,
          errored: summary.errored,
        },
      };
    });
  }

  @Post('distributions')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  async createDistribution(
    @Body() dto: CreateDistributionDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<unknown> {
    const requestId = this.requestId(req);
    try {
      const result = await this.distributions.create(this.actor(req), dto, {
        requestId,
        headerIdempotencyKey: req.header('idempotency-key') ?? null,
      });
      if (!result.created) res.status(200);
      return ok(
        { distribution: result.distribution, created: result.created, idempotent_replay: !result.created },
        requestId,
      );
    } catch (error) {
      throw mediaHttpException(error, requestId);
    }
  }

  @Get('distributions')
  async listDistributions(
    @Query() query: ListDistributionsQueryDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.distributions.listDistributions(this.actor(req), query));
  }

  @Get('distributions/:id')
  async getDistribution(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.distributions.getDistribution(this.actor(req), this.id(id)));
  }

  @Post('distributions/:id/retry')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async retryDistribution(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () =>
      this.distributions.retry(this.actor(req), this.id(id), this.requestId(req)),
    );
  }

  @Post('distributions/:id/queue')
  @RequireMerchantPermission(MerchantPermission.PUBLISH)
  @UseGuards(MerchantRoleGuard)
  async queueDistribution(
    @Param('id') id: string,
    @Body() dto: QueueDistributionDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () =>
      this.distributions.queue(this.actor(req), this.id(id), dto ?? {}, this.requestId(req)),
    );
  }

  @Post('distributions/:id/reconcile')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async reconcileDistribution(
    @Param('id') id: string,
    @Body() dto: ReconcileDistributionDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () =>
      this.distributions.reconcile(this.actor(req), this.id(id), dto, this.requestId(req)),
    );
  }

  @Post('distributions/:id/cancel')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async cancelDistribution(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.distributions.cancel(this.actor(req), this.id(id)));
  }

  /* ------------------------------ analytics ----------------------------- */

  @Get('analytics/overview')
  async analyticsOverview(
    @Query() query: AnalyticsOverviewQueryDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.analytics.analyticsOverview(this.actor(req), query));
  }

  @Get('analytics/channels')
  async analyticsChannels(
    @Query() query: AnalyticsRangeQueryDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.analytics.analyticsChannels(this.actor(req), query));
  }

  @Get('analytics/content')
  async analyticsContent(
    @Query() query: AnalyticsRangeQueryDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.analytics.analyticsContent(this.actor(req), query));
  }

  @Get('analytics/quality')
  async analyticsQuality(
    @Query() query: AnalyticsRangeQueryDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.analytics.analyticsQuality(this.actor(req), query));
  }

  @Get('analytics/anomalies')
  async analyticsAnomalies(
    @Query() query: AnalyticsRangeQueryDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.analytics.analyticsAnomalies(this.actor(req), query));
  }

  @Post('analytics/refresh')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async refreshAnalytics(@Body() dto: RefreshAnalyticsDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.analytics.refresh(this.actor(req), dto));
  }

  /* ------------------------------- growth ------------------------------- */

  @Get('growth/funnel')
  async growthFunnel(@Query() query: MediaWindowQueryDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.growth.funnel(this.actor(req), query));
  }

  @Get('growth/lead-sources')
  async growthLeadSources(@Query() query: MediaWindowQueryDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.growth.leadSources(this.actor(req), query));
  }

  @Get('growth/insights')
  async listInsights(@Query() query: ListInsightsQueryDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.growth.listInsights(this.actor(req), query));
  }

  @Post('growth/insights/recompute')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async recomputeInsights(@Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.growth.recomputeInsights(this.actor(req)));
  }

  @Post('growth/insights/:id/acknowledge')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async acknowledgeInsight(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.growth.acknowledgeInsight(this.actor(req), this.id(id)));
  }

  @Post('growth/insights/:id/action')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async actionInsight(
    @Param('id') id: string,
    @Body() dto: InsightActionDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () =>
      this.growth.actionInsight(this.actor(req), this.id(id), dto.note),
    );
  }

  @Post('growth/insights/:id/dismiss')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async dismissInsight(
    @Param('id') id: string,
    @Body() dto: InsightDismissDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () =>
      this.growth.dismissInsight(this.actor(req), this.id(id), dto?.note),
    );
  }

  /* -------------------------------- leads ------------------------------- */

  @Get('leads')
  async listLeads(@Query() query: ListLeadsQueryDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.leads.listLeads(this.actor(req), query));
  }

  @Post('leads')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  async createLead(@Body() dto: CreateLeadDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.leads.createLead(this.actor(req), dto));
  }

  @Get('leads/retention-policy')
  async getLeadRetentionPolicy(@Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.leads.getRetentionPolicy(this.actor(req)));
  }

  @Patch('leads/retention-policy')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async updateLeadRetentionPolicy(
    @Body() dto: LeadRetentionPolicyDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.leads.updateRetentionPolicy(this.actor(req), dto));
  }

  @Get('leads/:id')
  async getLead(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.leads.getLead(this.actor(req), this.id(id)));
  }

  @Patch('leads/:id')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async updateLead(
    @Param('id') id: string,
    @Body() dto: UpdateLeadDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.leads.updateLead(this.actor(req), this.id(id), dto));
  }

  @Post('leads/:id/notes')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  async addLeadNote(
    @Param('id') id: string,
    @Body() dto: AddLeadNoteDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.leads.addNote(this.actor(req), this.id(id), dto));
  }

  @Post('leads/:id/activity')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  async addLeadActivity(
    @Param('id') id: string,
    @Body() dto: AddLeadActivityDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.leads.addActivity(this.actor(req), this.id(id), dto));
  }

  /* ------------------------------ campaigns ----------------------------- */

  @Get('campaigns')
  async listCampaigns(@Query() query: ListCampaignsQueryDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.campaigns.listCampaigns(this.actor(req), query));
  }

  @Post('campaigns')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  async createCampaign(@Body() dto: CreateCampaignDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.campaigns.createCampaign(this.actor(req), dto));
  }

  @Get('campaigns/:id')
  async getCampaign(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.campaigns.getCampaign(this.actor(req), this.id(id)));
  }

  @Patch('campaigns/:id')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async updateCampaign(
    @Param('id') id: string,
    @Body() dto: UpdateCampaignDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.campaigns.updateCampaign(this.actor(req), this.id(id), dto));
  }

  @Post('campaigns/:id/status')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async setCampaignStatus(
    @Param('id') id: string,
    @Body() dto: CampaignStatusDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () =>
      this.campaigns.setCampaignStatus(this.actor(req), this.id(id), dto),
    );
  }

  @Get('campaigns/:id/performance')
  async campaignPerformance(@Param('id') id: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () =>
      this.campaigns.campaignPerformance(this.actor(req), this.id(id)),
    );
  }

  /* ---------------------------- tracking links -------------------------- */

  @Get('tracking-links')
  async listTrackingLinks(
    @Query() query: ListTrackingLinksQueryDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.campaigns.listTrackingLinks(this.actor(req), query));
  }

  @Patch('tracking-links/:id')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async updateTrackingLink(
    @Param('id') id: string,
    @Body() dto: UpdateTrackingLinkDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () => this.campaigns.updateTrackingLink(this.actor(req), this.id(id), dto));
  }

  @Post('tracking-links')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  async createTrackingLink(@Body() dto: CreateTrackingLinkDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.campaigns.createTrackingLink(this.actor(req), dto));
  }

  /* ----------------------------- attribution ---------------------------- */

  @Post('attribution/ingest')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  async ingestAttribution(@Body() dto: IngestAttributionDto, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () => this.attribution.ingest(this.actor(req), dto));
  }

  @Get('attribution/orders')
  async listAttributionOrders(
    @Query() query: ListAttributionOrdersQueryDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () =>
      this.attribution.listOrderAttributions(this.actor(req), query),
    );
  }

  @Post('attribution/orders/:orderNo/compute')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  async computeOrderAttribution(
    @Param('orderNo') orderNo: string,
    @Body() dto: ComputeOrderAttributionDto,
    @Req() req: Request,
  ): Promise<unknown> {
    return this.respond(req, () =>
      this.attribution.attributeOrder(this.actor(req), this.orderNo(orderNo), dto),
    );
  }

  @Get('attribution/orders/:orderNo')
  async getOrderAttribution(@Param('orderNo') orderNo: string, @Req() req: Request): Promise<unknown> {
    return this.respond(req, () =>
      this.attribution.getOrderAttribution(this.actor(req), this.orderNo(orderNo)),
    );
  }
}
