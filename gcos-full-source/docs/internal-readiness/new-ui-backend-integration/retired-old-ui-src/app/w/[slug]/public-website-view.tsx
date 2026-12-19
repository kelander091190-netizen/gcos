'use client';

/**
 * W2 — client renderer for a SERVER-fetched published website. All data comes
 * from the NestJS public read endpoint (published release only); this component
 * never fetches or fabricates content. One active page is rendered at a time,
 * with navigation links derived from the published page list.
 */
import { useMemo } from 'react';
import Link from 'next/link';
import {
  BlockRenderer,
  type RenderContext,
} from '../../../components/website-editor/block-renderer';
import type { Block } from '../../../lib/website-blocks';
import type { PublicWebsite } from '../../../lib/public-website-api';
import { buildPublicRenderContext } from '../../../lib/public-render-context';

export function PublicWebsiteView({
  site,
  slug,
  activeSlug,
}: {
  site: PublicWebsite;
  slug: string;
  /** When absent, the published home page is rendered. */
  activeSlug?: string;
}) {
  const activePage = useMemo(() => {
    if (activeSlug) return site.pages.find((p) => p.slug === activeSlug) ?? null;
    return site.pages.find((p) => p.is_home) ?? site.pages[0] ?? null;
  }, [site.pages, activeSlug]);

  const renderCtx: RenderContext | null = useMemo(
    () => (activePage ? buildPublicRenderContext(site, slug) : null),
    [activePage, site, slug],
  );

  if (!activePage || !renderCtx) {
    return (
      <main className="public-site public-state">
        <div className="public-state-card">
          <h1>页面暂不可用</h1>
          <p>该页面未发布或已被移除。</p>
          <Link href={`/w/${encodeURIComponent(slug)}`} className="btn btn-ghost btn-sm">
            返回网站首页
          </Link>
        </div>
      </main>
    );
  }

  const blocks: Block[] = Array.isArray(activePage.blocks) ? activePage.blocks : [];
  const settings = site.settings;

  return (
    <main className="public-site">
      {site.pages.length > 1 && (
        <nav
          className="public-nav"
          aria-label="网站页面导航"
          style={{ display: 'flex', gap: 16, flexWrap: 'wrap', padding: '12px 16px' }}
        >
          {site.pages.map((p) => {
            const href = p.is_home
              ? `/w/${encodeURIComponent(slug)}`
              : `/w/${encodeURIComponent(slug)}/${encodeURIComponent(p.slug)}`;
            const active = p.slug === activePage.slug;
            return (
              <Link
                key={p.slug}
                href={href}
                aria-current={active ? 'page' : undefined}
                style={{
                  fontWeight: active ? 700 : 400,
                  textDecoration: active ? 'underline' : 'none',
                }}
              >
                {p.title || p.slug}
              </Link>
            );
          })}
        </nav>
      )}
      <BlockRenderer
        blocks={blocks}
        theme={site.theme ?? {}}
        ctx={renderCtx}
        selectedId={null}
        onSelect={() => {}}
      />
      <footer className="public-site-foot">
        <span>{site.name}</span>
        {settings?.socialLinks?.length ? (
          <span style={{ display: 'inline-flex', gap: 12, flexWrap: 'wrap' }}>
            {settings.socialLinks.map((link, i) => {
              if (!/^(https:\/\/|\/(?!\/))/.test(link.url)) return null;
              return (
                <a
                  key={`${link.platform}-${i}`}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {link.label || link.platform}
                </a>
              );
            })}
          </span>
        ) : null}
        <span className="subtle">由 GCOS 提供技术支持</span>
      </footer>
    </main>
  );
}
