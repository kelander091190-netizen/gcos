import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SiteInfoPage } from '../../../components/site-info-page';
import { getHelpSections, getInfoIntro, getInfoTitle } from '../../../lib/site-info-content';
import { isSiteLocale, SITE_LOCALES } from '../../../lib/site-i18n';

export function generateStaticParams(): Array<{ locale: string }> {
  return SITE_LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  return isSiteLocale(locale) ? { title: `${getInfoTitle(locale, 'contact')} · GCOS` } : {};
}

export default async function ContactPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isSiteLocale(locale)) notFound();
  return (
    <SiteInfoPage
      locale={locale}
      title={getInfoTitle(locale, 'contact')}
      intro={getInfoIntro(locale)}
      sections={getHelpSections(locale, 'contact')}
    />
  );
}
