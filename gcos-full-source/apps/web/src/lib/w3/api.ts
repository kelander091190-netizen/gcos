/**
 * W3 建站内核 API 适配层。
 *
 * 所有路径来自 src/lib/api-endpoints.ts（由 OpenAPI 契约生成），不手写字符串。
 *
 * ⚠️ 契约缺口（见 docs/w3/00_SOURCE_ALIGNMENT.md）：
 *   03_API_CONTRACT 中这些接口统一返回 OkResponse，`data` 的具体字段**未定义**。
 *   因此本层对响应做「宽容解析」：识别常见包装（数组 / {items} / {pages} / {website}），
 *   字段缺失时保留空值并在 UI 上呈现为「未知」，绝不编造状态或数值。
 *   一旦真实后端返回字段与猜测不同，只需要改这里的 normalize 函数。
 */
import { API_PATHS, fillPath } from '@/lib/api-endpoints';
import { apiDelete, apiGet, apiPatch, apiPost, type ApiResult } from '@/lib/api-client';

import {
  parsePublishState,
  parseReleasePreview,
  parseReleaseSummaries,
  type PublishState,
  type ReleasePreview,
  type ReleaseSummary,
} from './release-view';
import { SCHEMA_BY_TYPE } from './registry';
import type { BlockNode, PageDoc, PageStatus } from './types';
import { W3_TEMPLATE_ENDPOINTS } from './api-endpoints';
import { parseTemplateDetail, parseTemplateSummaries } from './template-view';
import type { TemplateDetail, TemplateSummary } from './template-view';

export type { PublishState, ReleasePreview, ReleaseSummary } from './release-view';
export type { TemplateDetail, TemplatePreflight, TemplateSummary } from './template-view';

/* ------------------------------ 通用解析 ------------------------------ */

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 从 data 里找出第一个数组型字段（数组本身 / items / pages / websites / list / data） */
function pickArray(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  const record = asRecord(data);
  if (!record) return [];
  for (const key of ['items', 'pages', 'websites', 'list', 'results', 'rows', 'data']) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  return [];
}

function pickString(record: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value) return value;
  }
  return fallback;
}

function pickBool(record: Record<string, unknown>, keys: string[], fallback = false): boolean {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'boolean') return value;
  }
  return fallback;
}

/** blocks 可能是数组、也可能是 JSON 字符串（不同实现都见过），两种都接受。 */
export function parseBlocks(input: unknown): BlockNode[] {
  let value = input;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return value.map((node, index) => normalizeBlock(node, `b${index}`));
}

function normalizeBlock(node: unknown, fallbackId: string): BlockNode {
  const record = asRecord(node) ?? {};
  const type = typeof record.type === 'string' ? record.type : '';
  const propsSource = asRecord(record.props) ?? asRecord(record.data) ?? {};
  const children = Array.isArray(record.children)
    ? record.children.map((child, i) => normalizeBlock(child, `${fallbackId}_${i}`))
    : undefined;
  const id = typeof record.id === 'string' && record.id ? record.id : fallbackId;
  return {
    id,
    type,
    ...(typeof record.v === 'number' ? { v: record.v } : {}),
    props: propsSource,
    ...(children && children.length > 0 ? { children } : {}),
  };
}

/** 未知类型统计：用于在编辑器里提示「服务端有前端尚未支持的类型」。 */
export function unknownTypes(blocks: BlockNode[]): string[] {
  const out = new Set<string>();
  const walk = (list: BlockNode[]) => {
    for (const node of list) {
      if (!SCHEMA_BY_TYPE.has(node.type)) out.add(node.type || '(空类型)');
      if (node.children?.length) walk(node.children);
    }
  };
  walk(blocks);
  return [...out];
}

/* ------------------------------ 站点与页面 ------------------------------ */

export interface SiteSummary {
  id: string;
  name: string;
  slug: string;
  status: string;
  /**
   * 站点绑定店铺的公开 slug；店铺未公开时服务端返回 null。
   * 编辑器预览用它生成与公开站完全一致的商业入口路径。
   */
  storeSlug: string | null;
}

