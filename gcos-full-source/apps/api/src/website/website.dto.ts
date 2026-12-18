import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsObject,
  IsOptional,
  IsInt,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/**
 * Website Builder W1-A DTOs. tenant_id, release pointers, version numbers and
 * immutable flags are NEVER accepted from the client — they are server-derived
 * from SessionGuard membership and the publish pipeline. The global
 * ValidationPipe uses whitelist + forbidNonWhitelisted, so any smuggled field
 * (e.g. tenant_id) is rejected with 400 instead of being trusted.
 */

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class CreateWebsiteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'pageSlug must be lowercase ASCII with single hyphens' })
  pageSlug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  pageTitle?: string;
}

export class UpdateWebsiteDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug?: string;
}

export class CreatePageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isHome?: boolean;
}

export class UpdateDraftDto {
  @IsArray()
  @ArrayMaxSize(100)
  blocks!: unknown[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  themeTokens?: Record<string, unknown>;

  /**
   * P29-FR-001 correction: MANDATORY version baseline (OpenAPI `required: true`).
   * Every formal draft write must carry the server-derived updated_at token;
   * a stale token returns HTTP 409, a missing one is rejected at the boundary
   * (ValidationPipe 400) AND again unconditionally in WebsiteService.saveDraft
   * (DRAFT_VERSION_REQUIRED 400). No client flag controls this behaviour.
   */
  @ApiProperty({
    description: 'REQUIRED server-derived updated_at token (ISO string, microseconds preserved)',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  baseUpdatedAt!: string;

  /**
   * P29-FR-001: compatibility-only marker kept for old clients that still send
   * it. The server ALWAYS enforces the version baseline regardless of this flag,
   * so omitting it can NEVER degrade the official write path to an overwrite.
   */
  @ApiPropertyOptional({
    description: 'Deprecated compatibility flag; version enforcement is unconditional',
  })
  @IsOptional()
  @IsBoolean()
  requireVersion?: boolean;
}

export class PublishDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** P29-D3: rollback may target an explicit immutable release id. */
export class RollbackDto {
  @ApiPropertyOptional({
    description: 'Target release_id; omit to roll back to previous_release_id',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  releaseId?: string;
}

/** P29-D2: read-only preview of an immutable historical release. */
export interface ReleasePreviewView extends WebsiteReleaseView {
  pages: Array<{
    page_id: string;
    version_id: string;
    blocks: unknown[];
    slug?: string;
    title?: string;
  }>;
  theme_snapshot: Record<string, string>;
  immutable: boolean;
  note: string | null;
}

/* ------------------------- W2 multi-page DTOs --------------------------- */

export class RenamePageDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug?: string;
}

export class ReorderPagesDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  pageIds!: string[];
}

export class SocialLinkDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  @Matches(/^[a-z0-9_-]+$/, { message: 'platform must be lowercase ASCII' })
  platform!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  url!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  label?: string;
}

export class UpdateSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  seoTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  seoDescription?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  ogImage?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  favicon?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  socialLinks?: SocialLinkDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  themePreset?: string;
}

export class ImportTemplateDto {
  @IsObject()
  template!: Record<string, unknown>;
}

/* ------------------------- W3 template registry DTOs --------------------- */

/**
 * W3: client supplies ONLY a website it owns plus template metadata.
 * tenant_id, id, hash and created_at are always server-derived.
 */
export class SaveTemplateDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  websiteId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

/**
 * One-click duplicate of a tenant-scoped immutable template into a NEW row.
 * templateId is URL-authoritative (never accepted from the body); name/slug
 * are client-supplied for the copy, tenant/id/hash/created_at are server-derived.
 */
export class DuplicateTemplateDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class ImportRegisteredTemplateDto {
  /**
   * Server-side import input. `templateId` is populated ONLY from the URL
   * param by the controller; a client-supplied value in the request body is
   * ignored and never used for tenant/resource resolution. It must therefore
   * be optional at the DTO boundary so a correct request carrying only
   * `websiteId` is not rejected by whitelist validation before the controller
   * can inject the authoritative URL value.
   */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  templateId?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  websiteId!: string;
}

/* ------------------------------ View types ------------------------------- */

export interface WebsiteView {
  id: string;
  tenant_id: string;
  store_id: string;
  name: string;
  slug: string;
  status: string;
  created_at: string;
  updated_at: string;
  /**
   * 该站点绑定的店铺的公开 slug（= public_store_index.slug）。
   * 仅当店铺当前 is_public = true 时才有值；否则为 null。
   * 前端用它生成真实的商业入口 /checkout/{storeSlug}/{productId}，
   * 让编辑器预览与公开站指向同一条路由。缺字段时前端必须按「无法生成结算路径」降级。
   */
  store_slug?: string | null;
}

export interface WebsitePageView {
  id: string;
  tenant_id: string;
  website_id: string;
  slug: string;
  title: string | null;
  is_home: boolean;
  draft_blocks: unknown[];
  /** Website-level theme tokens, attached for the editor (W2). */
  theme_tokens?: Record<string, string>;
  created_at: string;
  updated_at: string;
}

export interface WebsitePublishView {
  website_id: string;
  tenant_id: string;
  current_release_id: string | null;
  previous_release_id: string | null;
  status: string;
  last_error: string | null;
  published_at: string | null;
  updated_at: string;
}

export interface WebsiteReleaseView {
  id: string;
  tenant_id: string;
  website_id: string;
  release_no: string;
  pages: Array<{ page_id: string; version_id: string }>;
  theme_snapshot: Record<string, string>;
  note: string | null;
  created_at: string;
}

export interface PublishResultView {
  publish: WebsitePublishView;
  release: WebsiteReleaseView;
  warnings: string[];
}

/* ------------------------------- W2 views ------------------------------- */

export interface SiteSettingsView {
  seoTitle: string | null;
  seoDescription: string | null;
  ogImage: string | null;
  favicon: string | null;
  socialLinks: Array<{ platform: string; url: string; label?: string }>;
  themePreset: string | null;
  /** Explicit page order (site-local ids), managed by reorderPages. */
  pageOrder?: string[] | null;
  /** Current website theme tokens (draft state), for the palette editor. */
  themeTokens?: Record<string, string>;
}

export interface SiteTemplateView {
  version: number;
  name: string;
  theme: Record<string, string>;
  settings: SiteSettingsView;
  pages: Array<{
    slug: string;
    title: string | null;
    isHome: boolean;
    blocks: unknown[];
  }>;
}

export interface ThemePresetView {
  id: string;
  label: string;
  tokens: Record<string, string>;
}
