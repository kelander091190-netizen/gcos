import { requestApi } from './api-result';
/**
 * GCOS Website Builder W1-B — Website API client.
 * All calls go to the same-origin NestJS API. tenant_id is NEVER sent here;
 * the server derives it from the httpOnly session (W1-A contract).
 */
import type { ApiResult } from './auth-api';
import type { Block } from './website-blocks';

async function call<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  return requestApi<T>(path, init);
}

export interface WebsiteView {
  id: string;
  tenant_id: string;
  store_id: string;
  name: string;
  slug: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface WebsitePageView {
  id: string;
  tenant_id: string;
  website_id: string;
  slug: string;
  title: string | null;
  is_home: boolean;
  draft_blocks: Block[];
  /** Website-level theme tokens, restored by the editor (W2). */
  theme_tokens?: ThemeTokens;
  created_at: string;
  updated_at: string;
}

export interface WebsitePublishView {
  website_id: string;
  tenant_id: string;
  current_release_id: string | null;
  previous_release_id: string | null;
  status: 'published' | 'unpublished' | 'failed';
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

export interface ThemeTokens {
  brand?: string;
  bg?: string;
  fg?: string;
  muted?: string;
  radius?: string;
  font?: string;
  accent?: string;
}

export function getWebsite(): Promise<ApiResult<WebsiteView | null>> {
  return call('/website');
}

export function createWebsite(input: {
  name: string;
  slug: string;
  pageSlug?: string;
  pageTitle?: string;
}): Promise<ApiResult<WebsiteView>> {
  return call('/website', { method: 'POST', body: JSON.stringify(input) });
}

export function updateWebsite(
  websiteId: string,
  input: { name?: string; slug?: string },
): Promise<ApiResult<WebsiteView>> {
  return call(`/website/${encodeURIComponent(websiteId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function listPages(websiteId: string): Promise<ApiResult<WebsitePageView[]>> {
  return call(`/website/${encodeURIComponent(websiteId)}/pages`);
}

export function getPage(pageId: string): Promise<ApiResult<WebsitePageView>> {
  return call(`/website/pages/${encodeURIComponent(pageId)}`);
}

export interface SaveDraftInput {
  blocks: Block[];
  themeTokens?: ThemeTokens;
}

export function saveDraft(
  pageId: string,
  input: SaveDraftInput,
): Promise<ApiResult<WebsitePageView>> {
  return call(`/website/pages/${encodeURIComponent(pageId)}/draft`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function getPublish(websiteId: string): Promise<ApiResult<WebsitePublishView>> {
  return call(`/website/${encodeURIComponent(websiteId)}/publish`);
}

export function publishWebsite(
  websiteId: string,
  note?: string,
): Promise<ApiResult<PublishResultView>> {
  return call(`/website/${encodeURIComponent(websiteId)}/publish`, {
    method: 'POST',
    body: JSON.stringify(note ? { note } : {}),
  });
}

export function unpublishWebsite(websiteId: string): Promise<ApiResult<WebsitePublishView>> {
  return call(`/website/${encodeURIComponent(websiteId)}/unpublish`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function rollbackWebsite(websiteId: string): Promise<ApiResult<WebsitePublishView>> {
  return call(`/website/${encodeURIComponent(websiteId)}/rollback`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function listReleases(websiteId: string): Promise<ApiResult<WebsiteReleaseView[]>> {
  return call(`/website/${encodeURIComponent(websiteId)}/releases`);
}

/* ------------------------------- W2 ---------------------------------- */

export interface SocialLink {
  platform: string;
  url: string;
  label?: string;
}

export interface SiteSettings {
  seoTitle: string | null;
  seoDescription: string | null;
  /** Opaque file id; resolved through the authorized image proxy. */
  ogImage: string | null;
  favicon: string | null;
  socialLinks: SocialLink[];
  themePreset: string | null;
  /** Explicit page order managed by reorderPages; site-local ids. */
  pageOrder: string[] | null;
  themeTokens: ThemeTokens;
}

export interface SiteTemplate {
  version: number;
  name: string;
  theme: ThemeTokens;
  /** Templates carry SEO/social settings only; themeTokens live in `theme`. */
  settings: Omit<SiteSettings, 'themeTokens'>;
  pages: Array<{
    slug: string;
    title: string | null;
    isHome: boolean;
    blocks: Block[];
  }>;
}

export interface ThemePreset {
  id: string;
  label: string;
  tokens: ThemeTokens;
}

export function createPage(
  websiteId: string,
  input: { slug: string; title?: string; isHome?: boolean },
): Promise<ApiResult<WebsitePageView>> {
  return call(`/website/${encodeURIComponent(websiteId)}/pages`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function renamePage(
  pageId: string,
  input: { title?: string; slug?: string },
): Promise<ApiResult<WebsitePageView>> {
  return call(`/website/pages/${encodeURIComponent(pageId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function deletePage(pageId: string): Promise<ApiResult<WebsitePageView>> {
  return call(`/website/pages/${encodeURIComponent(pageId)}`, { method: 'DELETE' });
}

export function reorderPages(
  websiteId: string,
  pageIds: string[],
): Promise<ApiResult<WebsitePageView[]>> {
  return call(`/website/${encodeURIComponent(websiteId)}/pages/reorder`, {
    method: 'POST',
    body: JSON.stringify({ pageIds }),
  });
}

export function setHomePage(pageId: string): Promise<ApiResult<WebsitePageView>> {
  return call(`/website/pages/${encodeURIComponent(pageId)}/home`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function getSettings(websiteId: string): Promise<ApiResult<SiteSettings>> {
  return call(`/website/${encodeURIComponent(websiteId)}/settings`);
}

export function updateSettings(
  websiteId: string,
  input: Partial<Omit<SiteSettings, 'themeTokens'>>,
): Promise<ApiResult<SiteSettings>> {
  return call(`/website/${encodeURIComponent(websiteId)}/settings`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function listThemePresets(): Promise<ApiResult<ThemePreset[]>> {
  return call('/website/theme-presets');
}

export function exportTemplate(websiteId: string): Promise<ApiResult<SiteTemplate>> {
  return call(`/website/${encodeURIComponent(websiteId)}/template/export`);
}

export function importTemplate(
  websiteId: string,
  template: SiteTemplate,
): Promise<ApiResult<SiteTemplate>> {
  return call(`/website/${encodeURIComponent(websiteId)}/template/import`, {
    method: 'POST',
    body: JSON.stringify({ template }),
  });
}