function normalizeSite(raw: unknown): SiteSummary | null {
  const record = asRecord(raw);
  if (!record) return null;
  const id = pickString(record, ['id', 'websiteId', 'website_id']);
  if (!id) return null;
  const rawStoreSlug = record.store_slug ?? record.storeSlug;
  return {
    id,
    name: pickString(record, ['name', 'title'], '未命名网站'),
    slug: pickString(record, ['slug']),
    status: pickString(record, ['status', 'state'], 'unknown'),
    storeSlug: typeof rawStoreSlug === 'string' && rawStoreSlug ? rawStoreSlug : null,
  };
}

export async function listSites(): Promise<ApiResult<SiteSummary[]>> {
  const res = await apiGet<unknown>(API_PATHS.website.website_get);
  if (!res.ok) return res;
  // P27-FIX-01: GET /website resolves to getMine(). A tenant has at most one
  // website, so the backend returns a SINGLE website object (or null), not an
  // array. pickArray() alone turned that object into [] and the editor falsely
  // reported "还没有网站" for every real merchant. Accept both shapes here
  // (local fix only; the shared pickArray stays strict for templates/pages/files).
  let raw = pickArray(res.data);
  if (raw.length === 0) {
    const single = asRecord(res.data);
    if (single && typeof single.id === 'string' && single.id.length > 0) {
      raw = [single];
    }
  }
  const sites = raw.map(normalizeSite).filter((s): s is SiteSummary => s !== null);
  return { ...res, data: sites };
}

export async function createSite(input: {
  name: string;
  slug: string;
  pageTitle?: string;
  pageSlug?: string;
}): Promise<ApiResult<SiteSummary | null>> {
  const res = await apiPost<unknown>(API_PATHS.website.website_post, input);
  if (!res.ok) return res;
  const record = asRecord(res.data);
  const site = record ? normalizeSite(record.website ?? record) : null;
  return { ...res, data: site };
}

export interface PageSummary {
  id: string;
  slug: string;
  title: string;
  isHome: boolean;
  status: PageStatus;
  /** P29-A1: authoritative server version from the page row's updated_at. */
  updatedAt?: string;
}

function normalizeStatus(raw: string): PageStatus {
  if (raw === 'published' || raw === 'draft') return raw;
  return 'unknown';
}

function normalizePageSummary(raw: unknown, index: number): PageSummary | null {
  const record = asRecord(raw);
  if (!record) return null;
  const id = pickString(record, ['id', 'pageId', 'page_id']);
  if (!id) return null;
  return {
    id,
    slug: pickString(record, ['slug', 'path'], `page-${index + 1}`),
    title: pickString(record, ['title', 'name'], `页面 ${index + 1}`),
    isHome: pickBool(record, ['isHome', 'is_home']),
    status: normalizeStatus(pickString(record, ['status', 'state'])),
    ...(() => {
      const u = pickString(record, ['updatedAt', 'updated_at']);
      return u ? { updatedAt: u } : {};
    })(),
  };
}

export async function listPages(websiteId: string): Promise<ApiResult<PageSummary[]>> {
  const path = fillPath(API_PATHS.website.website_websiteId_pages_get, { websiteId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const pages = pickArray(res.data)
    .map((raw, i) => normalizePageSummary(raw, i))
    .filter((p): p is PageSummary => p !== null);
  return { ...res, data: pages };
}

export interface RemotePage extends PageSummary {
  blocks: BlockNode[];
  themeTokens: Record<string, string>;
}

export async function getPage(pageId: string): Promise<ApiResult<RemotePage | null>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_get, { pageId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const record = asRecord(res.data) ?? {};
  const page = asRecord(record.page) ?? record;
  const summary = normalizePageSummary(page, 0);
  if (!summary) return { ...res, data: null };
  const rawBlocks = page.blocks ?? page.draftBlocks ?? page.draft_blocks ?? page.draft;
  const themeSource = asRecord(page.themeTokens ?? page.theme_tokens ?? page.theme) ?? {};
  const themeTokens: Record<string, string> = {};
  for (const [key, value] of Object.entries(themeSource)) {
    if (typeof value === 'string') themeTokens[key] = value;
  }
  return {
    ...res,
    data: { ...summary, blocks: parseBlocks(rawBlocks), themeTokens },
  };
}

/**
 * P29-A1: derive an authoritative version baseline for a page from raw API data.
 * Never fabricate a client-side timestamp — only a non-empty server-provided
 * updated_at is accepted. Returns undefined when the server did not supply one.
 */
export function serverUpdatedAt(
  page: RemotePage | PageSummary | null | undefined,
): string | undefined {
  if (!page) return undefined;
  const u = (page as PageSummary).updatedAt;
  return typeof u === 'string' && u.length > 0 ? u : undefined;
}

/** 页面 → 编辑文档（统一 id/顺序，避免编辑器出现无 id 节点）。 */
export function toPageDoc(page: RemotePage): PageDoc {
  return {
    id: page.id,
    slug: page.slug,
    title: page.title,
    isHome: page.isHome,
    status: page.status,
    blocks: page.blocks,
  };
}

export interface SavedDraftResult {
  updated_at?: string;
  [key: string]: unknown;
}

/**
 * P29-FR-001 correction: EVERY formal draft write MUST carry the server-derived
 * version baseline (`baseUpdatedAt`, the page's updated_at). There is no
 * versionless overwrite path and no client-side flag that turns CAS on/off —
 * omitting the baseline is rejected by the server (HTTP 400). Callers should
 * pass the token verbatim from getPage()/a previous saveDraft() response
 * (do not reformat via Date.toISOString(); that truncates microseconds).
 */
export async function saveDraft(
  pageId: string,
  blocks: BlockNode[],
  themeTokens: Record<string, string>,
  baseUpdatedAt: string,
): Promise<ApiResult<SavedDraftResult>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_draft_patch, { pageId });
  return apiPatch<SavedDraftResult>(path, {
    blocks,
    themeTokens,
    baseUpdatedAt,
  });
}

