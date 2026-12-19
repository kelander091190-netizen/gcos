/**
 * Phase30 30.5: 模板详情解析 + 导入前本地校验（纯函数，不发请求）。
 *
 * 后端契约里 schema_version 是模板注册表版本（当前 1），不是 BLOCK_SCHEMA_VERSION。
 * 这里只做只读解析与提示，绝不替代后端 validateTemplate / RLS；导入仍由服务端裁决。
 */
import { MAX_BLOCKS, MAX_DEPTH, SCHEMA_BY_TYPE } from "./registry";
import type { BlockNode } from "./types";

/** 与 apps/api/src/website/template.service.ts 的 TEMPLATE_SCHEMA_VERSION 一致（只读参照）。 */
export const EXPECTED_TEMPLATE_SCHEMA_VERSION = 1;
const MAX_TEMPLATE_PAGES = 50;

export interface TemplateSummary {
  id: string;
  name: string;
  description?: string;
  category?: string;
  pageCount?: number;
  coverUrl?: string;
  isDemo?: boolean;
  /** 自有模板 / 平台精选；仅用于 UI 分组，不参与权限判断。 */
  scope?: "gallery" | "own";
  createdAt?: string;
}

export interface TemplatePage {
  slug: string;
  title?: string;
  isHome: boolean;
  blocks: BlockNode[];
}

export interface TemplateDetail {
  id: string;
  name: string;
  slug?: string;
  version: number | null;
  schemaVersion: number | null;
  pages: TemplatePage[];
  theme: Record<string, unknown>;
  settings: Record<string, unknown>;
  raw: unknown;
}

