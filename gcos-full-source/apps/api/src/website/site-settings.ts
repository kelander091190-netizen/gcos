import { BadRequestException } from '@nestjs/common';
import { apiError } from '../common/api-error';
import { validateThemeTokens } from './block-registry';

/**
 * Website Builder W2 — site settings / template support (pure, no DB).
 *
 * Constraint: W2 adds NO migration and NO new table. Settings are persisted in
 * an EXISTING website_theme row identified by name = '__site_settings'; the
 * published snapshot of those settings is embedded in the immutable
 * website_release.theme_snapshot JSONB under a reserved key. Theme tokens stay
 * pure (brand/bg/fg/...) so the W1 contract and its tests are unchanged.
 */
export const SITE_SETTINGS_THEME_NAME = '__site_settings';
export const SITE_THEME_NAME = 'default';
export const SITE_SETTINGS_SNAPSHOT_KEY = '__gcos_site_settings';

export interface SocialLink {
  platform: string;
  url: string;
  label?: string;
}

export interface SiteSettings {
  seoTitle: string | null;
  seoDescription: string | null;
  /** Opaque file id; never an object path. */
  ogImage: string | null;
  /** Opaque file id; never an object path. */
  favicon: string | null;
  socialLinks: SocialLink[];
  themePreset: string | null;
  /**
   * Explicit page order (page IDs). Carries ordering without polluting the
   * created_at audit timestamp. Site-specific: never imported across sites.
   */
  pageOrder: string[] | null;
}

export const EMPTY_SITE_SETTINGS: SiteSettings = {
  seoTitle: null,
  seoDescription: null,
  ogImage: null,
  favicon: null,
  socialLinks: [],
  themePreset: null,
  pageOrder: null,
};

/** Safe CSS token presets; identical ids to the web editor palettes. */
export const THEME_PRESET_OPTIONS = [
  {
    id: 'violet',
    label: '高雅紫',
    tokens: {
      brand: '#8b6cff',
      bg: '#ffffff',
      fg: '#171821',
      muted: '#5e6272',
      radius: '10px',
      font: 'system',
      accent: '#5b8cff',
    },
  },
  {
    id: 'ocean',
    label: '海洋蓝',
    tokens: {
      brand: '#2563eb',
      bg: '#f5f9ff',
      fg: '#0f172a',
      muted: '#475569',
      radius: '8px',
      font: 'system',
      accent: '#0ea5e9',
    },
  },
  {
    id: 'forest',
    label: '森林绿',
    tokens: {
      brand: '#0f9d76',
      bg: '#f6fbf8',
      fg: '#10231b',
      muted: '#4b6b5c',
      radius: '14px',
      font: 'system',
      accent: '#65a30d',
    },
  },
] as const;

const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const PLATFORM_RE = /^[a-z0-9_-]{1,30}$/;
const SAFE_URL_RE = /^(https:\/\/[^\s]+|\/(?!\/)[^\s]*)$/i;
const DANGEROUS_RE =
  /<script|<\/script|javascript:|on(?:error|load|click|mouseover|focus)\s*=|<\s*iframe|<\s*object|<\s*embed|vbscript:|expression\s*\(/i;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(message: string, field: string): never {
  throw new BadRequestException(JSON.stringify(apiError('VALIDATION_ERROR', message, field)));
}

function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') invalid(`${field} must be a string`, field);
  if (value.length > max) invalid(`${field} exceeds ${max} characters`, field);
  if (DANGEROUS_RE.test(value)) invalid(`${field} contains unsafe content`, field);
  return value;
}

function optionalFileId(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !ULID_RE.test(value)) {
    invalid(`${field} must be a valid file id`, field);
  }
  return value;
}

