import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { PlatformGuard, RequirePlatform } from '../../platform/platform.guard';
import { CmsContentService, type CmsStatus } from './cms-content.service';
import { CmsPublishDto, CmsQueryDto, CmsResolveQueryDto, CmsUpsertDto } from './cms.dto';

/** Internal CMS management: existing frozen platform bits, no new migration. */
@ApiTags('Internal CMS')
@Controller('platform/website/cms')
@UseGuards(PlatformGuard)
export class PlatformCmsController {
  constructor(private readonly cms: CmsContentService) {}

  @Get('entries')
  @RequirePlatform('platform:dashboard:read')
  @ApiOperation({ operationId: 'platformCmsEntries', summary: '[INTERNAL_SIMULATION] CMS 内容列表' })
  entries(@Query() query: CmsQueryDto, @Req() req: Request) {
    return ok(
      this.cms.list({
        key: query.key,
        locale: query.locale,
        status: query.status as CmsStatus | undefined,
      }),
      req.requestId,
    );
  }

  @Post('entries')
  @RequirePlatform('platform:role:manage')
  @ApiOperation({ operationId: 'platformCmsUpsert', summary: '[INTERNAL_SIMULATION] 保存 CMS 草稿' })
  upsert(@Body() dto: CmsUpsertDto, @Req() req: Request) {
    return ok(this.cms.upsertDraft(dto), req.requestId);
  }

  @Post('entries/:key/publish')
  @RequirePlatform('platform:role:manage')
  @ApiOperation({ operationId: 'platformCmsPublish', summary: '[INTERNAL_SIMULATION] 发布 CMS 版本' })
  publish(@Param('key') key: string, @Body() dto: CmsPublishDto, @Req() req: Request) {
    return ok(this.cms.publish(key, dto.locale), req.requestId);
  }
}

/** Public read surface: only PUBLISHED entries, no draft leakage. */
@ApiTags('Public CMS')
@Controller('website/content')
export class PublicCmsController {
  constructor(private readonly cms: CmsContentService) {}

  @Get(':key')
  @ApiOperation({
    operationId: 'publicCmsResolve',
    summary: 'Resolve a published CMS entry with locale fallback',
  })
  resolve(@Param('key') key: string, @Query() query: CmsResolveQueryDto, @Req() req: Request) {
    const entry = this.cms.resolve(key, query.locale);
    req.res?.setHeader('Cache-Control', 'no-store');
    return ok(entry, req.requestId);
  }

  @Get('announcements/list')
  @ApiOperation({ operationId: 'publicCmsAnnouncements', summary: 'Published announcements (internal)' })
  announcements(@Query() query: CmsResolveQueryDto, @Req() req: Request) {
    return ok(this.cms.announcements(query.locale), req.requestId);
  }

  @Get('maintenance/page')
  @ApiOperation({ operationId: 'publicCmsMaintenance', summary: 'Published maintenance page (internal)' })
  maintenance(@Query() query: CmsResolveQueryDto, @Req() req: Request) {
    return ok(this.cms.maintenance(query.locale), req.requestId);
  }
}
