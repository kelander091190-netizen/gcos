/**
 * W3 统一渲染器。
 *
 * 一份代码同时服务三种场景，保证「编辑器看到的 = 预览看到的 = 发布后看到的」：
 *   - 编辑器画布（mode="edit"，禁止跳转、不含交互）
 *   - 预览（mode="preview"）
 *   - 公开站 /w/[slug]（mode="public"）
 *
 * 约束（来自 PRD 与 block registry）：
 *   1. 只渲染 54 个已注册类型；未知类型 fail-closed 显示「不支持的区块」。
 *   2. 容器类型才渲染 children；非容器带 children 属于非法数据，不渲染。
 *   3. 响应式只使用安全 token（align/columns/width/spacing/visible/order）。
 *   4. 商品/服务区块只读取外部注入的真实商品数据；没有数据就明确显示缺失，
 *      绝不生成假商品、假价格、假购买链接。
 */
import * as React from 'react';

import {
  CONTAINER_TYPES,
  POSITION_MAX,
  POSITION_MIN,
  SCHEMA_BY_TYPE,
  type Device,
  type ThemeTokens,
} from './registry';
import type { BlockNode } from './types';

/**
 * 当前 SiteRenderer 已真实实现视图的区块类型清单。
 * 与 registry.ts 的 54 项逐项对照由 phase27-productization.test.ts 门禁保证，
 * 避免「registry 有、渲染器缺」被当成可用组件。
 */
export const RENDERED_BLOCK_TYPES: ReadonlySet<string> = new Set([
  'container',
  'section',
  'grid',
  'columns',
  'spacer',
  'divider',
  'tabs',
  'header',
  'navbar',
  'footer',
  'hero',
  'text',
  'heading',
  'rich_text',
  'image',
  'image_gallery',
  'portfolio_gallery',
  'portfolio_grid',
  'artwork_gallery',
  'logo_wall',
  'video',
  'icon',
  'badge',
  'quote',
  'accordion',
  'faq',
  'button',
  'testimonials',
  'menu',
  'breadcrumb',
  'social_links',
  'contact',
  'product_card',
  'service_card',
  'product_grid',
  'product_list',
  'service_list',
  'service_package',
  'product_category',
  'product_detail',
  'price_display',
  'purchase_button',
  'checkout_entry',
  'order_information',
  'creator_profile',
  'project_showcase',
  'commission_information',
  'service_introduction',
  'announcement',
  'announcement_banner',
  'pricing_table',
  'feature_grid',
  'call_to_action',
  'statistics',
]);

export interface SiteProduct {
  id: string;
  title: string;
  summary?: string;
  /** 服务端给出的价格文案；前端不参与计算 */
  priceLabel?: string;
  imageUrl?: string;
  status?: string;
  /** 演示数据源时置 true，界面必须显示「演示」标记 */
  isDemo?: boolean;
}

export interface RenderContext {
  mode: 'edit' | 'preview' | 'public';
  device: Device;
  theme: ThemeTokens;
  products: Record<string, SiteProduct | undefined>;
  /** 商品数据源状态，决定缺失时显示哪种文案 */
  productSource: 'live' | 'demo' | 'unavailable' | 'loading';
  imageUrl: (fileId: string) => string | null;
  /** 公开站商品详情路径；未确定时返回 null，渲染成不可点击 */
  productHref?: ((productId: string) => string | null) | null;
  /**
   * 真实结算入口路径（例如 /checkout/{storeSlug}/{productId}）。
   * 只有在区块自身没有给出可用 href 时才会被使用；区块填写的 href 永远原样优先。
   * null 表示明确不可用（例如店铺未公开），入口必须降级为不可点击。
   */
  checkoutHref?: ((productId: string) => string | null) | null;
  /** 是否允许真实跳转：编辑态为 false，避免在画布里跳走 */
  interactiveLinks: boolean;
  /**
   * 仅编辑器使用：容器渲染 children 时改由调用方包装（加选中框、拖放热区）。
   * 不传时按普通方式渲染，保证预览 / 公开站与画布视觉完全一致。
   */
  wrapChild?: (node: BlockNode, index: number) => React.ReactNode;
}

const DEFAULT_THEME: Required<ThemeTokens> = {
  brand: '#8b6cff',
  bg: '#ffffff',
  fg: '#0a0a0d',
  muted: '#6b7280',
  radius: '12px',
  font: 'sans',
  accent: '#f5b544',
};

export function themeStyle(theme: ThemeTokens): React.CSSProperties {
  const t = { ...DEFAULT_THEME, ...theme };
  const style: Record<string, string | number> = {
    ['--w3-brand' as string]: t.brand,
    ['--w3-bg' as string]: t.bg,
    ['--w3-fg' as string]: t.fg,
    ['--w3-muted' as string]: t.muted,
    ['--w3-radius' as string]: t.radius,
    fontFamily: fontStack(t.font),
    color: t.fg,
    background: t.bg,
  };
  return style as React.CSSProperties;
}

function fontStack(token: string): string {
  if (token === 'serif') return 'Georgia, "Songti SC", "Noto Serif SC", serif';
  if (token === 'mono') return 'ui-monospace, SFMono-Regular, Menlo, monospace';
  if (token === 'rounded')
    return '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
  return '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif';
}

/* ------------------------------- 金额展示 ------------------------------- */

/**
 * registry 早期给 purchase_button / checkout_entry 写的默认 href。
 * 该路径在 Web 端并不存在（真实路由是 /checkout/{storeSlug}/{productId}），
 * 历史已发布站点里仍然存着这个值。渲染器只对「这一个字面量」做兼容处理：
 * 改用站点上下文生成的真实结算入口；作者自己填写的任何其它 href 一律原样输出。
 */
export const LEGACY_CHECKOUT_DEFAULT_HREF = '/checkout';

/**
 * 站点真实的商业入口路径。
 *
 * 这是 Web 端唯一存在的商品/结算路由：/checkout/{storeSlug}/{productId}。
 * 没有 storeSlug 时返回 null —— 渲染器会把入口降级成不可点击，
 * 绝不猜测路径，也绝不指向不存在的 /checkout。
 * 公开站与编辑器预览共用这一个函数，保证「预览看到的 = 发布后看到的」。
 */
export function commerceEntryHref(storeSlug: string | undefined | null) {
  return (productId: string): string | null => {
    if (!storeSlug || !productId) return null;
    return `/checkout/${encodeURIComponent(storeSlug)}/${encodeURIComponent(productId)}`;
  };
}

/**
 * 把服务端给出的「最小货币单位整数 + ISO 币种」格式化成可读文案。
 *
 * 严格边界：
 *   - 只做单位换算与本地化排版，不计算任何费率、税费、折扣或汇率；
 *   - 小数位数取自 Intl 对该币种的标准定义（JPY=0、USD=2、KWD=3），
 *     不沿用「一律 /100」这种会印错日元的假设；
 *   - 任何输入不合法（缺金额、缺币种、非整数、负数、非法币种码、Intl 抛错）
 *     一律返回 undefined，由调用方回落到「价格待商品系统返回」，
 *     绝不生成 0.00 / NaN / 假价格。
 */