export async function createPage(
  websiteId: string,
  input: { slug: string; title?: string; isHome?: boolean },
): Promise<ApiResult<PageSummary | null>> {
  const path = fillPath(API_PATHS.website.website_websiteId_pages_post, { websiteId });
  const res = await apiPost<unknown>(path, input);
  if (!res.ok) return res;
  const record = asRecord(res.data) ?? {};
  const page = normalizePageSummary(record.page ?? record, 0);
  return { ...res, data: page };
}

export async function renamePage(
  pageId: string,
  input: { title?: string; slug?: string },
): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_patch, { pageId });
  return apiPatch<unknown>(path, input);
}

export async function deletePage(pageId: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_delete, { pageId });
  return apiDelete<unknown>(path);
}

export async function setHomePage(pageId: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_home_post, { pageId });
  return apiPost<unknown>(path, {});
}

export async function reorderPages(
  websiteId: string,
  pageIds: string[],
): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_pages_reorder_post, { websiteId });
  return apiPost<unknown>(path, { pageIds });
}

/* ------------------------------ 发布与版本 ------------------------------ */

export async function getPublishState(websiteId: string): Promise<ApiResult<PublishState>> {
  const path = fillPath(API_PATHS.website.website_websiteId_publish_get, { websiteId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  return { ...res, data: parsePublishState(res.data) };
}

export async function publishSite(websiteId: string, note?: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_publish_post, { websiteId });
  return apiPost<unknown>(path, note ? { note } : {});
}

export async function unpublishSite(websiteId: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_unpublish_post, { websiteId });
  return apiPost<unknown>(path, {});
}

