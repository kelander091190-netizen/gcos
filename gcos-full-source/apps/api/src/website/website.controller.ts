import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Optional,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import {
  MerchantRoleGuard,
  RequireMerchantPermission,
} from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { WebsiteService } from './website.service';
import {
  CreatePageDto,
  CreateWebsiteDto,
  DuplicateTemplateDto,
  ImportTemplateDto,
  PublishDto,
  RenamePageDto,
  ReorderPagesDto,
  RollbackDto,
  ImportRegisteredTemplateDto,
  SaveTemplateDto,
  UpdateDraftDto,
  UpdateSettingsDto,
  UpdateWebsiteDto,
} from './website.dto';
import { THEME_PRESET_OPTIONS } from './site-settings';
import { TemplateService } from './template.service';

/**
 * Website Builder W1-A merchant API. All routes are behind SessionGuard; the
 * tenant is taken ONLY from req.auth (derived server-side), never from params,
 * query or body. No public render route is added in W1-A.
 */
@ApiTags('Website')
@Controller('website')
@UseGuards(SessionGuard)
export class WebsiteController {
  constructor(
    private readonly websites: WebsiteService,
    /** Optional only so legacy unit tests can construct the controller directly. */
    @Optional() private readonly templates?: TemplateService,
  ) {}

  private templateService(): TemplateService {
    if (!this.templates) {
      throw new BadRequestException('Template registry is not available');
    }
    return this.templates;
  }

  @Get()
  @ApiOperation({ operationId: 'websiteGetMine', summary: 'Get current tenant website' })
  async mine(@Req() req: Request) {
    const data = await this.websites.getMine(req.auth!.userId, req.auth!.tenantId);
    return ok(data, req.requestId);
  }