/** Backend authority for site settings. Rejects unknown/smuggled keys. */
export function validateSiteSettings(input: unknown): SiteSettings {
  const src = input === undefined || input === null ? {} : input;
  if (!isPlainObject(src)) invalid('settings must be an object', 'settings');
  const allowed = new Set([
    'seoTitle',
    'seoDescription',
    'ogImage',
    'favicon',
    'socialLinks',
    'themePreset',
    'pageOrder',
  ]);
  for (const key of Object.keys(src)) {
    if (!allowed.has(key)) invalid(`Unknown setting: ${key}`, key);
  }

  const rawLinks = src.socialLinks ?? [];
  if (!Array.isArray(rawLinks) || rawLinks.length > 12) {
    invalid('socialLinks must be an array of at most 12', 'socialLinks');
  }
  const socialLinks: SocialLink[] = rawLinks.map((raw, i) => {
    if (!isPlainObject(raw)) invalid('social link must be an object', `socialLinks[${i}]`);
    const platform = raw.platform;
    if (typeof platform !== 'string' || !PLATFORM_RE.test(platform)) {
      invalid('social link platform is invalid', `socialLinks[${i}].platform`);
    }
    const url = raw.url;
    if (typeof url !== 'string' || url.length > 2000 || !SAFE_URL_RE.test(url)) {
      invalid(
        'social link url must be an https URL or site-relative path',
        `socialLinks[${i}].url`,
      );
    }
    const label = optionalText(raw.label, `socialLinks[${i}].label`, 120);
    return { platform, url, ...(label ? { label } : {}) } as SocialLink;
  });

  let pageOrder: string[] | null = null;
  if (src.pageOrder !== undefined && src.pageOrder !== null) {
    if (!Array.isArray(src.pageOrder) || src.pageOrder.length > 100) {
      invalid('pageOrder must be an array of at most 100 page ids', 'pageOrder');
    }
    const ids: string[] = [];
    for (const [i, id] of (src.pageOrder as unknown[]).entries()) {
      if (typeof id !== 'string' || !ULID_RE.test(id)) {
        invalid(`pageOrder[${i}] must be a valid page id`, 'pageOrder');
      }
      if (ids.includes(id)) invalid(`pageOrder contains duplicate id: ${id}`, 'pageOrder');
      ids.push(id);
    }
    pageOrder = ids;
  }

  return {
    seoTitle: optionalText(src.seoTitle, 'seoTitle', 200),
    seoDescription: optionalText(src.seoDescription, 'seoDescription', 500),
    ogImage: optionalFileId(src.ogImage, 'ogImage'),
    favicon: optionalFileId(src.favicon, 'favicon'),
    socialLinks,
    themePreset: optionalText(src.themePreset, 'themePreset', 40),
    pageOrder,
  };
}

/**
 * Stable page ordering: home first, then the explicit pageOrder, then any
 * legacy/unlisted pages by their natural created_at. A null pageOrder keeps
 * the exact W1 behavior (backward compatible with existing releases).
 */
export function orderPages<T extends { id: string; is_home: boolean; created_at?: unknown }>(
  pages: T[],
  pageOrder: string[] | null,
): T[] {
  const byCreated = (a: T, b: T): number => {
    const av = a.created_at instanceof Date ? a.created_at.getTime() : String(a.created_at ?? '');
    const bv = b.created_at instanceof Date ? b.created_at.getTime() : String(b.created_at ?? '');
    return av < bv ? -1 : av > bv ? 1 : 0;
  };
  const rank = new Map((pageOrder ?? []).map((id, i) => [id, i]));
  return [...pages].sort((a, b) => {
    if (a.is_home !== b.is_home) return a.is_home ? -1 : 1;
    const ar = rank.get(a.id);
    const br = rank.get(b.id);
    if (ar !== undefined && br !== undefined) return ar - br;
    if (ar !== undefined) return -1;
    if (br !== undefined) return 1;
    return byCreated(a, b);
  });
}

export function hasSiteSettings(settings: SiteSettings): boolean {
  return Boolean(
    settings.seoTitle ||
    settings.seoDescription ||
    settings.ogImage ||
    settings.favicon ||
    settings.socialLinks.length ||
    settings.themePreset ||
    (settings.pageOrder?.length ?? 0) > 0,
  );
}

