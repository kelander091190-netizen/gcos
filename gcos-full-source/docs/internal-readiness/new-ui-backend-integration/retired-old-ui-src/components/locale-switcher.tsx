'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { SITE_LOCALES, type SiteLocale } from '../lib/site-i18n';

const HTML_LANG: Record<SiteLocale, string> = {
  zh: 'zh-CN',
  en: 'en',
  ja: 'ja',
  ko: 'ko',
  es: 'es',
};

function targetPath(pathname: string, locale: SiteLocale): string {
  if (pathname === '/' || !pathname.startsWith('/')) return `/${locale}`;
  const segments = pathname.split('/').filter(Boolean);
  if (SITE_LOCALES.includes(segments[0] as SiteLocale)) {
    return `/${locale}${segments.length > 1 ? `/${segments.slice(1).join('/')}` : ''}`;
  }
  return `/${locale}`;
}

export function LocaleSwitcher({ locale }: { readonly locale: SiteLocale }) {
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    document.documentElement.lang = HTML_LANG[locale];
  }, [locale]);

  return (
    <label className="locale-switcher" aria-label="Language">
      <span className="sr-only">Language</span>
      <select
        value={locale}
        onChange={(event) => router.push(targetPath(pathname, event.target.value as SiteLocale))}
      >
        {SITE_LOCALES.map((item) => (
          <option key={item} value={item}>
            {item.toUpperCase()}
          </option>
        ))}
      </select>
    </label>
  );
}