export function formatMoney(amountMinor: unknown, currency: unknown): string | undefined {
  if (typeof amountMinor !== 'number' || !Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    return undefined;
  }
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    return undefined;
  }
  try {
    const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency });
    const digits = fmt.resolvedOptions().maximumFractionDigits;
    if (typeof digits !== 'number' || !Number.isInteger(digits) || digits < 0 || digits > 6) {
      return undefined;
    }
    const major = amountMinor / 10 ** digits;
    if (!Number.isFinite(major)) return undefined;
    return fmt.format(major);
  } catch {
    return undefined;
  }
}

/* ------------------------------- 取值工具 ------------------------------- */

/** 安全 token → 像素/枚举。非法值一律回落默认，绝不透传成 CSS。 */
function px(token: unknown, fallback: number): number {
  if (typeof token === 'number') return token;
  if (typeof token !== 'string') return fallback;
  const m = /^(\d{1,3})px$/.exec(token);
  if (m) return Number(m[1]);
  const named: Record<string, number> = { none: 0, xs: 4, sm: 8, md: 16, lg: 24, xl: 40, xxl: 64 };
  return named[token] ?? fallback;
}

function columnsOf(token: unknown, fallback = 2): number {
  const n = typeof token === 'number' ? token : Number(token);
  return Number.isInteger(n) && n >= 1 && n <= 4 ? n : fallback;
}

function textAlign(token: unknown): React.CSSProperties['textAlign'] {
  return token === 'center' ? 'center' : token === 'right' ? 'right' : 'left';
}

type Props = Record<string, unknown>;

interface Effective {
  props: Props;
  align?: 'left' | 'center' | 'right';
  columns?: number;
  width?: string;
  spacing?: string;
  order?: number;
  hidden: boolean;
}

/** 合并设备响应式覆盖（只允许 6 个安全键）。 */
export function effectiveProps(block: BlockNode, device: Device): Effective {
  const base: Props = block.props ?? {};
  const responsive = (base.responsive as Record<string, Record<string, unknown>> | undefined) ?? {};
  const override = responsive[device] ?? {};
  const merged: Props = { ...base };
  for (const key of ['align', 'columns', 'width', 'spacing', 'order'] as const) {
    if (override[key] !== undefined) merged[key] = override[key];
  }
  const hidden = override.visible === false || base.visible === false;
  // 列数：有显式断点覆盖就听覆盖；否则按设备收紧（手机 1 列、平板 ≤2 列）。
  // 这是渲染器的默认排版行为，不写入数据，也不改变服务端存储的 columns 值。
  let columns = merged.columns === undefined ? undefined : columnsOf(merged.columns);
  if (override.columns === undefined && columns !== undefined) {
    if (device === 'mobile') columns = Math.min(columns, 1);
    else if (device === 'tablet') columns = Math.min(columns, 2);
  }
  return {
    props: merged,
    align: merged.align as Effective['align'],
    columns,
    width: typeof merged.width === 'string' ? merged.width : undefined,
    spacing: typeof merged.spacing === 'string' ? merged.spacing : undefined,
    order: typeof override.order === 'number' ? override.order : undefined,
    hidden,
  };
}

/**
 * P30-RM: bounded free positioning shared by editor, preview and public site.
 * x is a percentage of the canvas width; y is a pixel offset. Both are clamped
 * to the server registry contract, so no raw CSS or unbounded value is emitted.
 */
export function positionStyle(block: BlockNode, device: Device): React.CSSProperties {
  const raw = (block.props?.position as Record<string, Record<string, unknown>> | undefined)?.[
    device
  ];
  if (!raw || raw.enabled !== true) return {};
  const x =
    typeof raw.x === 'number' && Number.isFinite(raw.x)
      ? Math.min(POSITION_MAX, Math.max(POSITION_MIN, raw.x))
      : 0;
  const y =
    typeof raw.y === 'number' && Number.isFinite(raw.y)
      ? Math.min(POSITION_MAX, Math.max(POSITION_MIN, raw.y))
      : 0;
  return { position: 'relative', left: `${x}%`, top: `${y}px` };
}

export function positionSnapshot(
  block: BlockNode,
  device: Device,
): { enabled: boolean; x: number; y: number } {
  const raw = (block.props?.position as Record<string, Record<string, unknown>> | undefined)?.[
    device
  ];
  if (!raw || raw.enabled !== true) return { enabled: false, x: 0, y: 0 };
  const clamp = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.min(POSITION_MAX, Math.max(POSITION_MIN, v))
      : 0;
  return { enabled: true, x: clamp(raw.x), y: clamp(raw.y) };
}

/* ------------------------------ 缺失数据态 ------------------------------ */

function DataMissing({ ctx, label, hint }: { ctx: RenderContext; label: string; hint: string }) {
  const isEdit = ctx.mode === 'edit';
  if (!isEdit) {
    // 公开站不展示占位框，避免把「无数据」渲染成看起来坏掉的页面
    return null;
  }
  return (
    <div className="rounded-xl border border-dashed border-amber-300 bg-amber-50/60 px-4 py-6 text-center">
      <div className="text-[12px] font-medium text-amber-800">{label}</div>
      <div className="mt-1 text-[11px] leading-5 text-amber-700/80">{hint}</div>
    </div>
  );
}

function ImageSlot({
  fileId,
  ctx,
  alt,
  className,
  ratio,
}: {
  fileId?: unknown;
  ctx: RenderContext;
  alt: string;
  className?: string;
  ratio?: string;
}) {
  const url = typeof fileId === 'string' && fileId ? ctx.imageUrl(fileId) : null;
  if (url) {
    return (
      <img
        src={url}
        alt={alt}
        className={className}
        style={{ aspectRatio: ratio, objectFit: 'cover', width: '100%' }}
      />
    );
  }
  return (
    <div
      className={`flex items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 ${className ?? ''}`}
      style={{ aspectRatio: ratio ?? '16 / 9' }}
    >
      <span className="px-3 text-center text-[11px] leading-4 text-slate-400">
        {fileId ? '素材不可用' : '未选择图片'}
      </span>
    </div>
  );
}

/* ------------------------------- 通用部件 ------------------------------- */

function SectionShell({
  children,
  style,
  className,
}: {
  children: React.ReactNode;
  style?: React.CSSProperties;
  className?: string;
}) {
  return (
    <div className={className} style={style}>
      {children}
    </div>
  );
}

