import Link from 'next/link';
import { IconLogo } from './icons';
import { LocaleSwitcher } from './locale-switcher';
import { ThemeToggle } from './theme-toggle';
import type { SiteLocale } from '../lib/site-i18n';

export function SiteInfoPage({
  locale,
  title,
  intro,
  sections,
}: {
  readonly locale: SiteLocale;
  readonly title: string;
  readonly intro: string;
  readonly sections: ReadonlyArray<{ readonly heading: string; readonly body: string }>;
}) {
  return (
    <main className="auth-page marketing-page">
      <div className="marketing-topbar">
        <div className="auth-logo">
          <span className="mark">
            <IconLogo size={20} />
          </span>
          GCOS
        </div>
        <div className="marketing-top-actions">
          <LocaleSwitcher locale={locale} />
          <ThemeToggle />
        </div>
      </div>

      <article className="site-info-content">
        <p className="subtle">
          <Link href={`/${locale}`}>← GCOS</Link> · <Link href={`/${locale}/help`}>Help</Link> ·{' '}
          <Link href={`/${locale}/contact`}>Contact</Link>
        </p>
        <h1>{title}</h1>
        <p className="lead">{intro}</p>
        {sections.map((section) => (
          <section key={section.heading}>
            <h2>{section.heading}</h2>
            <p>{section.body}</p>
          </section>
        ))}
      </article>
    </main>
  );
}
