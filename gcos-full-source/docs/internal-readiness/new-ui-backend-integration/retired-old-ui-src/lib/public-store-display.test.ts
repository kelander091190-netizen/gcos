import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { safePublicImageUrl } from './public-store-display';

describe('public storefront display safety', () => {
  it('renders only real https or site-relative references', () => {
    expect(safePublicImageUrl('https://cdn.example.com/logo.png')).toBe(
      'https://cdn.example.com/logo.png',
    );
    expect(safePublicImageUrl('/uploads/logo.png')).toBe('/uploads/logo.png');
  });

  it('rejects unsafe, fabricated or missing references', () => {
    for (const ref of [
      null,
      undefined,
      '',
      'javascript:alert(1)',
      'data:image/png;base64,AA',
      '//evil.example.com/x',
      'http://insecure.example.com/x',
      'objects/private/key',
    ]) {
      expect(safePublicImageUrl(ref)).toBeNull();
    }
  });
});

describe('public storefront static-claim / cover bindings', () => {
  const storePage = readFileSync(resolve(process.cwd(), 'src/app/s/[slug]/page.tsx'), 'utf8');
  const detailPage = readFileSync(
    resolve(process.cwd(), 'src/app/s/[slug]/products/[id]/page.tsx'),
    'utf8',
  );

  it('uses the real store logo field instead of a hardcoded cover', () => {
    expect(storePage).toContain('store.logo_ref');
    expect(storePage).toContain('safePublicImageUrl');
    expect(storePage).toContain('店铺暂无标识');
    expect(storePage).toContain('暂无封面');
  });

  it('has no static success claim and keeps a neutral detail empty state', () => {
    for (const source of [storePage, detailPage]) {
      expect(source).not.toContain('数据已同步');
      expect(source).not.toContain('均来自生产 API');
    }
    expect(detailPage).toContain('商品暂无封面图');
  });
});
