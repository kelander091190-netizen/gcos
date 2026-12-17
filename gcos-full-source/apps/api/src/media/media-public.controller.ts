import { Controller, Get, Headers, Ip, Param, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { mediaHttpException } from './media.errors';
import { MediaPublicTrackingService } from './media-public-tracking.service';

/**
 * Anonymous public tracking redirect: GET /api/v1/t/:slug
 *
 *  - NO SessionGuard, NO cookies, NO credentials.
 *  - 200 -> { ok, data: { slug, destination_path, deduplicated }, request_id }
 *  - 404 SLUG_NOT_FOUND   (unknown / malformed slug OR unsafe stored target — fail-closed)
 *  - 410 LINK_GONE         (inactive OR expired — never distinguished)
 *  - 429 RATE_LIMITED      (per IP+slug sliding window; X-RateLimit-Scope: in-process)
 */
@ApiTags('Media Public')
@Controller('t')
export class MediaPublicController {
  constructor(private readonly tracking: MediaPublicTrackingService) {}

  @Get(':slug')
  async redirect(
    @Param('slug') slug: string,
    @Headers('user-agent') userAgent: string | undefined,
    @Ip() ip: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<unknown> {
    const requestId = req.requestId || 'unknown';
    const cfg = this.tracking.publicConfig();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-RateLimit-Scope', cfg.scope);
    res.setHeader('X-RateLimit-Limit', String(cfg.max));
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const result = await this.tracking.resolve(slug, { ip, userAgent }, requestId);
      return ok(result, requestId);
    } catch (error) {
      throw mediaHttpException(error, requestId);
    }
  }
}