export async function listReleases(
  websiteId: string,
  currentReleaseId?: string | null,
): Promise<ApiResult<ReleaseSummary[]>> {
  const path = fillPath(API_PATHS.website.website_websiteId_releases_get, { websiteId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  return { ...res, data: parseReleaseSummaries(res.data, currentReleaseId) };
}

/** 指定 Release 的只读不可变快照；失败时返回真实错误，不回退到 Draft。 */
export async function getReleasePreview(releaseId: string): Promise<ApiResult<ReleasePreview>> {
  const path = fillPath(API_PATHS.website.website_releases_releaseId_preview_get, { releaseId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const preview = parseReleasePreview(res.data);
  if (!preview) {
    return {
      ok: false,
      error: {
        code: 'RELEASE_PREVIEW_INVALID',
        message: '服务端未返回可解析的不可变 Release 快照',
        request_id: 'client',
        retryable: false,
      },
    };
  }
  return { ...res, data: preview };
}

/** 回滚公开指针；releaseId 省略时由服务端使用 previous_release_id。 */
export async function rollbackSite(
  websiteId: string,
  releaseId?: string,
): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_rollback_post, { websiteId });
  return apiPost<unknown>(path, releaseId ? { releaseId } : {});
}

/* ------------------------------ 设置与模板 ------------------------------ */

export interface SiteSettings {
  seoTitle: string;
  seoDescription: string;
  ogImage: string;
  favicon: string;
  themePreset: string;
  raw: unknown;
}

export async function getSettings(websiteId: string): Promise<ApiResult<SiteSettings>> {
  const path = fillPath(API_PATHS.website.website_websiteId_settings_get, { websiteId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const record = asRecord(res.data) ?? {};
  const settings = asRecord(record.settings) ?? record;
  return {
    ...res,
    data: {
      seoTitle: pickString(settings, ['seoTitle', 'seo_title']),
      seoDescription: pickString(settings, ['seoDescription', 'seo_description']),
      ogImage: pickString(settings, ['ogImage', 'og_image']),
      favicon: pickString(settings, ['favicon']),
      themePreset: pickString(settings, ['themePreset', 'theme_preset']),
      raw: res.data,
    },
  };
}

export async function updateSettings(
  websiteId: string,
  patch: Partial<Omit<SiteSettings, 'raw'>>,
): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_settings_patch, { websiteId });
  return apiPatch<unknown>(path, patch);
}

/** 平台精选模板：GET /website/templates/gallery。 */
export async function templateGallery(): Promise<ApiResult<TemplateSummary[]>> {
  const res = await apiGet<unknown>(W3_TEMPLATE_ENDPOINTS.gallery);
  if (!res.ok) return res;
  return { ...res, data: parseTemplateSummaries(res.data, 'gallery') };
}

/** 当前租户自有模板：GET /website/templates（tenant 由后端会话推导，前端不传）。 */
export async function listTemplates(): Promise<ApiResult<TemplateSummary[]>> {
  const res = await apiGet<unknown>(W3_TEMPLATE_ENDPOINTS.list);
  if (!res.ok) return res;
  return { ...res, data: parseTemplateSummaries(res.data, 'own') };
}

/** 模板详情：GET /website/templates/:templateId。templateId 是 URL 权威来源。 */
export async function getTemplate(templateId: string): Promise<ApiResult<TemplateDetail>> {
  const res = await apiGet<unknown>(W3_TEMPLATE_ENDPOINTS.detail(templateId));
  if (!res.ok) return res;
  const detail = parseTemplateDetail(res.data);
  if (!detail) {
    return {
      ok: false,
      error: {
        code: 'TEMPLATE_DETAIL_PARSE_ERROR',
        message: '后端返回的模板详情无法解析，已保留原始响应供排查。',
        request_id: res.request_id,
        retryable: false,
      },
    };
  }
  return { ...res, data: detail };
}

/** 把当前站点草稿保存为自有模板：POST /website/templates。body 不含 tenantId。 */
export async function saveTemplate(input: {
  websiteId: string;
  name: string;
  slug: string;
  version?: number;
}): Promise<ApiResult<unknown>> {
  return apiPost<unknown>(W3_TEMPLATE_ENDPOINTS.save, {
    websiteId: input.websiteId,
    name: input.name,
    slug: input.slug,
    ...(input.version !== undefined ? { version: input.version } : {}),
  });
}

/**
 * 一键复制模板：POST /website/templates/:templateId/duplicate。
 * templateId 只走 URL（权威来源）；body 只提交新副本的 name/slug/可选 version，
 * tenant/id/hash/created_at 一律由服务端推导。返回新的不可变模板行。
 */
export async function duplicateTemplate(
  templateId: string,
  input: { name: string; slug: string; version?: number },
): Promise<ApiResult<unknown>> {
  return apiPost<unknown>(W3_TEMPLATE_ENDPOINTS.duplicate(templateId), {
    name: input.name,
    slug: input.slug,
    ...(input.version !== undefined ? { version: input.version } : {}),
  });
}

/** 套用模板：templateId 只走 URL；body 只提交 websiteId（ImportRegisteredTemplateDto 必填项）。 */
export async function importTemplate(
  templateId: string,
  websiteId: string,
): Promise<ApiResult<unknown>> {
  return apiPost<unknown>(W3_TEMPLATE_ENDPOINTS.import(templateId), { websiteId });
}

/**
 * 导出当前网站草稿为模板 JSON：GET /website/:websiteId/template/export。
 * websiteId 由 URL 决定，tenant/user 由后端 SessionGuard 从会话推导，前端不传。
 * 返回服务端权威 SiteTemplateView（含 version/name/theme/settings/pages）；
 * 客户端拿到原始 data 后由 UI 触发下载，失败时保留真实错误码/request_id。
 */
export async function exportTemplate(
  websiteId: string,
): Promise<ApiResult<Record<string, unknown>>> {
  const path = fillPath(API_PATHS.website.website_websiteId_template_export_get, { websiteId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const data = asRecord(res.data);
  if (!data) {
    return {
      ok: false,
      error: {
        code: 'TEMPLATE_EXPORT_INVALID',
        message: '服务端返回的模板导出内容无法解析为对象。',
        request_id: res.request_id,
        retryable: false,
      },
    };
  }
  return { ...res, data };
}

export async function themePresets(): Promise<
  ApiResult<Array<{ id: string; name: string; tokens: Record<string, string> }>>
> {
  const res = await apiGet<unknown>(API_PATHS.website.website_theme_presets_get);
  if (!res.ok) return res;
  const presets = pickArray(res.data).map((raw, index) => {
    const record = asRecord(raw) ?? {};
    const tokensSource = asRecord(record.tokens) ?? {};
    const tokens: Record<string, string> = {};
    for (const [key, value] of Object.entries(tokensSource)) {
      if (typeof value === 'string') tokens[key] = value;
    }
    return {
      id: pickString(record, ['id', 'preset', 'key'], `preset-${index}`),
      name: pickString(record, ['name', 'label'], `预设 ${index + 1}`),
      tokens,
    };
  });
  return { ...res, data: presets };
}

/* ------------------------------ 商品与素材 ------------------------------ */

export interface MerchantProduct {
  id: string;
  title: string;
  status?: string;
  priceLabel?: string;
  imageUrl?: string;
  summary?: string;
}

export async function listProducts(): Promise<ApiResult<MerchantProduct[]>> {
  const res = await apiGet<unknown>(API_PATHS.product.products_get);
  if (!res.ok) return res;
  const products = pickArray(res.data)
    .map((raw) => {
      const record = asRecord(raw);
      if (!record) return null;
      const id = pickString(record, ['id', 'productId', 'product_id']);
      if (!id) return null;
      return {
        id,
        title: pickString(record, ['title', 'name'], '未命名商品'),
        ...(pickString(record, ['status', 'state'])
          ? { status: pickString(record, ['status', 'state']) }
          : {}),
        ...(pickString(record, ['priceLabel', 'price_display'])
          ? { priceLabel: pickString(record, ['priceLabel', 'price_display']) }
          : {}),
        ...(pickString(record, ['imageUrl', 'coverUrl', 'image'])
          ? { imageUrl: pickString(record, ['imageUrl', 'coverUrl', 'image']) }
          : {}),
        ...(pickString(record, ['summary', 'description'])
          ? { summary: pickString(record, ['summary', 'description']) }
          : {}),
      };
    })
    .filter((p): p is MerchantProduct => p !== null);
  return { ...res, data: products };
}

export interface MediaFile {
  id: string;
  name: string;
  url?: string;
  contentType?: string;
  sizeBytes?: number;
  status?: string;
}

export async function listFiles(): Promise<ApiResult<MediaFile[]>> {
  const res = await apiGet<unknown>(API_PATHS.files.files_get);
  if (!res.ok) return res;
  const files = pickArray(res.data)
    .map((raw) => {
      const record = asRecord(raw);
      if (!record) return null;
      const id = pickString(record, ['id', 'fileId', 'file_id']);
      if (!id) return null;
      return {
        id,
        name: pickString(record, ['name', 'filename'], '未命名文件'),
        ...(pickString(record, ['url', 'publicUrl'])
          ? { url: pickString(record, ['url', 'publicUrl']) }
          : {}),
        ...(pickString(record, ['contentType', 'content_type', 'mime'])
          ? { contentType: pickString(record, ['contentType', 'content_type', 'mime']) }
          : {}),
        ...(typeof record.sizeBytes === 'number' ? { sizeBytes: record.sizeBytes } : {}),
        ...(pickString(record, ['status', 'scanStatus'])
          ? { status: pickString(record, ['status', 'scanStatus']) }
          : {}),
      };
    })
    .filter((f): f is MediaFile => f !== null);
  return { ...res, data: files };
}

/**
 * 上传意图：只申请一次上传凭据。
 * 契约只定义了 {filename, contentType, sizeBytes, purpose}，返回的上传地址字段未定义，
 * 因此本函数返回原始 data 供 UI 判断；拿不到地址时必须显示「未完成上传」，不能假装成功。
 */
export async function createUploadIntent(input: {
  filename: string;
  contentType: string;
  sizeBytes: number;
  purpose: string;
}): Promise<ApiResult<Record<string, unknown>>> {
  const res = await apiPost<unknown>(API_PATHS.files.files_upload_intent_post, input);
  if (!res.ok) return res;
  return { ...res, data: asRecord(res.data) ?? {} };
}

/* ------------------------------ 公开站 ------------------------------ */

export interface PublicWebsite {
  slug: string;
  title: string;
  pages: Array<{ slug: string; title: string; isHome: boolean; blocks: BlockNode[] }>;
  themeTokens: Record<string, string>;
  storeSlug?: string;
  /**
   * 服务端按 tenant + store + status='active' 过滤后的真实商品投影。
   * 字段缺失（undefined）表示接口没有返回商品数据，渲染层必须按
   * 「商品数据源不可用」处理，绝不能当成「没有商品」或「数据正常」。
   */
  products?: PublicProductRaw[];
  /** 已通过安全校验（租户归属 + available + 扫描干净 + 有最终对象）的图片 id 白名单。 */
  imageIds?: string[];
}

export interface PublicProductRaw {
  id: string;
  name: string;
  /** 最小货币单位整数；无法解析为非负安全整数时为 null，渲染层不得显示价格。 */
  amountMinor: number | null;
  pricingCurrency: string;
  status: string;
  coverFileId: string | null;
}

function parsePublicProducts(raw: unknown): PublicProductRaw[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: PublicProductRaw[] = [];
  for (const item of raw) {
    const record = asRecord(item);
    if (!record) continue;
    const id = pickString(record, ['id']);
    if (!id) continue;
    const amountRaw = record.amount_minor ?? record.amountMinor;
    const amount =
      typeof amountRaw === 'number' && Number.isSafeInteger(amountRaw) && amountRaw >= 0
        ? amountRaw
        : null;
    out.push({
      id,
      name: pickString(record, ['name']),
      amountMinor: amount,
      pricingCurrency: pickString(record, ['pricing_currency', 'pricingCurrency']),
      status: pickString(record, ['status']),
      coverFileId: pickString(record, ['cover_file_id', 'coverFileId']) || null,
    });
  }
  return out;
}

function parseImageIds(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.filter((v): v is string => typeof v === 'string' && v.length > 0);
}

export interface PublicProductDetail {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  /** 最小货币单位整数；无法解析为非负安全整数时为 null，界面不得显示金额。 */
  amountMinor: number | null;
  pricingCurrency: string;
  /**
   * 服务端统一货币合同给出的权威展示金额（`display_amount`）。
   * 仅当 `amountStatus === 'OK'` 时可展示；服务端未返回该字段时为 null，
   * 调用方必须回落到 `@gcos/shared` 的 `presentMoney(amountMinor, pricingCurrency)`，
   * 绝不允许自行做「固定除以 100」之类的换算。
   */
  displayAmount: string | null;
  /** 服务端给出的 ISO-4217 小数位（`currency_exponent`）；不可用时为 null。 */
  currencyExponent: number | null;
  /** `'OK'` 或 MoneyIssue 码（`amount_status`）；服务端未返回时为 null。 */
  amountStatus: string | null;
}

/** 解析服务端权威金额三元组（display_amount / currency_exponent / amount_status）。 */
function pickAmountContract(record: Record<string, unknown>): {
  displayAmount: string | null;
  currencyExponent: number | null;
  amountStatus: string | null;
} {
  const displayRaw = record.display_amount ?? record.displayAmount;
  const exponentRaw = record.currency_exponent ?? record.currencyExponent;
  const statusRaw = record.amount_status ?? record.amountStatus;
  return {
    displayAmount: typeof displayRaw === 'string' && displayRaw.length > 0 ? displayRaw : null,
    currencyExponent:
      typeof exponentRaw === 'number' && Number.isInteger(exponentRaw) && exponentRaw >= 0
        ? exponentRaw
        : null,
    amountStatus: typeof statusRaw === 'string' && statusRaw.length > 0 ? statusRaw : null,
  };
}

/**
 * 读取某个公开店铺下的在售数字商品列表（GET /public/stores/:slug/products）。
 * 公开店铺页唯一的商品信息来源：页面不再维护任何本地商品表。
 * 失败/店铺不公开时返回原始 ApiResult 错误，调用方须显示错误态，绝不回落示例商品。
 */
export async function getPublicStoreProducts(
  storeSlug: string,
): Promise<ApiResult<PublicProductDetail[]>> {
  const path = fillPath(API_PATHS.order.public_stores_slug_products_get, { slug: storeSlug });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const raw = Array.isArray(res.data)
    ? res.data
    : res.data && typeof res.data === 'object' && Array.isArray((res.data as { items?: unknown }).items)
      ? (res.data as { items: unknown[] }).items
      : [];
  const items: PublicProductDetail[] = [];
  for (const entry of raw) {
    const record = asRecord(entry);
    if (!record) continue;
    const id = pickString(record, ['id']);
    if (!id) continue;
    const amountRaw = record.amount_minor ?? record.amountMinor;
    const amount =
      typeof amountRaw === 'number' && Number.isSafeInteger(amountRaw) && amountRaw >= 0
        ? amountRaw
        : null;
    const description = record.description;
    const category = record.category;
    items.push({
      id,
      name: pickString(record, ['name']),
      description: typeof description === 'string' && description ? description : null,
      category: typeof category === 'string' && category ? category : null,
      amountMinor: amount,
      pricingCurrency: pickString(record, ['pricing_currency', 'pricingCurrency']),
      ...pickAmountContract(record),
    });
  }
  return { ...res, data: items };
}

/**
 * 读取某个公开店铺下的单个已上架数字商品。
 * 这是结算页唯一的商品信息来源：页面不再维护任何本地商品表。
 */
export async function getPublicProduct(
  storeSlug: string,
  productId: string,
): Promise<ApiResult<PublicProductDetail | null>> {
  const path = fillPath(API_PATHS.order.public_stores_slug_products_id_get, {
    slug: storeSlug,
    id: productId,
  });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const record = asRecord(res.data) ?? {};
  const id = pickString(record, ['id']);
  if (!id) return { ...res, data: null };
  const amountRaw = record.amount_minor ?? record.amountMinor;
  const amount =
    typeof amountRaw === 'number' && Number.isSafeInteger(amountRaw) && amountRaw >= 0
      ? amountRaw
      : null;
  const description = record.description;
  const category = record.category;
  return {
    ...res,
    data: {
      id,
      name: pickString(record, ['name']),
      description: typeof description === 'string' && description ? description : null,
      category: typeof category === 'string' && category ? category : null,
      amountMinor: amount,
      pricingCurrency: pickString(record, ['pricing_currency', 'pricingCurrency']),
      ...pickAmountContract(record),
    },
  };
}

export async function getPublicWebsite(slug: string): Promise<ApiResult<PublicWebsite | null>> {
  const path = fillPath(API_PATHS.website.public_websites_slug_get, { slug });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const record = asRecord(res.data) ?? {};
  const site = asRecord(record.website) ?? record;
  const rawPages = Array.isArray(site.pages) ? site.pages : [];
  const pages = rawPages.map((raw, index) => {
    const page = asRecord(raw) ?? {};
    return {
      slug: pickString(page, ['slug'], index === 0 ? '' : `page-${index + 1}`),
      title: pickString(page, ['title'], `页面 ${index + 1}`),
      isHome: pickBool(page, ['isHome', 'is_home'], index === 0),
      // 公开站只读当前不可变 Release 快照；严禁回退到 draftBlocks/content。
      blocks: parseBlocks(page.blocks),
    };
  });
  const themeSource = asRecord(site.themeTokens ?? site.theme_tokens ?? site.theme) ?? {};
  const themeTokens: Record<string, string> = {};
  for (const [key, value] of Object.entries(themeSource)) {
    if (typeof value === 'string') themeTokens[key] = value;
  }
  const products = parsePublicProducts(site.products);
  const imageIds = parseImageIds(site.image_ids ?? site.imageIds);
  return {
    ...res,
    data: {
      slug,
      title: pickString(site, ['name', 'title'], slug),
      pages,
      themeTokens,
      ...(pickString(site, ['storeSlug', 'store_slug'])
        ? { storeSlug: pickString(site, ['storeSlug', 'store_slug']) }
        : {}),
      ...(products === undefined ? {} : { products }),
      ...(imageIds === undefined ? {} : { imageIds }),
    },
  };
}
