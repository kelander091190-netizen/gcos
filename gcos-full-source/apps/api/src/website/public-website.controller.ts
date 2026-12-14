import { Controller, Get, Param, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { apiError } from '../common/api-error';
import { PublicWebsiteService } from './public-website.service';

/**
 * GCOS Website Builder W1-C — PUBLIC website read endpoints.
 *
 * NO SessionGuard: global visitors are anonymous. There is NO tenant_id input
 * anywhere; the tenant is derived server-side from public_website_index. All
 * business reads are tenant-scoped in the service layer (RLS FORCE) and are
 * fail-closed. No internal ids, draft data, private paths or errors leak out.
 */
@ApiTags('Public Website')
@Controller('public/websites')
export class PublicWebsiteController {
  constructor(private readonly sites: PublicWebsiteService) {}

  @Get(':slug')
  @ApiOperation({
    operationId: 'publicWebsiteGet',
    summary: 'Get a published public website (anonymous)',
  })
  async get(
    @Param('slug') slug: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    // P3-1: explicit no-store at the API layer. passthrough keeps NestJS's
    // normal ok() envelope + global filter/interceptor handling intact; only
    // the header is set here. Unpublish/rollback must never be masked by a
    // shared cache. The response BODY is unchanged.
    res.setHeader('Cache-Control', 'no-store');
    const data = await this.sites.getPublicWebsite(slug);
    return ok(data, req.requestId);
  }

  /**
   * Authorized image proxy. Bytes are streamed from the PRIVATE object store
   * only after a FRESH per-request authorization; the browser never sees a
   * MinIO endpoint or an internal object key. Uses @Res to stream binary data.
   */
  @Get(':slug/images/:fileId')
  @ApiOperation({
    operationId: 'publicWebsiteImage',
    summary: 'Stream an authorized image of a published website (anonymous)',
  })
  async image(
    @Param('slug') slug: string,
    @Param('fileId') fileId: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const { stream, contentType } = await this.sites.resolvePublicImage(slug, fileId);
      res.status(200);
      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      stream.on('error', () => {
        // Never emit stack traces / SQL / object-store errors to visitors.
        if (!res.headersSent) {
          res
            .status(404)
            .json(apiError('WEBSITE_NOT_FOUND', 'Image is not available', req.requestId));
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res
          .status(404)
          .json(apiError('WEBSITE_NOT_FOUND', 'Image is not available', req.requestId));
      }
    }
  }
}
