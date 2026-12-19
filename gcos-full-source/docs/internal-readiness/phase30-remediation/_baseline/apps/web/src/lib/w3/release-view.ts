/**
 * W3 发布态 / 版本历史的纯解析层。
 *
 * 后端真实字段是 current_release_id / previous_release_id / release_no /
 * pages / theme_snapshot；旧前端解析器只找 version，会把真实版本显示成空。
 * 这里集中做宽容解析，不猜测不存在的字段，也不把本地值伪装成服务端事实。
 */

import type { BlockNode } from "./types";

export interface PublishState {
  published: boolean;
  slug: string;
  publishedAt?: string;
  version?: string;
  currentReleaseId?: string;
  previousReleaseId?: string;
  status?: string;
  raw: unknown;
}

export interface ReleasePageRef {
  pageId: string;
  versionId: string;
}

export interface ReleaseSummary {
  id: string;
  version: string;
  createdAt?: string;
  note?: string;
  isCurrent: boolean;
  pages: ReleasePageRef[];
  themeSnapshot: Record<string, string>;
  raw: unknown;
}

export interface ReleasePreviewPage extends ReleasePageRef {
  blocks: BlockNode[];
  slug?: string;
  title?: string;
}

/** 只读历史快照；pages 中的 blocks 来自不可变 website_version，不是当前 Draft。 */
export interface ReleasePreview extends ReleaseSummary {
  pages: ReleasePreviewPage[];
  immutable: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function pickArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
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
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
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

/** 只用于展示短 ID；原始完整 ID 保留在 raw/currentReleaseId 中。 */
export function shortReleaseLabel(id: string): string {
  return id.length > 8 ? id.slice(-8) : id;
}

export function parsePublishState(input: unknown, fallbackSlug = ''): PublishState {
  const record = asRecord(input) ?? {};
  const status = pickString(record, ['status', 'state']);
  const currentReleaseId = pickString(record, [
    'current_release_id',
    'currentReleaseId',
    'current',
  ]);
  const previousReleaseId = pickString(record, [
    'previous_release_id',
    'previousReleaseId',
    'previous',
  ]);
  const publishedAt = pickString(record, [
    'published_at',
    'publishedAt',
    'created_at',
    'createdAt',
  ]);
  const published = pickBool(
    record,
    ['published', 'isPublished', 'is_published'],
    status === 'published' || Boolean(currentReleaseId),
  );
  return {
    published,
    slug: pickString(record, ['slug', 'websiteSlug'], fallbackSlug),
    ...(publishedAt ? { publishedAt } : {}),
    ...(currentReleaseId ? { currentReleaseId, version: shortReleaseLabel(currentReleaseId) } : {}),
    ...(previousReleaseId ? { previousReleaseId } : {}),
    ...(status ? { status } : {}),
    raw: input,
  };
}

function parsePageRefs(value: unknown): ReleasePageRef[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((raw) => {
      const record = asRecord(raw);
      if (!record) return null;
      const pageId = pickString(record, ['page_id', 'pageId']);
      const versionId = pickString(record, ['version_id', 'versionId']);
      if (!pageId || !versionId) return null;
      return { pageId, versionId };
    })
    .filter((row): row is ReleasePageRef => row !== null);
}

function stringRecord(value: unknown): Record<string, string> {
  const record = asRecord(value) ?? {};
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(record)) {
    if (typeof item === 'string') out[key] = item;
  }
  return out;
}

export function parseReleaseSummaries(
  input: unknown,
  currentReleaseId?: string | null,
): ReleaseSummary[] {
  return pickArray(input).map((raw, index) => {
    const record = asRecord(raw) ?? {};
    const id = pickString(record, ['id', 'releaseId', 'release_id'], `r${index + 1}`);
    const releaseNo = record.release_no ?? record.releaseNo ?? record.releaseNumber;
    const version =
      typeof releaseNo === 'number' || typeof releaseNo === 'string'
        ? String(releaseNo)
        : pickString(record, ['version', 'releaseVersion'], shortReleaseLabel(id));
    const createdAt = pickString(record, ['created_at', 'createdAt', 'publishedAt']);
    const note = pickString(record, ['note', 'message']);
    return {
      id,
      version,
      ...(createdAt ? { createdAt } : {}),
      ...(note ? { note } : {}),
      isCurrent:
        Boolean(currentReleaseId && id === currentReleaseId) ||
        pickBool(record, ['isCurrent', 'current', 'isLatest']),
      pages: parsePageRefs(record.pages),
      themeSnapshot: stringRecord(record.theme_snapshot ?? record.themeSnapshot),
      raw,
    };
  });
}

function parseBlockNodes(value: unknown): BlockNode[] {
  if (!Array.isArray(value)) return [];
  const out: BlockNode[] = [];
  for (const raw of value) {
    const record = asRecord(raw);
    if (!record) continue;
    const type = pickString(record, ["type"]);
    if (!type) continue;
    const props = asRecord(record.props) ?? {};
    const children = parseBlockNodes(record.children);
    out.push({
      ...(pickString(record, ["id"]) ? { id: pickString(record, ["id"]) } : {}),
      type,
      ...(typeof record.v === "number" ? { v: record.v } : {}),
      props,
      ...(children.length > 0 ? { children } : {}),
    });
  }
  return out;
}

/** 解析 GET /website/releases/:releaseId/preview 的不可变快照响应。 */
export function parseReleasePreview(input: unknown): ReleasePreview | null {
  const record = asRecord(input);
  if (!record) return null;
  // The preview endpoint returns ONE release object, not a release array.
  // Deriving `base` via parseReleaseSummaries(input) is wrong: that helper's
  // pickArray() would grab input.pages (the page list) and treat its first page
  // as a release, yielding id='r1'. That made the immutable preview id no longer
  // match the rollback target and silently disabled the confirm button.
  const id = pickString(record, ["id", "releaseId", "release_id"]);
  if (!id) return null;
  const rawPages = Array.isArray(record.pages) ? record.pages : [];
  const pageRefs = parsePageRefs(rawPages);
  const releaseNo = record.release_no ?? record.releaseNo ?? record.releaseNumber;
  const version =
    typeof releaseNo === "number" || typeof releaseNo === "string"
      ? String(releaseNo)
      : pickString(record, ["version", "releaseVersion"], shortReleaseLabel(id));
  const base: ReleaseSummary = {
    id,
    version,
    ...(pickString(record, ["created_at", "createdAt"]) ? { createdAt: pickString(record, ["created_at", "createdAt"]) } : {}),
    ...(pickString(record, ["note", "message"]) ? { note: pickString(record, ["note", "message"]) } : {}),
    isCurrent: false,
    pages: pageRefs,
    themeSnapshot: stringRecord(record.theme_snapshot ?? record.themeSnapshot),
    raw: input,
  };
  const pages: ReleasePreviewPage[] = rawPages
    .map((raw) => {
      const page = asRecord(raw);
      if (!page) return null;
      const pageId = pickString(page, ["page_id", "pageId"]);
      const versionId = pickString(page, ["version_id", "versionId"]);
      if (!pageId || !versionId) return null;
      const slug = pickString(page, ["slug"]);
      const title = pickString(page, ["title"]);
      return {
        pageId,
        versionId,
        blocks: parseBlockNodes(page.blocks),
        ...(slug ? { slug } : {}),
        ...(title ? { title } : {}),
      };
    })
    .filter((page): page is ReleasePreviewPage => page !== null);
  return {
    ...base,
    pages,
    immutable: pickBool(record, ["immutable"], false),
  };
}