export interface PreflightCheck {
  key: string;
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

export interface TemplatePreflight {
  ok: boolean;
  checks: PreflightCheck[];
  stats: {
    schemaVersion: number | null;
    version: number | null;
    pageCount: number;
    blockCount: number;
    maxDepth: number;
    maxBlocksPerPage: number;
    homePageCount: number;
    unknownTypes: string[];
    duplicateSlugs: string[];
  };
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function arrayOf(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const r = record(value);
  if (!r) return [];
  for (const key of ["items", "templates", "list", "results", "rows", "data"]) {
    if (Array.isArray(r[key])) return r[key] as unknown[];
  }
  return [];
}

function str(value: unknown): string {
  return typeof value === "string" && value ? value : "";
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Math.trunc(Number(value));
  return null;
}

function objectFrom(value: unknown): Record<string, unknown> | null {
  if (typeof value === "string") {
    try {
      return record(JSON.parse(value));
    } catch {
      return null;
    }
  }
  return record(value);
}

function normalizeBlock(value: unknown, fallbackId: string): BlockNode {
  const r = record(value) ?? {};
  const props = record(r.props) ?? record(r.data) ?? {};
  const children = Array.isArray(r.children)
    ? r.children.map((child, i) => normalizeBlock(child, `${fallbackId}_${i}`))
    : undefined;
  return {
    id: str(r.id) || fallbackId,
    type: str(r.type),
    ...(typeof r.v === "number" ? { v: r.v } : {}),
    props,
    ...(children && children.length ? { children } : {}),
  };
}

function parseBlocks(value: unknown): BlockNode[] {
  let input = value;
  if (typeof input === "string") {
    try {
      input = JSON.parse(input);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(input)) return [];
  return input.map((node, i) => normalizeBlock(node, `tpl_b${i}`));
}

/** gallery / templates 两个列表接口的宽容解析；缺失字段保留为空，不编造数据。 */
export function parseTemplateSummaries(input: unknown, scope: "gallery" | "own" = "gallery"): TemplateSummary[] {
  return arrayOf(input)
    .map((raw, index): TemplateSummary | null => {
      const r = record(raw);
      if (!r) return null;
      const id = str(r.id) || str(r.templateId) || str(r.template_id) || str(r.slug);
      if (!id) return null;
      const pages = num(r.pageCount) ?? num(r.pages) ?? (Array.isArray(r.pages) ? r.pages.length : null);
      const pageCount = pages ?? numberOrNull(r.page_count);
      return {
        id,
        name: str(r.name) || str(r.title) || `模板 ${index + 1}`,
        ...(str(r.description) || str(r.summary) ? { description: str(r.description) || str(r.summary) } : {}),
        ...(str(r.category) || str(r.type) ? { category: str(r.category) || str(r.type) } : {}),
        ...(pageCount !== null ? { pageCount } : {}),
        ...(str(r.coverUrl) || str(r.cover) || str(r.thumbnail)
          ? { coverUrl: str(r.coverUrl) || str(r.cover) || str(r.thumbnail) }
          : {}),
        ...(str(r.created_at) || str(r.createdAt) ? { createdAt: str(r.created_at) || str(r.createdAt) } : {}),
        scope,
      };
    })
    .filter((t): t is TemplateSummary => t !== null);
}

/** GET /website/templates/:templateId 的 data 解析；site_template 允许 JSON 字符串或对象。 */
export function parseTemplateDetail(input: unknown): TemplateDetail | null {
  const head = record(input);
  if (!head) return null;
  const body = objectFrom(head.template) ?? objectFrom(head.site_template) ?? head;
  const id = str(head.id) || str(body.id);
  if (!id) return null;
  const rawPages = Array.isArray(body.pages) ? body.pages : [];
  const pages: TemplatePage[] = rawPages.map((raw, index) => {
    const p = record(raw) ?? {};
    return {
      slug: str(p.slug) || `page_${index + 1}`,
      ...(str(p.title) ? { title: str(p.title) } : {}),
      isHome: p.isHome === true || p.is_home === true,
      blocks: parseBlocks(p.blocks),
    };
  });
  return {
    id,
    name: str(head.name) || str(body.name) || "未命名模板",
    ...(str(head.slug) || str(body.slug) ? { slug: str(head.slug) || str(body.slug) } : {}),
    version: numberOrNull(head.version) ?? numberOrNull(body.version),
    schemaVersion: numberOrNull(head.schema_version) ?? numberOrNull(head.schemaVersion)
      ?? numberOrNull(body.schema_version) ?? numberOrNull(body.schemaVersion),
    pages,
    theme: record(body.theme) ?? {},
    settings: record(body.settings) ?? {},
    raw: input,
  };
}

function depthOfBlocks(blocks: BlockNode[], depth = 1): number {
  return blocks.reduce((max, node) => {
    const own = node.children?.length ? depthOfBlocks(node.children, depth + 1) : depth;
    return Math.max(max, own);
  }, depth);
}

function collectUnknownTypes(blocks: BlockNode[], out: Set<string>): void {
  for (const node of blocks) {
    if (!SCHEMA_BY_TYPE.has(node.type)) out.add(node.type || "(空类型)");
    if (node.children?.length) collectUnknownTypes(node.children, out);
  }
}

/** 导入前可读校验：与后端 validateTemplate 的硬规则对齐，失败项阻止前端确认，最终仍以后端为准。 */
export function preflightTemplate(detail: TemplateDetail): TemplatePreflight {
  const checks: PreflightCheck[] = [];
  const add = (key: string, label: string, status: PreflightCheck["status"], detailText: string) =>
    checks.push({ key, label, status, detail: detailText });

  const pageCount = detail.pages.length;
  const blockCount = detail.pages.reduce((sum, p) => sum + p.blocks.length, 0);
  const maxDepth = detail.pages.reduce((max, p) => Math.max(max, depthOfBlocks(p.blocks)), 0);
  const maxBlocksPerPage = detail.pages.reduce((max, p) => Math.max(max, p.blocks.length), 0);
  const homePageCount = detail.pages.filter((p) => p.isHome).length;
  const unknown = new Set<string>();
  for (const p of detail.pages) collectUnknownTypes(p.blocks, unknown);
  const unknownTypes = [...unknown];
  const seen = new Set<string>();
  const duplicateSlugs = detail.pages
    .map((p) => p.slug)
    .filter((slug) => {
      if (seen.has(slug)) return true;
      seen.add(slug);
      return false;
    });

  add(
    "schemaVersion",
    "Schema 版本",
    detail.schemaVersion === null
      ? "warn"
      : detail.schemaVersion === EXPECTED_TEMPLATE_SCHEMA_VERSION ? "pass" : "fail",
    detail.schemaVersion === null
      ? "后端未返回 schema_version，无法核对模板注册表版本。"
      : `返回 ${detail.schemaVersion}，期望 ${EXPECTED_TEMPLATE_SCHEMA_VERSION}。`,
  );
  add(
    "version",
    "模板版本",
    detail.version === null ? "warn" : detail.version >= 1 ? "pass" : "fail",
    detail.version === null ? "后端未返回 version。" : `version=${detail.version}。`,
  );
  add(
    "pageCount",
    "页面数",
    pageCount >= 1 && pageCount <= MAX_TEMPLATE_PAGES ? "pass" : "fail",
    `当前 ${pageCount} 页；后端允许 1-${MAX_TEMPLATE_PAGES} 页。`,
  );
  add(
    "homePage",
    "首页标记",
    homePageCount === 1 ? "pass" : homePageCount === 0 ? "warn" : "fail",
    `isHome=true 的页面有 ${homePageCount} 个；后端要求恰好 1 个。`,
  );
  add(
    "blocksPerPage",
    "单页区块数",
    maxBlocksPerPage <= MAX_BLOCKS ? "pass" : "fail",
    `最大单页 ${maxBlocksPerPage} 个区块；上限 ${MAX_BLOCKS}。`,
  );
  add(
    "blockCount",
    "区块总数",
    blockCount <= MAX_BLOCKS * MAX_TEMPLATE_PAGES ? "pass" : "fail",
    `共 ${blockCount} 个区块；上限 ${MAX_BLOCKS * MAX_TEMPLATE_PAGES}。`,
  );
  add(
    "maxDepth",
    "嵌套深度",
    maxDepth <= MAX_DEPTH ? "pass" : "fail",
    `最大深度 ${maxDepth}；上限 ${MAX_DEPTH}。`,
  );
  add(
    "unknownTypes",
    "未知区块类型",
    unknownTypes.length === 0 ? "pass" : "fail",
    unknownTypes.length ? `前端未注册：${unknownTypes.join("、")}。` : "所有区块类型均已在注册表中。",
  );
  add(
    "slugs",
    "页面 slug",
    duplicateSlugs.length === 0 ? "pass" : "fail",
    duplicateSlugs.length ? `重复 slug：${duplicateSlugs.join("、")}。` : "未发现重复 slug。",
  );

  return {
    ok: checks.every((c) => c.status !== "fail"),
    checks,
    stats: {
      schemaVersion: detail.schemaVersion,
      version: detail.version,
      pageCount,
      blockCount,
      maxDepth,
      maxBlocksPerPage,
      homePageCount,
      unknownTypes,
      duplicateSlugs,
    },
  };
}
