import { describe, expect, it } from 'vitest';
import { getSiteCopy, isSiteLocale, SITE_LOCALES } from './site-i18n';
import {
  getHelpSections,
  getInfoTitle,
  getLegalSections,
  isLegalDoc,
  LEGAL_DOCS,
} from './site-info-content';

describe('site i18n and information content', () => {
  it('provides complete landing copy for all five locales', () => {
    expect(SITE_LOCALES).toEqual(['zh', 'en', 'ja', 'ko', 'es']);
    for (const locale of SITE_LOCALES) {
      const copy = getSiteCopy(locale);
      expect(copy.title.length).toBeGreaterThan(3);
      expect(copy.subtitle.length).toBeGreaterThan(10);
      expect(copy.features).toHaveLength(4);
      expect(isSiteLocale(locale)).toBe(true);
      expect(getInfoTitle(locale, 'privacy')).toBeTruthy();
    }
  });

  it('provides localized legal and help sections for all five locales', () => {
    for (const locale of SITE_LOCALES) {
      for (const doc of LEGAL_DOCS) {
        expect(isLegalDoc(doc)).toBe(true);
        const sections = getLegalSections(locale, doc);
        expect(sections.length).toBeGreaterThan(1);
        for (const section of sections) {
          expect(section.heading.trim()).not.toBe('');
          expect(section.body.trim()).not.toBe('');
        }
      }
      for (const key of ['help', 'faq', 'contact'] as const) {
        const sections = getHelpSections(locale, key);
        expect(sections.length).toBeGreaterThan(1);
        for (const section of sections) {
          expect(section.heading.trim()).not.toBe('');
          expect(section.body.trim()).not.toBe('');
        }
      }
    }
  });
});