  @Post()
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'websiteCreate', summary: 'Create the primary website' })
  async create(@Body() dto: CreateWebsiteDto, @Req() req: Request) {
    const data = await this.websites.createWebsite(req.auth!.userId, req.auth!.tenantId, dto);
    return ok(data, req.requestId);
  }

  @Patch(':websiteId')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'websiteUpdate', summary: 'Update website name / slug' })
  async update(
    @Param('websiteId') websiteId: string,
    @Body() dto: UpdateWebsiteDto,
    @Req() req: Request,
  ) {
    const data = await this.websites.updateWebsite(
      req.auth!.userId,
      req.auth!.tenantId,
      websiteId,
      dto,
    );
    return ok(data, req.requestId);
  }

  @Get(':websiteId/pages')
  @ApiOperation({ operationId: 'websiteListPages', summary: 'List website pages' })
  async listPages(@Param('websiteId') websiteId: string, @Req() req: Request) {
    const data = await this.websites.listPages(req.auth!.userId, req.auth!.tenantId, websiteId);
    return ok(data, req.requestId);
  }

  @Post(':websiteId/pages')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'websiteCreatePage', summary: 'Create a website page' })
  async createPage(
    @Param('websiteId') websiteId: string,
    @Body() dto: CreatePageDto,
    @Req() req: Request,
  ) {
    const data = await this.websites.createPage(
      req.auth!.userId,
      req.auth!.tenantId,
      websiteId,
      dto,
    );
    return ok(data, req.requestId);
  }

  @Get('pages/:pageId')
  @ApiOperation({ operationId: 'websiteGetPage', summary: 'Get a page draft' })
  async getPage(@Param('pageId') pageId: string, @Req() req: Request) {
    const data = await this.websites.getPage(req.auth!.userId, req.auth!.tenantId, pageId);
    return ok(data, req.requestId);
  }

  @Patch('pages/:pageId/draft')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'websiteSaveDraft', summary: 'Save page draft blocks + theme' })
  async saveDraft(
    @Param('pageId') pageId: string,
    @Body() dto: UpdateDraftDto,
    @Req() req: Request,
  ) {
    const data = await this.websites.saveDraft(req.auth!.userId, req.auth!.tenantId, pageId, dto);
    return ok(data, req.requestId);
  }

  @Get(':websiteId/publish')
  @ApiOperation({ operationId: 'websiteGetPublish', summary: 'Get publish state' })
  async getPublish(@Param('websiteId') websiteId: string, @Req() req: Request) {
    const data = await this.websites.getPublish(req.auth!.userId, req.auth!.tenantId, websiteId);
    return ok(data, req.requestId);
  }

  @Post(':websiteId/publish')
  @RequireMerchantPermission(MerchantPermission.PUBLISH)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'websitePublish', summary: 'Publish website (atomic)' })
  async publish(
    @Param('websiteId') websiteId: string,
    @Body() dto: PublishDto,
    @Req() req: Request,
  ) {
    const data = await this.websites.publish(
      req.auth!.userId,
      req.auth!.tenantId,
      websiteId,
      dto ?? {},
    );
    return ok(data, req.requestId);
  }

  @Post(':websiteId/unpublish')
  @RequireMerchantPermission(MerchantPermission.PUBLISH)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'websiteUnpublish', summary: 'Unpublish website' })
  async unpublish(@Param('websiteId') websiteId: string, @Req() req: Request) {
    const data = await this.websites.unpublish(req.auth!.userId, req.auth!.tenantId, websiteId);
    return ok(data, req.requestId);
  }

  @Post(':websiteId/rollback')
  @RequireMerchantPermission(MerchantPermission.PUBLISH)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'websiteRollback', summary: 'Rollback to previous or an explicit release' })
  async rollback(
    @Param('websiteId') websiteId: string,
    @Body() dto: RollbackDto,
    @Req() req: Request,
  ) {
    const data = await this.websites.rollback(
      req.auth!.userId, req.auth!.tenantId, websiteId, dto?.releaseId,
    );
    return ok(data, req.requestId);
  }

  @Get('releases/:releaseId/preview')
  @ApiOperation({ operationId: 'websiteReleasePreview', summary: 'Read-only preview of an immutable release' })
  async releasePreview(@Param('releaseId') releaseId: string, @Req() req: Request) {
    const data = await this.websites.getReleasePreview(
      req.auth!.userId, req.auth!.tenantId, releaseId,
    );
    return ok(data, req.requestId);
  }

  @Get(':websiteId/releases')
  @ApiOperation({ operationId: 'websiteListReleases', summary: 'List release history' })
  async listReleases(@Param('websiteId') websiteId: string, @Req() req: Request) {
    const data = await this.websites.listReleases(req.auth!.userId, req.auth!.tenantId, websiteId);
    return ok(data, req.requestId);
  }

  /* ------------------------------- W2 -------------------------------- */

  @Patch('pages/:pageId')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'websiteRenamePage', summary: 'Rename a website page' })
  async renamePage(
    @Param('pageId') pageId: string,
    @Body() dto: RenamePageDto,
    @Req() req: Request,
  ) {
    const data = await this.websites.renamePage(req.auth!.userId, req.auth!.tenantId, pageId, dto);
    return ok(data, req.requestId);
  }

  @Delete('pages/:pageId')
  @RequireMerchantPermission(MerchantPermission.DELETE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'websiteDeletePage',
    summary: 'Delete a page (home/last protected)',
  })
  async deletePage(@Param('pageId') pageId: string, @Req() req: Request) {
    const data = await this.websites.deletePage(req.auth!.userId, req.auth!.tenantId, pageId);
    return ok(data, req.requestId);
  }

  @Post(':websiteId/pages/reorder')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'websiteReorderPages',
    summary: 'Reorder all pages with an explicit id list',
  })
  async reorderPages(
    @Param('websiteId') websiteId: string,
    @Body() dto: ReorderPagesDto,
    @Req() req: Request,
  ) {
    const data = await this.websites.reorderPages(
      req.auth!.userId,
      req.auth!.tenantId,
      websiteId,
      dto,
    );
    return ok(data, req.requestId);
  }

  @Post('pages/:pageId/home')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'websiteSetHomePage', summary: 'Set a page as the home page' })
  async setHomePage(@Param('pageId') pageId: string, @Req() req: Request) {
    const data = await this.websites.setHomePage(req.auth!.userId, req.auth!.tenantId, pageId);
    return ok(data, req.requestId);
  }

  @Get('theme-presets')
  @ApiOperation({ operationId: 'websiteThemePresets', summary: 'List safe theme presets' })
  async themePresets(@Req() req: Request) {
    return ok(THEME_PRESET_OPTIONS, req.requestId);
  }

  @Get(':websiteId/settings')
  @ApiOperation({
    operationId: 'websiteGetSettings',
    summary: 'Get site SEO/social/theme settings',
  })
  async getSettings(@Param('websiteId') websiteId: string, @Req() req: Request) {
    const data = await this.websites.getSettings(req.auth!.userId, req.auth!.tenantId, websiteId);
    return ok(data, req.requestId);
  }

  @Patch(':websiteId/settings')
  @RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'websiteUpdateSettings', summary: 'Update site settings' })
  async updateSettings(
    @Param('websiteId') websiteId: string,
    @Body() dto: UpdateSettingsDto,
    @Req() req: Request,
  ) {
    const data = await this.websites.updateSettings(
      req.auth!.userId,
      req.auth!.tenantId,
      websiteId,
      dto,
    );
    return ok(data, req.requestId);
  }

  @Get(':websiteId/template/export')
  @ApiOperation({
    operationId: 'websiteExportTemplate',
    summary: 'Export draft pages/theme/settings as a template',
  })
  async exportTemplate(@Param('websiteId') websiteId: string, @Req() req: Request) {
    const data = await this.websites.exportTemplate(
      req.auth!.userId,
      req.auth!.tenantId,
      websiteId,
    );
    return ok(data, req.requestId);
  }

  @Post(':websiteId/template/import')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'websiteImportTemplate', summary: 'Import a validated template' })
  async importTemplate(
    @Param('websiteId') websiteId: string,
    @Body() dto: ImportTemplateDto,
    @Req() req: Request,
  ) {
    const data = await this.websites.importTemplate(
      req.auth!.userId,
      req.auth!.tenantId,
      websiteId,
      dto,
    );
    return ok(data, req.requestId);
  }

  /* --------------------------- W3 template registry ------------------- */

  @Post('templates')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'websiteSaveTemplate',
    summary: 'Save current website draft as immutable template',
  })
  async saveTemplate(@Body() dto: SaveTemplateDto, @Req() req: Request) {
    const data = await this.templateService().saveCurrentAsTemplate(
      req.auth!.userId,
      req.auth!.tenantId,
      dto,
    );
    return ok(data, req.requestId);
  }

  @Get('templates')
  @ApiOperation({ operationId: 'websiteListTemplates', summary: 'List tenant-scoped templates' })
  async listTemplates(@Req() req: Request) {
    const data = await this.templateService().list(req.auth!.userId, req.auth!.tenantId);
    return ok(data, req.requestId);
  }

  @Get('templates/gallery')
  @ApiOperation({
    operationId: 'websiteListTemplateGallery',
    summary: 'List public-safe curated templates from the tenant registry',
  })
  async listTemplateGallery(@Req() req: Request) {
    const data = await this.templateService().listGallery(req.auth!.userId, req.auth!.tenantId);
    return ok(data, req.requestId);
  }

  @Get('templates/:templateId')
  @ApiOperation({
    operationId: 'websiteGetTemplate',
    summary: 'Get a tenant-scoped registered template with validated body',
  })
  async getTemplate(@Req() req: Request, @Param('templateId') templateId: string) {
    const data = await this.templateService().get(req.auth!.userId, req.auth!.tenantId, templateId);
    return ok(data, req.requestId);
  }

  @Post('templates/:templateId/duplicate')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'websiteDuplicateTemplate',
    summary: 'Duplicate a registered template into a new immutable tenant-scoped row',
  })
  async duplicateTemplate(
    @Param('templateId') templateId: string,
    @Body() dto: DuplicateTemplateDto,
    @Req() req: Request,
  ) {
    const data = await this.templateService().duplicateTemplate(
      req.auth!.userId,
      req.auth!.tenantId,
      templateId,
      dto,
      String(req.requestId ?? 'unknown'),
    );
    return ok(data, req.requestId);
  }

  @Post('templates/:templateId/import')
  @RequireMerchantPermission(MerchantPermission.UPDATE)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'websiteImportRegisteredTemplate',
    summary: 'Import a registered template into drafts (never publish)',
  })
  async importRegisteredTemplate(
    @Param('templateId') templateId: string,
    @Body() dto: ImportRegisteredTemplateDto,
    @Req() req: Request,
  ) {
    const data = await this.templateService().importTemplate(req.auth!.userId, req.auth!.tenantId, {
      websiteId: dto.websiteId,
      templateId,
    });
    return ok(data, req.requestId);
  }
}
