import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SiteInfoPage } from '../../../../components/site-info-page';
import {
  getInfoIntro,
  getInfoTitle,
  getLegalSections,
  isLegalDoc,
  LEGAL_DOCS,
} from '../../../../lib/site-info-content';
import { isSiteLocale, SITE_LOCALES } from '../../../../lib/site-i18n';

export function generateStaticParams(): Array<{ locale: string; doc: string }> {
  return SITE_LOCALES.flatMap((locale) => LEGAL_DOCS.map((doc) => ({ locale, doc })));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; doc: string }>;
}): Promise<Metadata> {
  const { locale, doc } = await params;
  if (!isSiteLocale(locale) || !isLegalDoc(doc)) return {};
  return { title: `${getInfoTitle(locale, doc)} · GCOS` };
}

export default async function LegalPage({
  params,
}: {
  params: Promise<{ locale: string; doc: string }>;
}) {
  const { locale, doc } = await params;
  if (!isSiteLocale(locale) || !isLegalDoc(doc)) notFound();

  return (
    <SiteInfoPage
      locale={locale}
      title={getInfoTitle(locale, doc)}
      intro={getInfoIntro(locale)}
      sections={getLegalSections(locale, doc)}
    />
  );
}
