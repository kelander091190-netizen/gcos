import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { apiError } from '../../common/api-error';

/**
 * CMS-001/002/003 — internal content capability closure.
 *
 * No production CMS, no external publishing pipeline, and no fabricated
 * business announcement. Content is INTERNAL_SIMULATION: platform operators
 * manage drafts/publish state, the public surface only reads PUBLISHED rows.
 */
export const CMS_STATUSES = ['DRAFT', 'REVIEW', 'PUBLISHED', 'ARCHIVED'] as const;
export type CmsStatus = (typeof CMS_STATUSES)[number];

export const CMS_KEY_PATTERN = /^[a-z][a-z0-9-]{2,63}$/;
export const CMS_LOCALE_PATTERN = /^[a-z]{2}(?:-[A-Z]{2})?$/;
export const DEFAULT_CMS_LOCALE = 'en-US';
export const FALLBACK_CMS_LOCALE = 'zh-CN';

export interface CmsEntry {
  readonly key: string;
  readonly locale: string;
  readonly title: string;
  readonly body: string;
  readonly status: CmsStatus;
  readonly updatedAt: string;
  readonly publishedAt: string | null;
}

export interface CmsResolved extends CmsEntry {
  readonly requestedLocale: string;
  readonly fallbackUsed: boolean;
}

const STABLE_TIME = '2026-01-01T00:00:00.000Z';

function seed(): CmsEntry[] {
  return [
    {
      key: 'announcement',
      locale: FALLBACK_CMS_LOCALE,
      title: '内部公告（示例）',
      body: '本内容为内部能力演示，不代表真实平台公告。',
      status: 'PUBLISHED',
      updatedAt: STABLE_TIME,
      publishedAt: STABLE_TIME,
    },
    {
      key: 'maintenance',
      locale: FALLBACK_CMS_LOCALE,
      title: '维护页面（示例）',
      body: '本内容为内部能力演示，不代表真实维护窗口。',
      status: 'PUBLISHED',
      updatedAt: STABLE_TIME,
      publishedAt: STABLE_TIME,
    },
  ];
}

function bad(message: string, field: string): never {
  throw new BadRequestException(JSON.stringify(apiError('VALIDATION_ERROR', message, field)));
}

@Injectable()
export class CmsContentService {
  private readonly entries = new Map<string, CmsEntry>();

  constructor() {
    for (const entry of seed()) this.entries.set(this.id(entry.key, entry.locale), entry);
  }

  private id(key: string, locale: string): string {
    return `${key}@${locale}`;
  }

  list(filter?: { key?: string; locale?: string; status?: CmsStatus }): readonly CmsEntry[] {
    return [...this.entries.values()]
      .filter((e) => !filter?.key || e.key === filter.key)
      .filter((e) => !filter?.locale || e.locale === filter.locale)
      .filter((e) => !filter?.status || e.status === filter.status)
      .sort((a, b) => a.key.localeCompare(b.key) || a.locale.localeCompare(b.locale));
  }

  /**
   * CMS-002: exact locale -> base language -> default -> Chinese fallback.
   * Only PUBLISHED entries are readable by anonymous visitors.
   */
  resolve(key: string, locale: string): CmsResolved {
    const candidates = [locale, locale.split('-')[0], DEFAULT_CMS_LOCALE, FALLBACK_CMS_LOCALE];
    for (const candidate of candidates) {
      const entry = this.entries.get(this.id(key, candidate));
      if (entry && entry.status === 'PUBLISHED') {
        return { ...entry, requestedLocale: locale, fallbackUsed: candidate !== locale };
      }
    }
    throw new NotFoundException(JSON.stringify(apiError('WEBSITE_NOT_FOUND', '内容不存在', 'cms')));
  }

  upsertDraft(input: {
    key: string;
    locale: string;
    title: string;
    body: string;
  }): CmsEntry {
    if (!CMS_KEY_PATTERN.test(input.key)) bad('CMS key 非法', 'key');
    if (!CMS_LOCALE_PATTERN.test(input.locale)) bad('CMS locale 非法', 'locale');
    if (input.title.trim().length < 1 || input.title.length > 128) bad('标题长度非法', 'title');
    if (input.body.trim().length < 1 || input.body.length > 8000) bad('正文长度非法', 'body');
    const id = this.id(input.key, input.locale);
    const previous = this.entries.get(id);
    const entry: CmsEntry = {
      key: input.key,
      locale: input.locale,
      title: input.title,
      body: input.body,
      status: previous?.status === 'PUBLISHED' ? 'REVIEW' : 'DRAFT',
      updatedAt: new Date().toISOString(),
      publishedAt: null,
    };
    this.entries.set(id, entry);
    return entry;
  }

  publish(key: string, locale: string): CmsEntry {
    const id = this.id(key, locale);
    const current = this.entries.get(id);
    if (!current) {
      throw new NotFoundException(JSON.stringify(apiError('WEBSITE_NOT_FOUND', '内容不存在', 'cms')));
    }
    if (current.status === 'ARCHIVED') bad('归档内容不能发布', 'status');
    const published: CmsEntry = {
      ...current,
      status: 'PUBLISHED',
      publishedAt: new Date().toISOString(),
    };
    this.entries.set(id, published);
    return published;
  }

  /** CMS-003: well-known public pages. */
  announcements(locale: string): CmsResolved {
    return this.resolve('announcement', locale);
  }

  maintenance(locale: string): CmsResolved {
    return this.resolve('maintenance', locale);
  }
}
