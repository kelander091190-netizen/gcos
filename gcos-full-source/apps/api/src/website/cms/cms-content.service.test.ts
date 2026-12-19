import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import { PLATFORM_PERMISSION } from '../../platform/platform.guard';
import { CmsContentService } from './cms-content.service';
import { PlatformCmsController } from './cms.controller';

describe('CMS-001/002/003 internal content capability', () => {
  it('publishes drafts and keeps anonymous reads to PUBLISHED only', () => {
    const cms = new CmsContentService();
    const draft = cms.upsertDraft({
      key: 'announcement',
      locale: 'en-US',
      title: 'Internal note',
      body: 'Internal simulation only',
    });
    expect(draft.status).toBe('DRAFT');
    expect(cms.resolve('announcement', 'en-US').locale).toBe('zh-CN'); // fallback, not the draft
    cms.publish('announcement', 'en-US');
    expect(cms.resolve('announcement', 'en-US')).toMatchObject({
      title: 'Internal note',
      fallbackUsed: false,
    });
    expect(() => cms.resolve('unknown-key', 'en-US')).toThrow();
  });

  it('falls back by base language then default locale', () => {
    const cms = new CmsContentService();
    const resolved = cms.resolve('maintenance', 'zh-TW');
    expect(resolved.locale).toBe('zh-CN');
    expect(resolved.fallbackUsed).toBe(true);
    expect(cms.maintenance('en-US').locale).toBe('zh-CN');
    expect(cms.announcements('en-US').key).toBe('announcement');
  });

  it('cms management uses frozen platform bits', () => {
    const reflector = new Reflector();
    expect(reflector.get(PLATFORM_PERMISSION, PlatformCmsController.prototype.entries)).toBe(
      'platform:dashboard:read',
    );
    expect(reflector.get(PLATFORM_PERMISSION, PlatformCmsController.prototype.upsert)).toBe(
      'platform:role:manage',
    );
  });
});