/**
 * Immutable release snapshot = validated pure theme tokens + an OPTIONAL
 * reserved settings object. When no settings exist the snapshot stays exactly
 * the flat token map (W1-A contract preserved).
 */
export function buildReleaseSnapshot(
  tokens: Record<string, string>,
  settings: SiteSettings | null,
): Record<string, unknown> {
  const snapshot: Record<string, unknown> = { ...tokens };
  if (settings && hasSiteSettings(settings)) {
    snapshot[SITE_SETTINGS_SNAPSHOT_KEY] = settings;
  }
  return snapshot;
}

/** Defensive parse: a tampered snapshot never crashes public render. */
export function parseReleaseSnapshot(raw: unknown): {
  theme: Record<string, string>;
  settings: SiteSettings;
} {
  if (!isPlainObject(raw)) return { theme: {}, settings: EMPTY_SITE_SETTINGS };
  const { [SITE_SETTINGS_SNAPSHOT_KEY]: settingsRaw, ...tokensRaw } = raw;
  let theme: Record<string, string> = {};
  try {
    theme = validateThemeTokens(tokensRaw);
  } catch {
    theme = {};
  }
  let settings: SiteSettings = EMPTY_SITE_SETTINGS;
  if (settingsRaw !== undefined) {
    try {
      settings = validateSiteSettings(settingsRaw);
    } catch {
      settings = EMPTY_SITE_SETTINGS;
    }
  }
  return { theme, settings };
}

/* ------------------------------- Templates ------------------------------- */

export interface TemplatePage {
  slug: string;
  title: string | null;
  isHome: boolean;
  blocks: unknown[];
}

export interface SiteTemplate {
  version: number;
  name: string;
  theme: Record<string, string>;
  settings: SiteSettings;
  pages: TemplatePage[];
}

/** Structural validation of an imported template. Block/reference validation is
 * done by the service under tenant RLS before anything is persisted. */
export function validateTemplate(input: unknown): SiteTemplate {
  if (!isPlainObject(input)) invalid('template must be an object', 'template');
  if (input.version !== 1) invalid('template version must be 1', 'version');
  if (
    typeof input.name !== 'string' ||
    input.name.length < 1 ||
    input.name.length > 120 ||
    DANGEROUS_RE.test(input.name)
  ) {
    invalid('template name is invalid', 'name');
  }

  const theme = validateThemeTokens(input.theme ?? {});
  const settings = validateSiteSettings(input.settings ?? {});
  if (!Array.isArray(input.pages) || input.pages.length < 1 || input.pages.length > 50) {
    invalid('template pages must be 1-50 entries', 'pages');
  }

  const pages: TemplatePage[] = [];
  const slugs = new Set<string>();
  let homeCount = 0;
  for (const [i, raw] of (input.pages as unknown[]).entries()) {
    if (!isPlainObject(raw)) invalid(`pages[${i}] must be an object`, `pages[${i}]`);
    const slug = raw.slug;
    if (typeof slug !== 'string' || slug.length > 40 || !SLUG_RE.test(slug)) {
      invalid(`pages[${i}].slug is invalid`, `pages[${i}].slug`);
    }
    if (slugs.has(slug)) invalid(`duplicate page slug: ${slug}`, `pages[${i}].slug`);
    slugs.add(slug);
    const title = optionalText(raw.title, `pages[${i}].title`, 120);
    if (!Array.isArray(raw.blocks) || raw.blocks.length > 100) {
      invalid(`pages[${i}].blocks must be an array of at most 100`, `pages[${i}].blocks`);
    }
    const isHome = raw.isHome === true;
    if (isHome) homeCount += 1;
    pages.push({ slug, title, isHome, blocks: raw.blocks });
  }
  if (homeCount !== 1) invalid('template must contain exactly one home page', 'pages');
  return { version: 1, name: input.name, theme, settings, pages };
}
