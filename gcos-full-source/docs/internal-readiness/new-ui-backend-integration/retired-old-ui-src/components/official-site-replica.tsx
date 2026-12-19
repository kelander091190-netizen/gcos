'use client';

/**
 * GCOS official marketing site — faithful replica of the approved static
 * reference design (GCOS-Win11一键启动包/gcos/site/index.html).
 *
 * The original HTML/CSS/SVG artwork is preserved as an isolated template under
 * /public/official/. It is rendered inside a Shadow DOM so its generic class
 * names (.btn/.card/.tag) cannot leak into the authoritative console UI.
 * Only visual design and navigation are reused — no old business logic, data
 * layer, auth or fund rules are migrated.
 */
import { useEffect, useRef, useState } from 'react';

/** Legacy static href -> authoritative Next.js route. */
const ROUTE_MAP: Record<string, string> = {
  'index.html': '/',
  'index.html#solutions': '/#solutions',
  'index.html#compliance': '/#compliance',
  'pricing.html': '/zh/help',
  'about.html': '/zh/help',
  'insights.html': '/zh/help',
  'docs.html': '/zh/help',
  'login.html': '/login',
  'register.html': '/register',
  'article-brand-site.html': '/zh/help',
  'article-free-plan.html': '/zh/help',
  'article-settlement-path.html': '/zh/help',
  'legal/AGR-01': '/zh/legal/terms',
  'legal/AGR-02': '/zh/legal/privacy',
  'legal/AGR-03': '/zh/legal/terms',
  'legal/AGR-04': '/zh/legal/terms',
  'legal/AGR-05': '/zh/legal/terms',
  'legal/AGR-06': '/zh/legal/terms',
};

const STYLE_FILES = [
  '/official/style.css?v=1',
  '/official/v2.css?v=1',
  '/official/cms.css?v=1',
  '/official/site-static.css?v=1',
];

function rewriteLinks(root: DocumentFragment | HTMLElement) {
  root.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => {
    const raw = a.getAttribute('href') || '';
    if (ROUTE_MAP[raw]) {
      a.setAttribute('href', ROUTE_MAP[raw]);
      return;
    }
    if (/^(en|ja|ko|zh-TW)\/index\.html$/.test(raw)) {
      a.setAttribute('href', '/zh');
      return;
    }
    if (raw.startsWith('legal/')) {
      a.setAttribute('href', '/zh/legal/terms');
      return;
    }
    // legacy external/anchor links stay as-is
  });
  const mark = root.querySelector('[data-gcos-official-replica]');
  if (mark) mark.setAttribute('data-verified', 'visual-only');
}

export function OfficialSiteReplica() {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    const el = host.current;
    if (!el) return;
    const shadow = el.shadowRoot ?? el.attachShadow({ mode: 'open' });

    // Inject isolated styles (loaded as text so Shadow DOM can use them).
    Promise.all(STYLE_FILES.map((f) => fetch(f).then((r) => r.text())))
      .then((cssList) => {
        if (!alive) return;
        shadow.querySelectorAll('style[data-official-css]').forEach((s) => s.remove());
        cssList.forEach((css) => {
          const style = document.createElement('style');
          style.setAttribute('data-official-css', 'true');
          style.textContent = css;
          shadow.appendChild(style);
        });
        return fetch('/official/index.html');
      })
      .then((res) => {
        if (!alive || !res) return null;
        if (!res.ok) throw new Error('REPLICA_TEMPLATE_UNAVAILABLE');
        return res.text();
      })
      .then((html) => {
        if (!alive || !html) return;
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const site = doc.querySelector('.v2-site');
        if (!site) throw new Error('REPLICA_TEMPLATE_INVALID');
        shadow.querySelectorAll('[data-official-content]').forEach((n) => n.remove());
        const wrap = document.createElement('div');
        wrap.setAttribute('data-official-content', 'true');
        wrap.appendChild(site.cloneNode(true));
        rewriteLinks(wrap);
        shadow.appendChild(wrap);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  if (failed) {
    return (
      <main className="public-state">
        <div className="public-state-card">
          <h1>官网资源暂时不可用</h1>
          <p>请稍后重试，或使用多语言站点。</p>
          <a className="btn btn-primary" href="/zh">
            前往多语言站点
          </a>
        </div>
      </main>
    );
  }

  return <div ref={host} data-gcos-replica-host="true" />;
}
