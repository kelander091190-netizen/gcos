'use client';

/**
 * GCOS Website Builder W1-B — REAL block renderer.
 * This is the single source of visual truth: the editor preview uses it, and
 * W1-C's public page will reuse it. It does not invent data — product details
 * come from the real product map, images from an authorized temporary preview
 * URL resolver. Invalid references are skipped with a subtle marker.
 */
import { Fragment } from 'react';
import type { Block } from '../../lib/website-blocks';
import type { ThemeTokens } from '../../lib/website-api';
import { themeToCssVars } from '../../lib/website-theme';

export interface RenderProduct {
  id: string;
  name: string;
  amount_minor: number;
  pricing_currency: string;
  status: string;
  cover_file_id: string | null;
}

export interface RenderContext {
  /** Server-resolved public store slug; undefined means no purchase link. */
  storeSlug?: string;
  products: Map<string, RenderProduct>;
  /** fileId -> authorized temporary preview URL. Never a raw MinIO object key. */
  imageUrl: (fileId: string) => string | undefined;
  /** fileId -> validity; invalid images are skipped, not shown with fake data. */
  fileValid: (fileId: string) => boolean;
}

function formatMoney(minor: number, currency: string): string {
  try {
    return new Intl.NumberFormat('zh-CN', { style: 'currency', currency }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency}`;
  }
}

function alignStyle(align: unknown): React.CSSProperties {
  return {
    textAlign: align === 'center' || align === 'right' ? (align as 'center' | 'right') : 'left',
  };
}

/** Empty state for blocks without valid data. No demo or placeholder data. */
function EmptyBlock({ label }: { label: string }): React.ReactElement {
  return <div className="wb-block-empty">{label}</div>;
}

/**
 * Phase 17 P17-D: make `props.responsive` actually participate in layout.
 * The editor persists safe preset tokens per breakpoint (desktop/tablet/mobile):
 *   columns (1-4), align (left|center|right), visible (bool), order, width, spacing.
 * We translate ONLY whitelisted values into CSS custom properties. React escapes
 * inline style values and the server registry already rejects unsafe token keys,
 * so no raw CSS/URL can reach the DOM. The breakpoint media queries in
 * globals.css map these variables to real layout at each viewport.
 */
const RESPONSIVE_BREAKPOINTS = ['desktop', 'tablet', 'mobile'] as const;
type ResponsiveKey = 'columns' | 'align' | 'visible' | 'order' | 'width' | 'spacing';

function responsiveVars(props: Record<string, unknown>): React.CSSProperties {
  const raw = props.responsive;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const cfg = raw as Record<string, unknown>;
  const vars: Record<string, string | number> = {};
  const allowedColumns = new Set([1, 2, 3, 4]);
  const allowedAlign = new Set(['left', 'center', 'right']);
  for (const bp of RESPONSIVE_BREAKPOINTS) {
    const bucket = cfg[bp];
    if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) continue;
    const t = bucket as Record<string, unknown>;
    for (const key of [
      'columns',
      'align',
      'visible',
      'order',
      'width',
      'spacing',
    ] as ResponsiveKey[]) {
      if (!(key in t)) continue;
      const v = t[key];
      let cssValue: string | number | undefined;
      if (key === 'columns' && typeof v === 'number' && allowedColumns.has(v)) cssValue = v;
      else if (key === 'align' && typeof v === 'string' && allowedAlign.has(v)) cssValue = v;
      else if (key === 'visible' && typeof v === 'boolean') cssValue = v ? '1' : '0';
      else if (
        key === 'order' &&
        typeof v === 'number' &&
        Number.isInteger(v) &&
        v >= -10 &&
        v <= 10
      )
        cssValue = v;
      else if (
        (key === 'width' || key === 'spacing') &&
        typeof v === 'string' &&
        /^\d{1,3}(px|%|rem)$/.test(v)
      )
        cssValue = v;
      if (cssValue !== undefined) vars[`--wb-${key}-${bp}`] = cssValue;
    }
  }
  return vars as React.CSSProperties;
}

/** Emit explicit classes for column counts so CSS need not string-match styles. */
function responsiveColumnClasses(props: Record<string, unknown>): string {
  const raw = props.responsive;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '';
  const cfg = raw as Record<string, unknown>;
  const out: string[] = [];
  for (const bp of RESPONSIVE_BREAKPOINTS) {
    const bucket = cfg[bp];
    if (!bucket || typeof bucket !== 'object') continue;
    const cols = (bucket as Record<string, unknown>).columns;
    if (typeof cols === 'number' && [1, 2, 3, 4].includes(cols)) {
      out.push(`wb-cols-${bp}-${cols}`);
    }
  }
  return out.join(' ');
}

/**
 * Phase 18 P18-B: bounded free-position tokens. The backend accepts only
 * numeric x/y in [-100,100] per breakpoint; the renderer turns them into CSS
 * custom properties and breakpoint classes. No raw style string is accepted.
 */
function positionVars(props: Record<string, unknown>): React.CSSProperties {
  const raw = props.position;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const vars: Record<string, string> = {};
  for (const bp of RESPONSIVE_BREAKPOINTS) {
    const bucket = (raw as Record<string, unknown>)[bp];
    if (!bucket || typeof bucket !== 'object' || Array.isArray(bucket)) continue;
    const cfg = bucket as Record<string, unknown>;
    for (const axis of ['x', 'y'] as const) {
      const v = cfg[axis];
      if (typeof v === 'number' && Number.isFinite(v) && v >= -100 && v <= 100) {
        vars[`--wb-pos-${axis}-${bp}`] = `${v}px`;
      }
    }
  }
  return vars as React.CSSProperties;
}

function positionClasses(props: Record<string, unknown>): string {
  const raw = props.position;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '';
  const out: string[] = ['wb-positioned'];
  for (const bp of RESPONSIVE_BREAKPOINTS) {
    const bucket = (raw as Record<string, unknown>)[bp];
    if (bucket && typeof bucket === 'object' && !Array.isArray(bucket)) {
      const enabled = (bucket as Record<string, unknown>).enabled === true;
      if (enabled) out.push(`wb-pos-on-${bp}`);
    }
  }
  return out.join(' ');
}

function productById(ctx: RenderContext, id: unknown): RenderProduct | undefined {
  if (typeof id !== 'string') return undefined;
  const p = ctx.products.get(id);
  return p && p.status === 'active' ? p : undefined;
}

function ProductCard({
  p,
  ctx,
  compact,
}: {
  p: RenderProduct;
  ctx: RenderContext;
  compact?: boolean;
}) {
  const img = p.cover_file_id ? ctx.imageUrl(p.cover_file_id) : undefined;
  return (
    <div className={`wb-product-card ${compact ? 'compact' : ''}`}>
      {img && <img className="wb-product-img" src={img} alt={p.name} />}
      <div className="wb-product-meta">
        <span className="wb-product-name">{p.name}</span>
        <span className="wb-product-price">{formatMoney(p.amount_minor, p.pricing_currency)}</span>
      </div>
      {ctx.storeSlug ? (
        <a
          className="wb-btn wb-buy-entry"
          href={`/checkout/${encodeURIComponent(ctx.storeSlug)}/${encodeURIComponent(p.id)}`}
        >
          购买
        </a>
      ) : null}
    </div>
  );
}

/** Resolve image props that may be a single id or an array of ids. */
function imageIds(props: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const key of ['fileId', 'brandFileId', 'imageFileId']) {
    const v = props[key];
    if (typeof v === 'string' && v) out.push(v);
  }
  const arr = props.fileIds;
  if (Array.isArray(arr)) for (const v of arr) if (typeof v === 'string' && v) out.push(v);
  return out;
}

export function BlockNodeRenderer(
  block: Block,
  ctx: RenderContext,
  selectedId: string | null,
  onSelect: (id: string, additive?: boolean) => void,
  selectedIds: readonly string[] = [],
) {
  const props = block.props ?? {};
  const selected = block.id != null && block.id === selectedId;
  const multiSelected = block.id != null && selectedIds.includes(block.id);
  // Phase 17 P17-D: responsive tokens become real CSS variables consumed by
  // the breakpoint rules in globals.css. The class marks the block so the CSS
  // can apply grid/align/visibility without touching the single renderer core.
  const rv = responsiveVars(props);
  const hasResponsive = Object.keys(rv).length > 0;
  const pv = positionVars(props);
  const positionClass = positionClasses(props);
  // Visibility classes are derived from whitelisted booleans so CSS never has to
  // string-match serialized style values (which may contain spaces).
  const respCfg =
    props.responsive && typeof props.responsive === 'object' && !Array.isArray(props.responsive)
      ? (props.responsive as Record<string, unknown>)
      : {};
  const hideFor = (bp: 'desktop' | 'tablet' | 'mobile') => {
    const b = respCfg[bp];
    return !!b && typeof b === 'object' && (b as Record<string, unknown>).visible === false;
  };
  const visibilityClass = [
    hideFor('desktop') ? 'wb-hide-desktop' : '',
    hideFor('tablet') ? 'wb-hide-tablet' : '',
    hideFor('mobile') ? 'wb-hide-mobile' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const wrapper = (children: React.ReactNode) => (
    <div
      key={block.id ?? undefined}
      className={`wb-block ${selected ? 'selected' : ''} ${multiSelected ? 'multi-selected' : ''} ${hasResponsive ? 'wb-responsive' : ''} ${positionClass} ${visibilityClass} ${responsiveColumnClasses(props)}`}
      data-block-id={block.id ?? ''}
      style={{ ...rv, ...pv }}
      // Phase 17 P17-D: keyboard-reachable block selection (canvas a11y).
      tabIndex={block.id ? 0 : undefined}
      role={block.id ? 'button' : undefined}
      aria-label={block.id ? `区块 ${block.type}` : undefined}
      aria-pressed={block.id ? selected : undefined}
      onClick={(e) => {
        e.stopPropagation();
        if (block.id) onSelect(block.id);
      }}
      onKeyDown={(e) => {
        if (!block.id) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          onSelect(block.id, e.shiftKey);
          return;
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const nodes = Array.from(
            document.querySelectorAll<HTMLElement>('.wb-canvas-site [data-block-id]'),
          );
          const index = nodes.indexOf(e.currentTarget as HTMLElement);
          const next = nodes[index + (e.key === 'ArrowDown' ? 1 : -1)];
          if (next) {
            e.preventDefault();
            e.stopPropagation();
            next.focus();
            if (e.shiftKey && block.id) onSelect(next.dataset.blockId ?? '', true);
          }
        }
      }}
    >
      {children}
    </div>
  );
  const text = typeof props.text === 'string' ? props.text : '';
  const title = typeof props.title === 'string' ? props.title : '';
  const subtitle = typeof props.subtitle === 'string' ? props.subtitle : '';
  const href = typeof props.href === 'string' ? props.href : '#';
  const label = typeof props.label === 'string' ? props.label : '按钮';

  switch (block.type) {
    case 'header': {
      const brandImg =
        typeof props.brandFileId === 'string' ? ctx.imageUrl(props.brandFileId) : undefined;
      return wrapper(
        <header className="wb-header" style={alignStyle(props.align ?? 'left')}>
          {brandImg && <img className="wb-logo" src={brandImg} alt="" />}
          <strong>{title || '品牌名称'}</strong>
        </header>,
      );
    }
    case 'footer':
      return wrapper(
        <footer className="wb-footer" style={alignStyle(props.align)}>
          {text || '© 2026 保留所有权利'}
        </footer>,
      );
    case 'hero': {
      const img =
        typeof props.imageFileId === 'string' ? ctx.imageUrl(props.imageFileId) : undefined;
      const validImg = typeof props.imageFileId === 'string' && ctx.fileValid(props.imageFileId);
      return wrapper(
        <section className={`wb-hero layout-${props.layout ?? 'centered'}`}>
          <h1>{title || '主标题'}</h1>
          {subtitle && <p className="wb-hero-sub">{subtitle}</p>}
          {validImg && img && <img className="wb-hero-img" src={img} alt="" />}
          <a className="wb-btn" href={href}>
            {label}
          </a>
        </section>,
      );
    }
    case 'text':
      return wrapper(
        <p
          className="wb-text"
          style={{
            ...alignStyle(props.align),
            ...(typeof props.color === 'string' ? { color: props.color } : {}),
          }}
        >
          {text || '文本内容'}
        </p>,
      );
    case 'image': {
      const ids = imageIds(props);
      const id = ids[0];
      const url = id ? ctx.imageUrl(id) : undefined;
      const ok = id ? ctx.fileValid(id) : false;
      return wrapper(
        <div
          className="wb-image-wrap"
          style={{ width: typeof props.width === 'string' ? props.width : '100%' }}
        >
          {ok && url ? (
            <img
              className="wb-image"
              src={url}
              alt={typeof props.alt === 'string' ? props.alt : ''}
            />
          ) : (
            <div className="wb-image-placeholder">图片待选择或引用失效</div>
          )}
        </div>,
      );
    }
    case 'button':
      return wrapper(
        <div className="wb-button-wrap" style={alignStyle(props.align)}>
          <a className={`wb-btn style-${props.style ?? 'solid'}`} href={href}>
            {label}
          </a>
        </div>,
      );
    case 'divider':
      return wrapper(
        <hr
          className={`wb-divider style-${props.style ?? 'solid'}`}
          style={{ margin: typeof props.spacing === 'string' ? `${props.spacing} 0` : undefined }}
        />,
      );
    case 'container':
      return wrapper(
        <div
          className="wb-container"
          style={{
            width: typeof props.width === 'string' ? props.width : '100%',
            background: typeof props.background === 'string' ? props.background : undefined,
            padding: typeof props.padding === 'string' ? props.padding : undefined,
          }}
        >
          {(block.children ?? []).map((c, i) => (
            <Fragment key={c.id ?? i}>
              {BlockNodeRenderer(c, ctx, selectedId, onSelect, selectedIds)}
            </Fragment>
          ))}
        </div>,
      );
    case 'product_list': {
      const ids = Array.isArray(props.productIds) ? (props.productIds as unknown[]) : [];
      const products = ids
        .map((id) => productById(ctx, id))
        .filter((p): p is RenderProduct => Boolean(p));
      const count = Number(props.count) || products.length;
      const shown = products.slice(0, count);
      return wrapper(
        <section className="wb-product-list">
          {typeof props.category === 'string' && props.category && (
            <h3 className="wb-section-title">{props.category}</h3>
          )}
          {shown.length > 0 ? (
            <div className={`wb-product-grid layout-${props.layout ?? 'grid'}`}>
              {shown.map((p) => (
                <ProductCard key={p.id} p={p} ctx={ctx} />
              ))}
            </div>
          ) : (
            <EmptyBlock label="暂无有效商品，请在右侧选择真实商品" />
          )}
        </section>,
      );
    }
    case 'product_card': {
      const p = productById(ctx, props.productId);
      return wrapper(
        <section className="wb-product-card-wrap">
          {p ? (
            <ProductCard p={p} ctx={ctx} compact={props.layout === 'compact'} />
          ) : (
            <EmptyBlock label="暂无有效商品，请在右侧选择真实商品" />
          )}
        </section>,
      );
    }
    case 'service_list': {
      const ids = Array.isArray(props.productIds) ? (props.productIds as unknown[]) : [];
      const products = ids
        .map((id) => productById(ctx, id))
        .filter((p): p is RenderProduct => Boolean(p));
      return wrapper(
        <section className="wb-service-list">
          {typeof props.category === 'string' && props.category && (
            <h3 className="wb-section-title">{props.category}</h3>
          )}
          {products.length > 0 ? (
            <ul>
              {products.map((p) => (
                <li key={p.id}>
                  {p.name} · {formatMoney(p.amount_minor, p.pricing_currency)}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyBlock label="暂无关联服务或商品" />
          )}
        </section>,
      );
    }
    case 'portfolio_gallery': {
      const ids = Array.isArray(props.fileIds) ? (props.fileIds as unknown[]) : [];
      const imgs = ids
        .filter((id): id is string => typeof id === 'string' && ctx.fileValid(id))
        .map((id) => ({ id, url: ctx.imageUrl(id) }))
        .filter((x) => Boolean(x.url));
      return wrapper(
        <section className={`wb-gallery layout-${props.layout ?? 'grid'}`}>
          {imgs.length > 0 ? (
            imgs.map((x) => <img key={x.id} className="wb-gallery-img" src={x.url} alt="" />)
          ) : (
            <EmptyBlock label="暂无有效作品图片" />
          )}
        </section>,
      );
    }
    case 'social_links': {
      const links = Array.isArray(props.links)
        ? (props.links as Array<Record<string, unknown>>)
        : [];
      return wrapper(
        <div className="wb-social">
          {links.length > 0 ? (
            links.map((l, i) => (
              <a key={i} className="wb-social-link" href={typeof l.url === 'string' ? l.url : '#'}>
                {typeof l.label === 'string'
                  ? l.label
                  : typeof l.platform === 'string'
                    ? l.platform
                    : '链接'}
              </a>
            ))
          ) : (
            <span className="wb-block-empty">暂无社交链接</span>
          )}
        </div>,
      );
    }
    case 'faq': {
      const items = Array.isArray(props.items)
        ? (props.items as Array<Record<string, unknown>>)
        : [];
      return wrapper(
        <section className="wb-faq">
          {items.length > 0 ? (
            items.map((it, i) => (
              <details key={i} className="wb-faq-item">
                <summary>{typeof it.q === 'string' ? it.q : '问题'}</summary>
                <p>{typeof it.a === 'string' ? it.a : ''}</p>
              </details>
            ))
          ) : (
            <EmptyBlock label="暂无问答" />
          )}
        </section>,
      );
    }
    case 'contact':
      return wrapper(
        <section className="wb-contact" style={alignStyle(props.align)}>
          {typeof props.email === 'string' && props.email && <p>邮箱：{props.email}</p>}
          {typeof props.phone === 'string' && props.phone && <p>电话：{props.phone}</p>}
        </section>,
      );
    case 'announcement':
      return wrapper(
        <div className={`wb-announcement style-${props.style ?? 'info'}`}>
          <span>{text || '公告内容'}</span>
          <a href={href}>{label === '按钮' ? '了解更多' : label} →</a>
        </div>,
      );
    /* ---- W3 product catalogue (P15 P0-C): same registry, same renderer ---- */
    case 'section': {
      const heading = typeof props.title === 'string' && props.title ? props.title : '';
      return wrapper(
        <section className="wb-w3-section">
          {heading && <h2 className="wb-section-title">{heading}</h2>}
          {(block.children ?? []).map((c, i) => (
            <Fragment key={c.id ?? i}>
              {BlockNodeRenderer(c, ctx, selectedId, onSelect, selectedIds)}
            </Fragment>
          ))}
        </section>,
      );
    }
    case 'grid':
    case 'columns': {
      const count = Number(props.columns);
      const cols = Number.isInteger(count) && count >= 1 && count <= 12 ? count : 2;
      return wrapper(
        <div
          className="wb-w3-grid"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {(block.children ?? []).map((c, i) => (
            <Fragment key={c.id ?? i}>
              {BlockNodeRenderer(c, ctx, selectedId, onSelect, selectedIds)}
            </Fragment>
          ))}
        </div>,
      );
    }
    case 'spacer':
      return wrapper(<div className="wb-w3-spacer" aria-hidden="true" />);
    case 'heading':
      return wrapper(
        <h2 className="wb-w3-heading" style={alignStyle(props.align)}>
          {title || '标题'}
        </h2>,
      );
    case 'rich_text':
      // Rich text is plain validated text only; no HTML injection is possible.
      return wrapper(
        <div className="wb-w3-text" style={alignStyle(props.align)}>
          {text || '正文内容'}
        </div>,
      );
    case 'image_gallery':
    case 'portfolio_grid':
    case 'project_showcase':
    case 'artwork_gallery': {
      const ids = Array.isArray(props.fileIds) ? (props.fileIds as unknown[]) : [];
      const imgs = ids
        .filter((id): id is string => typeof id === 'string' && ctx.fileValid(id))
        .map((id) => ({ id, url: ctx.imageUrl(id) }))
        .filter((x) => Boolean(x.url));
      return wrapper(
        <section className="wb-gallery">
          {imgs.length ? (
            imgs.map((x) => <img key={x.id} className="wb-gallery-img" src={x.url} alt="" />)
          ) : (
            <EmptyBlock label="暂无有效图片" />
          )}
        </section>,
      );
    }
    case 'video': {
      const url = typeof props.href === 'string' ? props.href : '';
      return wrapper(
        <div className="wb-w3-video">
          <strong>{title || '视频'}</strong>
          {url ? (
            <a className="wb-btn" href={url}>
              播放 / 查看
            </a>
          ) : (
            <div className="wb-block-empty">暂无视频链接</div>
          )}
        </div>,
      );
    }
    case 'icon':
      return wrapper(
        <div className="wb-w3-icon" style={alignStyle(props.align)}>
          {label || '图标'}
        </div>,
      );
    case 'badge':
      return wrapper(
        <span className={`wb-w3-badge style-${props.style ?? 'info'}`}>{label || '标签'}</span>,
      );
    case 'quote':
      return wrapper(
        <blockquote className="wb-w3-quote">
          <p>{text || '引文内容'}</p>
          {typeof props.caption === 'string' && props.caption && <cite>{props.caption}</cite>}
        </blockquote>,
      );
    case 'accordion':
    case 'tabs': {
      const items = Array.isArray(props.items)
        ? (props.items as Array<Record<string, unknown>>)
        : [];
      return wrapper(
        <div className={block.type === 'tabs' ? 'wb-w3-tabs' : 'wb-faq'}>
          {items.length ? (
            items.map((it, i) => (
              <details key={i} className="wb-faq-item">
                <summary>
                  {typeof it.title === 'string'
                    ? it.title
                    : typeof it.q === 'string'
                      ? it.q
                      : '条目'}
                </summary>
                <p>
                  {typeof it.text === 'string' ? it.text : typeof it.a === 'string' ? it.a : ''}
                </p>
              </details>
            ))
          ) : (
            <EmptyBlock label="暂无条目" />
          )}
        </div>,
      );
    }
    case 'product_card_w3':
    case 'product_detail':
    case 'price_display':
    case 'purchase_button':
    case 'product_category':
    case 'checkout_entry':
    case 'order_information': {
      const p = productById(ctx, props.productId);
      return wrapper(
        <section className="wb-product-card-wrap">
          {p ? (
            <ProductCard p={p} ctx={ctx} />
          ) : (
            <EmptyBlock label="商品数据不可用（不展示虚构价格）" />
          )}
        </section>,
      );
    }
    case 'product_grid': {
      const ids = Array.isArray(props.productIds) ? (props.productIds as unknown[]) : [];
      const products = ids
        .map((id) => productById(ctx, id))
        .filter((p): p is RenderProduct => Boolean(p));
      const count = Number(props.count);
      const shown = Number.isInteger(count) && count > 0 ? products.slice(0, count) : products;
      return wrapper(
        <section className="wb-product-list">
          {typeof props.title === 'string' && props.title && (
            <h3 className="wb-section-title">{props.title}</h3>
          )}
          {shown.length ? (
            <div className="wb-product-grid">
              {shown.map((p) => (
                <ProductCard key={p.id} p={p} ctx={ctx} />
              ))}
            </div>
          ) : (
            <EmptyBlock label="暂无有效商品，请在右侧选择真实商品" />
          )}
        </section>,
      );
    }
    case 'service_card':
    case 'service_package':
    case 'commission_information':
    case 'service_introduction':
    case 'creator_profile': {
      const p = productById(ctx, props.productId);
      return wrapper(
        <section className="wb-service-list">
          {typeof props.title === 'string' && props.title && (
            <h3 className="wb-section-title">{props.title}</h3>
          )}
          {typeof props.text === 'string' && props.text && <p>{props.text}</p>}
          {p && (
            <p>
              {p.name} · {formatMoney(p.amount_minor, p.pricing_currency)}
            </p>
          )}
          {!p && !props.text && <EmptyBlock label="服务数据不可用" />}
        </section>,
      );
    }
    case 'breadcrumb':
    case 'menu':
    case 'navbar': {
      const links = Array.isArray(props.links)
        ? (props.links as Array<Record<string, unknown>>)
        : [];
      return wrapper(
        <nav className="wb-social" aria-label="区块导航">
          {links.length ? (
            links.map((l, i) => (
              <a
                key={i}
                className="wb-social-link"
                href={
                  typeof l.url === 'string' && /^(https:\/\/|\/(?!\/))/.test(l.url) ? l.url : '/'
                }
              >
                {typeof l.label === 'string' ? l.label : '链接'}
              </a>
            ))
          ) : (
            <span className="wb-block-empty">暂无链接</span>
          )}
        </nav>,
      );
    }
    case 'testimonials':
    case 'feature_grid':
    case 'statistics':
    case 'pricing_table': {
      const items = Array.isArray(props.items)
        ? (props.items as Array<Record<string, unknown>>)
        : [];
      return wrapper(
        <section className="wb-w3-cards">
          {typeof props.title === 'string' && props.title && (
            <h3 className="wb-section-title">{props.title}</h3>
          )}
          {items.length ? (
            items.map((it, i) => (
              <div className="wb-w3-card" key={i}>
                <strong>{typeof it.title === 'string' ? it.title : '条目'}</strong>
                {typeof it.text === 'string' && it.text && <span>{it.text}</span>}
              </div>
            ))
          ) : (
            <EmptyBlock label="暂无条目" />
          )}
        </section>,
      );
    }
    case 'call_to_action':
    case 'announcement_banner': {
      const ctaHref =
        typeof props.href === 'string' && /^(https:\/\/|\/(?!\/))/.test(props.href)
          ? props.href
          : '/';
      return wrapper(
        <div className="wb-announcement">
          <strong>{title || text || '行动号召'}</strong>
          <a className="wb-btn" href={ctaHref}>
            {label || '了解更多'}
          </a>
        </div>,
      );
    }
    case 'logo_wall': {
      const ids = Array.isArray(props.fileIds) ? (props.fileIds as unknown[]) : [];
      const imgs = ids.filter((id): id is string => typeof id === 'string' && ctx.fileValid(id));
      return wrapper(
        <div className="wb-w3-logo-wall">
          {imgs.length ? (
            imgs.map((id) => <img key={id} src={ctx.imageUrl(id)} alt="" />)
          ) : (
            <span className="wb-block-empty">暂无 Logo</span>
          )}
        </div>,
      );
    }
    default:
      return wrapper(<div className="wb-block-empty">未知区块类型</div>);
  }
}

export function BlockRenderer({
  blocks,
  theme,
  ctx,
  selectedId,
  onSelect,
  selectedIds = [],
}: {
  blocks: Block[];
  theme: ThemeTokens;
  ctx: RenderContext;
  selectedId: string | null;
  onSelect: (id: string, additive?: boolean) => void;
  selectedIds?: readonly string[];
}) {
  return (
    <div className="wb-canvas-site" style={themeToCssVars(theme)} onClick={() => onSelect('')}>
      {blocks.length === 0 ? (
        <div className="wb-canvas-empty">
          <div className="wb-canvas-empty-icon">＋</div>
          <strong>这是一个空白页面</strong>
          <span>从左侧区块库添加内容，开始搭建你的网站</span>
        </div>
      ) : (
        blocks.map((b, i) => (
          <Fragment key={b.id ?? i}>
            {BlockNodeRenderer(b, ctx, selectedId, onSelect, selectedIds)}
          </Fragment>
        ))
      )}
    </div>
  );
}
