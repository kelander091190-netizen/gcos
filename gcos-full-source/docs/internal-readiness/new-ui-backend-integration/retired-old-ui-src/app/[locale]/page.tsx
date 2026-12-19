import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MarketingSite } from '../../components/marketing-site';
import { getSiteCopy, isSiteLocale, SITE_LOCALES } from '../../lib/site-i18n';

export function generateStaticParams(): Array<{ locale: string }> {
  return SITE_LOCALES.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  if (!isSiteLocale(locale)) return {};
  const copy = getSiteCopy(locale);
  return { title: copy.title, description: copy.subtitle };
}

export default async function LocalizedHome({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isSiteLocale(locale)) notFound();
  return <MarketingSite locale={locale} />;
}