/**
 * 链接渲染。
 *
 * href 一律原样输出，不追加任何参数、不改写路径。
 * target / rel 遵循「区块配置优先」：
 *   - 区块显式配置了 target / rel（且通过白名单）→ 原样输出，不做任何增删；
 *   - 区块未配置 → 保持既有默认：外链 _blank + noopener noreferrer，站内链接不加任何属性。
 * 白名单只用于拒绝非法值（防止把任意字符串写进 DOM），不会把合法配置改写成别的值。
 */
const ALLOWED_LINK_TARGETS: ReadonlySet<string> = new Set(['_self', '_blank', '_parent', '_top']);
const ALLOWED_REL_TOKENS: ReadonlySet<string> = new Set([
  'noopener',
  'noreferrer',
  'nofollow',
  'ugc',
  'sponsored',
  'external',
  'opener',
  'canonical',
]);

function sanitizeTarget(raw: unknown): string | null {
  return typeof raw === 'string' && ALLOWED_LINK_TARGETS.has(raw) ? raw : null;
}

function sanitizeRel(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const tokens = raw
    .split(/\s+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length > 0);
  if (tokens.length === 0) return null;
  // 任一 token 不在白名单内 → 整串拒绝，回落到默认行为，绝不半截输出。
  if (tokens.some((t) => !ALLOWED_REL_TOKENS.has(t))) return null;
  return [...new Set(tokens)].join(' ');
}

function LinkOrText({
  href,
  ctx,
  children,
  className,
  style,
  target,
  rel,
}: {
  href: unknown;
  ctx: RenderContext;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  target?: unknown;
  rel?: unknown;
}) {
  const isMailto = typeof href === 'string' && /^mailto:[^\s"'<>]+$/.test(href);
  const valid = isMailto || (typeof href === 'string' && /^(https:\/\/|\/(?!\/))/.test(href));
  if (!valid || !ctx.interactiveLinks) {
    return (
      <span className={className} style={style}>
        {children}
      </span>
    );
  }
  const external = !href.startsWith('/');
  const configuredTarget = sanitizeTarget(target);
  const configuredRel = sanitizeRel(rel);
  const resolvedTarget = configuredTarget ?? (external ? '_blank' : null);
  const resolvedRel = configuredRel ?? (external ? 'noopener noreferrer' : null);
  return (
    <a
      href={href}
      className={className}
      style={style}
      {...(resolvedTarget ? { target: resolvedTarget } : {})}
      {...(resolvedRel ? { rel: resolvedRel } : {})}
    >
      {children}
    </a>
  );
}

/* ------------------------------- 商品部件 ------------------------------- */

function productStatusLabel(status?: string): string | null {
  if (!status) return null;
  const map: Record<string, string> = {
    active: '在售',
    published: '已发布',
    draft: '草稿',
    archived: '已下架',
    inactive: '未上架',
  };
  return map[status] ?? status;
}

function ProductPrice({ product, ctx }: { product: SiteProduct; ctx: RenderContext }) {
  if (product.priceLabel) {
    return (
      <span className="text-[15px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
        {product.priceLabel}
      </span>
    );
  }
  return (
    <span className="text-[11px] text-slate-400" title="价格只能来自 GCOS 商品系统">
      价格待商品系统返回
    </span>
  );
}

function ProductCardView({
  product,
  ctx,
  layout,
  showSummary = true,
}: {
  product: SiteProduct;
  ctx: RenderContext;
  layout: string;
  showSummary?: boolean;
}) {
  const href = ctx.productHref?.(product.id) ?? null;
  const body = (
    <>
      {product.imageUrl ? (
        <img
          src={product.imageUrl}
          alt={product.title}
          className="w-full rounded-t-xl object-cover"
          style={{ aspectRatio: '4 / 3' }}
        />
      ) : (
        <div
          className="flex w-full items-center justify-center rounded-t-xl bg-slate-100 text-[11px] text-slate-400"
          style={{ aspectRatio: '4 / 3' }}
        >
          无商品主图
        </div>
      )}
      <div className="flex flex-1 flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-[14px] font-semibold leading-5" style={{ color: 'var(--w3-fg)' }}>
            {product.title}
          </h3>
          {productStatusLabel(product.status) ? (
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">
              {productStatusLabel(product.status)}
            </span>
          ) : null}
        </div>
        {showSummary && product.summary ? (
          <p className="line-clamp-2 text-[12px] leading-5" style={{ color: 'var(--w3-muted)' }}>
            {product.summary}
          </p>
        ) : null}
        <div className="mt-auto flex items-center justify-between pt-1">
          <ProductPrice product={product} ctx={ctx} />
          {product.isDemo ? (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-700">
              演示
            </span>
          ) : null}
        </div>
      </div>
    </>
  );

  const shell =
    'group flex flex-col overflow-hidden border border-slate-200/80 bg-white transition-shadow hover:shadow-md';
  const style: React.CSSProperties = { borderRadius: 'var(--w3-radius)' };

  if (layout === 'list') {
    const listBody = (
      <>
        <div className="w-32 shrink-0 bg-slate-100">
          {product.imageUrl ? (
            <img
              src={product.imageUrl}
              alt={product.title}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center px-2 text-center text-[11px] text-slate-400">
              无商品主图
            </div>
          )}
        </div>
        <div className="flex flex-1 flex-col gap-1 p-4">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-[14px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
              {product.title}
            </h3>
            {productStatusLabel(product.status) ? (
              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">
                {productStatusLabel(product.status)}
              </span>
            ) : null}
          </div>
          {product.summary ? (
            <p className="line-clamp-2 text-[12px]" style={{ color: 'var(--w3-muted)' }}>
              {product.summary}
            </p>
          ) : null}
          <div className="mt-auto flex items-center gap-2 pt-2">
            <ProductPrice product={product} ctx={ctx} />
            {product.isDemo ? (
              <span className="rounded bg-amber-100 px-1.5 text-[10px] text-amber-700">演示</span>
            ) : null}
          </div>
        </div>
      </>
    );
    return (
      <div className={`${shell} flex-row items-stretch`} style={style}>
        {href && ctx.interactiveLinks ? (
          <a href={href} className="flex flex-1 flex-row items-stretch">
            {listBody}
          </a>
        ) : (
          <div className="flex flex-1 flex-row items-stretch">{listBody}</div>
        )}
      </div>
    );
  }

  return (
    <div className={shell} style={style}>
      {href && ctx.interactiveLinks ? (
        <a href={href} className="flex flex-1 flex-col">
          {body}
        </a>
      ) : (
        <div className="flex flex-1 flex-col">{body}</div>
      )}
    </div>
  );
}

/**
 * 把区块里配置的 id 列表解析成真实商品。
 *
 * 返回值刻意把「解析成功」「引用失效」「配置非法」分开计数：
 * 渲染器不能把「引用失效」静默吞掉后还宣称数据完整，
 * 编辑态必须能看到「N 个引用已失效」，公开态则按 fail-closed 隐藏。
 */
function resolveProducts(
  ids: unknown,
  ctx: RenderContext,
): { products: SiteProduct[]; dropped: number; invalid: number } {
  if (!Array.isArray(ids)) return { products: [], dropped: 0, invalid: 0 };
  const products: SiteProduct[] = [];
  let dropped = 0;
  let invalid = 0;
  for (const id of ids) {
    if (typeof id !== 'string' || id.length === 0) {
      invalid += 1;
      continue;
    }
    const product = ctx.products[id];
    if (product) products.push(product);
    else dropped += 1;
  }
  return { products, dropped, invalid };
}

/** 区块 count 字段：只接受 1..50 的整数，其余一律视为未配置（不截断）。 */
function maxCountOf(raw: unknown): number | null {
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 50 ? n : null;
}

function MissingProductNotice({ ctx, mode }: { ctx: RenderContext; mode: 'none' | 'unavailable' }) {
  const text =
    mode === 'unavailable'
      ? '商品数据源不可用，无法展示商品'
      : ctx.productSource === 'demo'
        ? '尚未绑定商品（当前为演示数据源）'
        : '尚未绑定真实商品';
  return (
    <DataMissing
      ctx={ctx}
      label={text}
      hint="在右侧属性面板选择一个真实商品后即可展示价格与购买入口。"
    />
  );
}

function ProductCollection({
  ids,
  ctx,
  columns,
  layout,
  productSourceMode,
  maxCount,
  heading,
}: {
  ids: unknown;
  ctx: RenderContext;
  columns: number;
  layout: string;
  productSourceMode: 'none' | 'unavailable';
  maxCount?: number | null;
  heading?: string | null;
}) {
  const { products, dropped, invalid } = resolveProducts(ids, ctx);
  if (products.length === 0) return <MissingProductNotice ctx={ctx} mode={productSourceMode} />;

  const cap = typeof maxCount === 'number' ? maxCount : null;
  const visible = cap === null ? products : products.slice(0, cap);
  const hiddenByCap = products.length - visible.length;

  // 编辑态必须把「引用失效 / 非法 id / 被 count 截断」如实告诉作者；
  // 公开态与预览态按 fail-closed 隐藏，不把残缺数据伪装成完整列表。
  const degradeNotice =
    ctx.mode === 'edit' && (dropped > 0 || invalid > 0 || hiddenByCap > 0) ? (
      <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-800">
        {dropped > 0 ? (
          <div>{dropped} 个商品引用已失效（商品不存在、已停用或不属于本店），已从列表中移除。</div>
        ) : null}
        {invalid > 0 ? <div>{invalid} 个引用不是合法的商品 id，已忽略。</div> : null}
        {hiddenByCap > 0 ? (
          <div>
            按「显示数量」设置，仅展示前 {visible.length} 个，共 {products.length} 个可用商品。
          </div>
        ) : null}
      </div>
    ) : null;

  const headingNode =
    typeof heading === 'string' && heading ? (
      <h3 className="mb-3 text-[16px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
        {heading}
      </h3>
    ) : null;

  if (layout === 'stack' || layout === 'list') {
    return (
      <>
        {headingNode}
        {degradeNotice}
        <div className="flex flex-col gap-3">
          {visible.map((p) => (
            <ProductCardView key={p.id} product={p} ctx={ctx} layout="list" />
          ))}
        </div>
      </>
    );
  }
  // grid / split / 未知布局一律按网格渲染，不新增第二套排版。
  return (
    <>
      {headingNode}
      {degradeNotice}
      <div
        className="grid gap-4"
        style={{ gridTemplateColumns: `repeat(${Math.max(1, columns)}, minmax(0, 1fr))` }}
      >
        {visible.map((p) => (
          <ProductCardView key={p.id} product={p} ctx={ctx} layout="card" />
        ))}
      </div>
    </>
  );
}

/* ------------------------------- 类型渲染 ------------------------------- */

function renderBlockInner(block: BlockNode, ctx: RenderContext): React.ReactNode {
  const schema = SCHEMA_BY_TYPE.get(block.type);
  if (!schema) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[12px] text-red-700">
        不支持的区块类型：{block.type}
        <span className="ml-2 text-red-500/80">未在 Block Registry 中注册，已拒绝渲染</span>
      </div>
    );
  }

  const eff = effectiveProps(block, ctx.device);
  const p = eff.props;
  const align = textAlign(eff.align);
  const pad = px(p.padding, 0);
  const gap = px(eff.spacing ?? p.spacing, 16);
  const bg = typeof p.background === 'string' ? p.background : undefined;
  const color = typeof p.color === 'string' ? p.color : undefined;
  const width = eff.width && /^(100|80|90|70|60)%$/.test(eff.width) ? eff.width : undefined;

  const wrap = (children: React.ReactNode, extra?: React.CSSProperties) => (
    <SectionShell
      style={{
        background: bg,
        color,
        textAlign: align,
        padding: pad ? `${pad}px ${pad}px` : undefined,
        ...extra,
      }}
    >
      <div
        style={{
          maxWidth: width ?? '1180px',
          margin: '0 auto',
          paddingLeft: 24,
          paddingRight: 24,
        }}
      >
        {children}
      </div>
    </SectionShell>
  );

  switch (block.type) {
    /* ---------------- 布局 ---------------- */
    case 'container':
    case 'section':
    case 'grid':
    case 'columns': {
      const cols = block.type === 'grid' || block.type === 'columns' ? (eff.columns ?? 2) : 1;
      const children = block.children ?? [];
      const inner =
        children.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white/60 px-4 py-8 text-center text-[11px] text-slate-400">
            {ctx.mode === 'edit' ? '空容器：从左侧拖入组件' : ''}
          </div>
        ) : (
          <div
            className={cols > 1 ? 'grid' : 'flex flex-col'}
            style={
              cols > 1 ? { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap } : { gap }
            }
          >
            {children.map((child, i) =>
              ctx.wrapChild ? (
                <React.Fragment key={child.id ?? `c${i}`}>{ctx.wrapChild(child, i)}</React.Fragment>
              ) : (
                <BlockView key={child.id ?? `c${i}`} block={child} ctx={ctx} />
              ),
            )}
          </div>
        );
      const title =
        typeof p.title === 'string' && p.title ? (
          <h2 className="mb-4 text-[18px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
            {p.title}
          </h2>
        ) : null;
      return wrap(
        <>
          {title}
          {inner}
        </>,
      );
    }
    case 'spacer':
      return <div style={{ height: px(eff.spacing ?? p.spacing, 32) }} aria-hidden />;
    case 'divider': {
      const styleToken =
        p.style === 'dashed' ? 'dashed' : p.style === 'dotted' ? 'dotted' : 'solid';
      return (
        <div
          className="mx-auto w-full max-w-[1180px] px-6"
          style={{
            paddingTop: px(eff.spacing ?? p.spacing, 16),
            paddingBottom: px(eff.spacing ?? p.spacing, 16),
          }}
        >
          <hr style={{ borderTop: `1px ${styleToken} #e5e7eb`, margin: 0 }} />
        </div>
      );
    }
    case 'tabs': {
      const items = Array.isArray(p.items) ? (p.items as Props[]) : [];
      return wrap(
        <div
          className="flex flex-wrap gap-2"
          style={{
            justifyContent:
              align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
          }}
        >
          {items.map((item, i) => (
            <div key={i} className="flex flex-col gap-1">
              <span
                className={`rounded-lg px-3 py-1.5 text-[12px] font-medium ${i === 0 ? 'text-white' : 'text-slate-600'}`}
                style={i === 0 ? { background: 'var(--w3-brand)' } : { background: '#f3f4f6' }}
              >
                {String(item.title ?? `标签${i + 1}`)}
              </span>
              {i === 0 && item.text ? (
                <p className="max-w-md text-[12px]" style={{ color: 'var(--w3-muted)' }}>
                  {String(item.text)}
                </p>
              ) : null}
            </div>
          ))}
        </div>,
      );
    }

    /* ---------------- 内容 ---------------- */
    case 'header':
    case 'navbar': {
      const links = Array.isArray(p.links) ? (p.links as Props[]) : [];
      const logo = ctx.imageUrl(typeof p.brandFileId === 'string' ? p.brandFileId : '');
      return (
        <div className="border-b border-slate-200/70">
          <div className="mx-auto flex w-full max-w-[1180px] items-center justify-between gap-4 px-6 py-4">
            <LinkOrText
              href={p.href}
              ctx={ctx}
              className="flex items-center gap-2 text-[15px] font-semibold"
              style={{ color: 'var(--w3-fg)' }}
            >
              {logo ? <img src={logo} alt="" className="h-6 w-6 rounded object-cover" /> : null}
              {String(p.title ?? '我的品牌')}
            </LinkOrText>
            {links.length > 0 ? (
              <nav className="flex items-center gap-5">
                {links.map((l, i) => (
                  <LinkOrText
                    key={i}
                    href={l.url ?? l.href}
                    ctx={ctx}
                    className="text-[12px] text-slate-600 hover:text-slate-900"
                  >
                    {String(l.label ?? '')}
                  </LinkOrText>
                ))}
              </nav>
            ) : null}
          </div>
        </div>
      );
    }
    case 'footer': {
      const links = Array.isArray(p.links) ? (p.links as Props[]) : [];
      return (
        <div className="border-t border-slate-200/70">
          <div className="mx-auto w-full max-w-[1180px] px-6 py-8" style={{ textAlign: align }}>
            <p className="text-[12px]" style={{ color: 'var(--w3-muted)' }}>
              {String(p.text ?? '')}
            </p>
            {links.length > 0 ? (
              <div
                className="mt-3 flex flex-wrap items-center gap-4"
                style={{
                  justifyContent:
                    align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
                }}
              >
                {links.map((l, i) => (
                  <LinkOrText
                    key={i}
                    href={l.url ?? l.href}
                    ctx={ctx}
                    className="text-[12px] text-slate-500 hover:text-slate-800"
                  >
                    {String(l.label ?? '')}
                  </LinkOrText>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      );
    }
    case 'hero': {
      const layout = p.layout === 'split' ? 'split' : p.layout === 'centered' ? 'centered' : 'left';
      return (
        <div
          className="px-6 py-16"
          style={{ textAlign: layout === 'centered' ? 'center' : 'left' }}
        >
          <div
            className={
              layout === 'split'
                ? 'mx-auto grid w-full max-w-[1180px] items-center gap-10 md:grid-cols-2'
                : 'mx-auto max-w-3xl'
            }
          >
            <div>
              <h1
                className="text-[34px] font-semibold leading-[1.15] tracking-tight"
                style={{ color: 'var(--w3-fg)' }}
              >
                {String(p.title ?? '')}
              </h1>
              {p.subtitle ? (
                <p className="mt-4 text-[15px] leading-7" style={{ color: 'var(--w3-muted)' }}>
                  {String(p.subtitle)}
                </p>
              ) : null}
              {p.label ? (
                <div className={layout === 'centered' ? 'mt-7 flex justify-center' : 'mt-7'}>
                  <LinkOrText
                    href={p.href}
                    ctx={ctx}
                    className="inline-flex items-center rounded-full px-6 py-3 text-[13px] font-medium text-white"
                    style={{ background: 'var(--w3-brand)' }}
                  >
                    {String(p.label)}
                  </LinkOrText>
                </div>
              ) : null}
            </div>
            {layout === 'split' ? (
              <ImageSlot fileId={p.imageFileId} ctx={ctx} alt="" ratio="4 / 3" />
            ) : null}
          </div>
          {layout !== 'split' && p.imageFileId ? (
            <div className="mx-auto mt-10 max-w-4xl">
              <ImageSlot fileId={p.imageFileId} ctx={ctx} alt="" ratio="16 / 9" />
            </div>
          ) : null}
        </div>
      );
    }
    case 'text':
      return wrap(
        <p
          className="whitespace-pre-line text-[14px] leading-7"
          style={{ color: color ?? 'var(--w3-muted)' }}
        >
          {String(p.text ?? '')}
        </p>,
      );
    case 'heading':
      return wrap(
        <>
          <h2 className="text-[24px] font-semibold leading-tight" style={{ color: 'var(--w3-fg)' }}>
            {String(p.title ?? '')}
          </h2>
          {p.subtitle ? (
            <p className="mt-2 text-[13px]" style={{ color: 'var(--w3-muted)' }}>
              {String(p.subtitle)}
            </p>
          ) : null}
        </>,
      );
    case 'rich_text':
      return wrap(
        <div
          className="whitespace-pre-line text-[14px] leading-7"
          style={{ color: 'var(--w3-muted)' }}
        >
          {String(p.text ?? '')}
        </div>,
      );
    case 'image':
      return wrap(
        <ImageSlot fileId={p.fileId} ctx={ctx} alt={String(p.alt ?? '')} ratio="16 / 9" />,
      );
    case 'image_gallery':
    case 'portfolio_gallery':
    case 'portfolio_grid':
    case 'artwork_gallery':
    case 'logo_wall': {
      const ids = Array.isArray(p.fileIds) ? (p.fileIds as unknown[]) : [];
      if (ids.length === 0) {
        return wrap(
          <DataMissing
            ctx={ctx}
            label="还没有选择图片"
            hint="在右侧属性面板从素材库选择图片后展示。"
          />,
        );
      }
      const cols = eff.columns ?? (block.type === 'logo_wall' ? 4 : 3);
      return wrap(
        <div
          className="grid gap-3"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {ids.map((id, i) => (
            <ImageSlot
              key={i}
              fileId={id}
              ctx={ctx}
              alt=""
              ratio={block.type === 'logo_wall' ? '3 / 2' : '1 / 1'}
            />
          ))}
        </div>,
      );
    }
    case 'video': {
      const href = typeof p.href === 'string' ? p.href : '';
      return wrap(
        <>
          {p.title ? (
            <h3 className="mb-3 text-[15px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
              {String(p.title)}
            </h3>
          ) : null}
          <div className="flex aspect-video items-center justify-center rounded-xl bg-slate-900/90">
            {href ? (
              <LinkOrText
                href={href}
                ctx={ctx}
                className="text-[12px] text-white/80 underline underline-offset-4"
              >
                打开视频链接
              </LinkOrText>
            ) : (
              <span className="text-[12px] text-white/50">未填写视频地址</span>
            )}
          </div>
        </>,
      );
    }
    case 'icon':
      return wrap(
        <div className="text-[28px]" aria-label={String(p.label ?? '图标')}>
          ✦
        </div>,
      );
    case 'badge':
      return wrap(
        <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-[11px] font-medium text-slate-700">
          {String(p.label ?? '')}
        </span>,
      );
    case 'quote':
      return wrap(
        <blockquote className="border-l-2 pl-4" style={{ borderColor: 'var(--w3-brand)' }}>
          <p className="text-[15px] italic leading-7" style={{ color: 'var(--w3-fg)' }}>
            {String(p.text ?? '')}
          </p>
          {p.caption ? (
            <footer className="mt-2 text-[12px]" style={{ color: 'var(--w3-muted)' }}>
              — {String(p.caption)}
            </footer>
          ) : null}
        </blockquote>,
      );
    case 'accordion':
    case 'faq': {
      const items = Array.isArray(p.items) ? (p.items as Props[]) : [];
      if (items.length === 0)
        return wrap(
          <DataMissing ctx={ctx} label="还没有问答条目" hint="在属性面板添加问题与答案。" />,
        );
      return wrap(
        <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {items.map((item, i) => (
            <details key={i} className="group px-4 py-3" open={i === 0}>
              <summary
                className="cursor-pointer list-none text-[13px] font-medium"
                style={{ color: 'var(--w3-fg)' }}
              >
                {String(item.q ?? item.title ?? `问题 ${i + 1}`)}
              </summary>
              <p className="mt-2 text-[12px] leading-6" style={{ color: 'var(--w3-muted)' }}>
                {String(item.a ?? item.text ?? '')}
              </p>
            </details>
          ))}
        </div>,
      );
    }
    case 'button':
      return wrap(
        <LinkOrText
          href={p.href}
          ctx={ctx}
          target={p.target}
          rel={p.rel}
          className="inline-flex items-center rounded-lg px-5 py-2.5 text-[13px] font-medium text-white"
          style={{
            background: p.style === 'outline' ? 'transparent' : 'var(--w3-brand)',
            border: p.style === 'outline' ? '1px solid var(--w3-brand)' : undefined,
            color: p.style === 'outline' ? 'var(--w3-brand)' : '#fff',
          }}
        >
          {String(p.label ?? '')}
        </LinkOrText>,
      );
    case 'testimonials': {
      const items = Array.isArray(p.items) ? (p.items as Props[]) : [];
      return wrap(
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((item, i) => (
            <div key={i} className="rounded-xl border border-slate-200 bg-white p-5">
              <p className="text-[13px] leading-6" style={{ color: 'var(--w3-fg)' }}>
                {String(item.text ?? '')}
              </p>
              <div className="mt-3 text-[11px]" style={{ color: 'var(--w3-muted)' }}>
                {String(item.title ?? '')}
              </div>
            </div>
          ))}
        </div>,
      );
    }

    /* ---------------- 导航 ---------------- */
    case 'menu':
    case 'breadcrumb':
    case 'social_links': {
      const links = Array.isArray(p.links) ? (p.links as Props[]) : [];
      if (links.length === 0)
        return wrap(<DataMissing ctx={ctx} label="还没有链接" hint="在属性面板添加链接。" />);
      return wrap(
        <div
          className="flex flex-wrap items-center gap-4"
          style={{
            justifyContent:
              align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
          }}
        >
          {links.map((l, i) => (
            <LinkOrText
              key={i}
              href={l.url ?? l.href}
              ctx={ctx}
              className="text-[12px] text-slate-600 hover:text-slate-900"
            >
              {String(l.label ?? l.url ?? '')}
            </LinkOrText>
          ))}
        </div>,
      );
    }
    case 'contact':
      return wrap(
        <div
          className="flex flex-col gap-2 text-[13px]"
          style={{ alignItems: align === 'center' ? 'center' : 'flex-start' }}
        >
          {p.email ? (
            <LinkOrText href={`mailto:${String(p.email)}`} ctx={ctx} className="text-slate-700">
              {String(p.email)}
            </LinkOrText>
          ) : null}
          {p.phone ? <span className="text-slate-600">{String(p.phone)}</span> : null}
          {Array.isArray(p.links) && (p.links as Props[]).length > 0 ? (
            <div className="mt-1 flex gap-3">
              {(p.links as Props[]).map((l, i) => (
                <LinkOrText
                  key={i}
                  href={l.url ?? l.href}
                  ctx={ctx}
                  className="text-[12px] text-slate-500 underline"
                >
                  {String(l.label ?? '')}
                </LinkOrText>
              ))}
            </div>
          ) : null}
        </div>,
      );

    /* ---------------- 商业 ---------------- */
    case 'product_card':
    case 'service_card': {
      const product = typeof p.productId === 'string' ? ctx.products[p.productId] : undefined;
      if (!product) {
        return wrap(
          <MissingProductNotice
            ctx={ctx}
            mode={ctx.productSource === 'unavailable' ? 'unavailable' : 'none'}
          />,
        );
      }
      // service_card 在 registry 里声明了 title 字段；这里如实渲染为区块标题，
      // 不用它覆盖真实商品名称（商品名称只能来自商品系统）。
      const heading =
        block.type === 'service_card' && typeof p.title === 'string' && p.title ? (
          <h3 className="mb-3 text-[16px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
            {p.title}
          </h3>
        ) : null;
      return wrap(
        <>
          {heading}
          <ProductCardView product={product} ctx={ctx} layout={String(p.layout ?? 'card')} />
        </>,
      );
    }
    case 'product_grid':
      return wrap(
        <ProductCollection
          ids={p.productIds}
          ctx={ctx}
          columns={eff.columns ?? 3}
          layout="grid"
          productSourceMode={ctx.productSource === 'unavailable' ? 'unavailable' : 'none'}
          heading={typeof p.category === 'string' ? p.category : null}
        />,
      );
    case 'product_list':
    case 'service_list':
    case 'service_package': {
      // registry 为这三类声明了 title / category / count，渲染器必须真的读，
      // 否则「配了不生效」会变成静默的数据丢失。
      const headingRaw =
        block.type === 'product_list'
          ? p.category
          : block.type === 'service_list'
            ? p.category
            : p.title;
      return wrap(
        <ProductCollection
          ids={p.productIds}
          ctx={ctx}
          columns={eff.columns ?? 2}
          layout={String(p.layout ?? 'list')}
          productSourceMode={ctx.productSource === 'unavailable' ? 'unavailable' : 'none'}
          maxCount={maxCountOf(p.count)}
          heading={typeof headingRaw === 'string' ? headingRaw : null}
        />,
      );
    }
    case 'product_category':
      return wrap(
        <ProductCollection
          ids={p.productIds}
          ctx={ctx}
          columns={eff.columns ?? 3}
          layout={String(p.layout ?? 'grid')}
          productSourceMode={ctx.productSource === 'unavailable' ? 'unavailable' : 'none'}
          heading={typeof p.category === 'string' ? p.category : null}
        />,
      );
    case 'product_detail': {
      const product = typeof p.productId === 'string' ? ctx.products[p.productId] : undefined;
      if (!product)
        return wrap(
          <MissingProductNotice
            ctx={ctx}
            mode={ctx.productSource === 'unavailable' ? 'unavailable' : 'none'}
          />,
        );
      return wrap(
        <div className="grid gap-8 md:grid-cols-2">
          {product.imageUrl ? (
            <img
              src={product.imageUrl}
              alt={product.title}
              className="w-full rounded-xl object-cover"
              style={{ aspectRatio: '1 / 1' }}
            />
          ) : (
            <div
              className="flex w-full items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 text-center text-[11px] text-slate-400"
              style={{ aspectRatio: '1 / 1' }}
            >
              无商品主图
            </div>
          )}
          <div>
            <h2 className="text-[22px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
              {product.title}
            </h2>
            {productStatusLabel(product.status) ? (
              <span className="mt-2 inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[10px] text-slate-500">
                {productStatusLabel(product.status)}
              </span>
            ) : null}
            {product.summary ? (
              <p className="mt-3 text-[13px] leading-6" style={{ color: 'var(--w3-muted)' }}>
                {product.summary}
              </p>
            ) : null}
            <div className="mt-4">
              <ProductPrice product={product} ctx={ctx} />
            </div>
          </div>
        </div>,
      );
    }
    case 'price_display': {
      const product = typeof p.productId === 'string' ? ctx.products[p.productId] : undefined;
      if (!product)
        return wrap(
          <MissingProductNotice
            ctx={ctx}
            mode={ctx.productSource === 'unavailable' ? 'unavailable' : 'none'}
          />,
        );
      return wrap(<ProductPrice product={product} ctx={ctx} />);
    }
    case 'purchase_button':
    case 'checkout_entry': {
      const productId = typeof p.productId === 'string' ? p.productId : '';
      const product = productId ? ctx.products[productId] : undefined;
      const rawHref = typeof p.href === 'string' ? p.href : '';
      const label = String(p.label ?? (block.type === 'checkout_entry' ? '前往结算' : '立即购买'));

      // href 解析规则（作者配置永远优先，绝不改写）：
      //   1) 作者填写了合法路径 → 原样使用，不追加 productId / storeSlug 等任何参数；
      //   2) 未填写，或仍是 registry 旧默认值 "/checkout"（该路由不存在）→
      //      改用站点上下文生成的真实结算入口；生成不出来就禁用并说明原因。
      const authorHrefValid = /^(https:\/\/|\/(?!\/))/.test(rawHref);
      const useGenerated = !authorHrefValid || rawHref === LEGACY_CHECKOUT_DEFAULT_HREF;
      const generated = useGenerated && productId ? (ctx.checkoutHref?.(productId) ?? null) : null;
      const href = useGenerated ? generated : rawHref;

      const disabledReason = !productId
        ? '需先绑定真实商品'
        : !product
          ? '商品已下架或不可购买'
          : href === null
            ? useGenerated
              ? '当前站点未绑定公开店铺，无法生成结算路径'
              : '未填写结算路径'
            : null;

      const notInteractiveReason =
        disabledReason ?? (ctx.interactiveLinks ? null : '编辑态不跳转，请在预览或公开站验证');

      return wrap(
        <div
          className="flex flex-col gap-2"
          style={{
            alignItems:
              align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
          }}
        >
          {disabledReason === null && href ? (
            <LinkOrText
              href={href}
              ctx={ctx}
              target={p.target}
              rel={p.rel}
              className="inline-flex items-center rounded-lg px-5 py-2.5 text-[13px] font-medium text-white"
              style={{ background: 'var(--w3-brand)' }}
            >
              {label}
            </LinkOrText>
          ) : (
            <span
              className="inline-flex cursor-not-allowed items-center rounded-lg px-5 py-2.5 text-[13px] font-medium text-white/80"
              style={{ background: 'var(--w3-brand)', opacity: 0.5 }}
              title={notInteractiveReason ?? undefined}
            >
              {label}
            </span>
          )}
          {product ? (
            <span className="text-[11px]" style={{ color: 'var(--w3-muted)' }}>
              {product.title}
            </span>
          ) : null}
          {disabledReason ? (
            <span className="text-[11px] text-amber-700">{disabledReason}</span>
          ) : null}
        </div>,
      );
    }
    case 'order_information':
      return wrap(
        <>
          <h3 className="text-[15px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
            {String(p.title ?? '订单信息')}
          </h3>
          <p className="mt-2 text-[12px] leading-6" style={{ color: 'var(--w3-muted)' }}>
            {String(p.text ?? '')}
          </p>
        </>,
      );

    /* ---------------- 创作者 ---------------- */
    case 'creator_profile':
      return wrap(
        <div
          className="flex items-center gap-4"
          style={{ justifyContent: align === 'center' ? 'center' : 'flex-start' }}
        >
          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-full bg-slate-100">
            {(() => {
              const url = ctx.imageUrl(typeof p.fileId === 'string' ? p.fileId : '');
              return url ? <img src={url} alt="" className="h-full w-full object-cover" /> : null;
            })()}
          </div>
          <div>
            <div className="text-[15px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
              {String(p.title ?? '')}
            </div>
            <p className="mt-1 max-w-md text-[12px] leading-6" style={{ color: 'var(--w3-muted)' }}>
              {String(p.text ?? '')}
            </p>
          </div>
        </div>,
      );
    case 'project_showcase':
    case 'commission_information':
    case 'service_introduction':
      return wrap(
        <>
          {p.title ? (
            <h3 className="text-[16px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
              {String(p.title)}
            </h3>
          ) : null}
          {p.text ? (
            <p
              className="mt-2 whitespace-pre-line text-[13px] leading-7"
              style={{ color: 'var(--w3-muted)' }}
            >
              {String(p.text)}
            </p>
          ) : null}
          {Array.isArray(p.fileIds) && (p.fileIds as unknown[]).length > 0 ? (
            <div className="mt-4 grid grid-cols-3 gap-3">
              {(p.fileIds as unknown[]).slice(0, 9).map((id, i) => (
                <ImageSlot key={i} fileId={id} ctx={ctx} alt="" ratio="1 / 1" />
              ))}
            </div>
          ) : null}
        </>,
      );

    /* ---------------- 营销 ---------------- */
    case 'announcement':
    case 'announcement_banner':
      return (
        <div className="flex items-center justify-center gap-3 bg-slate-900 px-4 py-2.5 text-white">
          <span className="text-[12px]">{String(p.text ?? '')}</span>
          {p.href ? (
            <LinkOrText
              href={p.href}
              ctx={ctx}
              className="text-[12px] underline underline-offset-4 opacity-80"
            >
              了解详情 →
            </LinkOrText>
          ) : null}
        </div>
      );
    case 'pricing_table': {
      const items = Array.isArray(p.items) ? (p.items as Props[]) : [];
      return wrap(
        <div className="grid gap-4 md:grid-cols-3">
          {items.map((item, i) => (
            <div key={i} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="text-[14px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
                {String(item.title ?? '')}
              </div>
              <p className="mt-2 text-[12px] leading-6" style={{ color: 'var(--w3-muted)' }}>
                {String(item.text ?? '')}
              </p>
              <div className="mt-4 text-[11px] text-slate-400">价格以商品系统为准</div>
            </div>
          ))}
        </div>,
      );
    }
    case 'feature_grid': {
      const items = Array.isArray(p.items) ? (p.items as Props[]) : [];
      const cols = eff.columns ?? 3;
      return wrap(
        <>
          {p.title ? (
            <h2 className="mb-5 text-[20px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
              {String(p.title)}
            </h2>
          ) : null}
          <div
            className="grid gap-4"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {items.map((item, i) => (
              <div key={i} className="rounded-xl border border-slate-200/80 bg-white p-5">
                <div className="text-[13px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
                  {String(item.title ?? '')}
                </div>
                <p className="mt-2 text-[12px] leading-6" style={{ color: 'var(--w3-muted)' }}>
                  {String(item.text ?? '')}
                </p>
              </div>
            ))}
          </div>
        </>,
      );
    }
    case 'call_to_action':
      return wrap(
        <div
          className="rounded-2xl px-6 py-10"
          style={{ background: 'color-mix(in srgb, var(--w3-brand) 8%, white)' }}
        >
          <h2 className="text-[22px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
            {String(p.title ?? '')}
          </h2>
          {p.subtitle ? (
            <p className="mt-2 text-[13px]" style={{ color: 'var(--w3-muted)' }}>
              {String(p.subtitle)}
            </p>
          ) : null}
          {p.label ? (
            <div className="mt-5">
              <LinkOrText
                href={p.href}
                ctx={ctx}
                className="inline-flex rounded-lg px-5 py-2.5 text-[13px] font-medium text-white"
                style={{ background: 'var(--w3-brand)' }}
              >
                {String(p.label)}
              </LinkOrText>
            </div>
          ) : null}
        </div>,
      );
    case 'statistics': {
      const items = Array.isArray(p.items) ? (p.items as Props[]) : [];
      return wrap(
        <>
          {p.title ? (
            <h2 className="mb-5 text-[18px] font-semibold" style={{ color: 'var(--w3-fg)' }}>
              {String(p.title)}
            </h2>
          ) : null}
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {items.map((item, i) => (
              <div key={i}>
                <div
                  className="text-[26px] font-semibold tracking-tight"
                  style={{ color: 'var(--w3-brand)' }}
                >
                  {String(item.text ?? '')}
                </div>
                <div className="mt-1 text-[11px]" style={{ color: 'var(--w3-muted)' }}>
                  {String(item.title ?? '')}
                </div>
              </div>
            ))}
          </div>
        </>,
      );
    }

    default:
      return (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-[12px] text-slate-500">
          区块 {block.type} 已注册但前端渲染器暂无对应视图（不伪造内容）
        </div>
      );
  }
}

/** 单个区块：负责响应式隐藏、子节点合法性与包裹。 */
export function BlockView({ block, ctx }: { block: BlockNode; ctx: RenderContext }) {
  const eff = effectiveProps(block, ctx.device);
  if (eff.hidden) {
    if (ctx.mode !== 'edit') return null;
  }
  const content = eff.hidden ? (
    <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-center text-[11px] text-slate-400">
      该区块在当前设备（{ctx.device}）下隐藏
    </div>
  ) : (
    renderBlockInner(block, ctx)
  );

  const isContainer = CONTAINER_TYPES.has(block.type);
  const illegalChildren = !isContainer && (block.children?.length ?? 0) > 0;
  const position = positionSnapshot(block, ctx.device);

  return (
    <div
      style={{ order: eff.order ?? undefined, ...positionStyle(block, ctx.device) }}
      data-block-id={block.id}
      data-block-type={block.type}
      data-w3-position-enabled={position.enabled ? '1' : '0'}
      data-w3-position-x={String(position.x)}
      data-w3-position-y={String(position.y)}
    >
      {content}
      {illegalChildren ? (
        <div className="mx-4 my-2 rounded border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
          数据异常：{block.type} 不是容器类型，却包含子组件，已停止渲染子级
        </div>
      ) : null}
    </div>
  );
}

/** 页面级渲染入口：编辑器画布 / 预览 / 公开站共用。 */
export function SiteRenderer({
  blocks,
  ctx,
  className,
}: {
  blocks: BlockNode[];
  ctx: RenderContext;
  className?: string;
}) {
  /**
   * 发布态/预览态的页面根必须裁掉自由定位造成的越界像素。
   * 否则 x 为正的区块会把 document.scrollWidth 撑大，访客端出现整页横向滚动；
   * 编辑态仍保留可滚动画布，方便作者定位越界内容。
   */
  return (
    <div
      className={className}
      data-w3-device={ctx.device}
      data-w3-mode={ctx.mode}
      style={{ ...themeStyle(ctx.theme), ...(ctx.mode === 'edit' ? {} : { overflowX: 'clip' }) }}
    >
      {blocks.length === 0 ? (
        <div className="flex min-h-[320px] flex-col items-center justify-center gap-2 px-6 py-16 text-center">
          <div className="text-[13px] font-medium text-slate-500">这个页面还没有内容</div>
          <div className="text-[12px] text-slate-400">
            {ctx.mode === 'edit'
              ? '从左侧组件库拖入第一个区块，或使用模板快速开始'
              : '作者尚未发布内容'}
          </div>
        </div>
      ) : (
        blocks.map((block, i) => <BlockView key={block.id ?? `b${i}`} block={block} ctx={ctx} />)
      )}
    </div>
  );
}
