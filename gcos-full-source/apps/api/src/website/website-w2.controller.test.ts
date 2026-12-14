import 'reflect-metadata';
import { describe, it, expect, vi } from 'vitest';
import type { Request } from 'express';
import { WebsiteController } from './website.controller';
import type { WebsiteService } from './website.service';
import { THEME_PRESET_OPTIONS } from './site-settings';

/**
 * W2 controller unit tests (no DB): every W2 endpoint MUST take tenant/user
 * from the server-side SessionGuard context (req.auth), never from the URL,
 * body or query. This is the HTTP-boundary half of cross-tenant rejection.
 */
const AUTH = {
  userId: '01J00000000000000000000001',
  tenantId: '01J00000000000000000000002',
  role: 'OWNER',
  sessionId: '01J00000000000000000000003',
};
const SITE = '01J00000000000000000000010';
const PAGE = '01J00000000000000000000011';
const FORGED = '01J00000000000000000000999';

function req(): Request {
  return { auth: AUTH, requestId: 'req-w2' } as unknown as Request;
}

function makeController() {
  const service = {
    renamePage: vi.fn(async () => ({})),
    deletePage: vi.fn(async () => ({})),
    reorderPages: vi.fn(async () => []),
    setHomePage: vi.fn(async () => ({})),
    getSettings: vi.fn(async () => ({})),
    updateSettings: vi.fn(async () => ({})),
    exportTemplate: vi.fn(async () => ({})),
    importTemplate: vi.fn(async () => ({})),
  } as unknown as WebsiteService;
  return { controller: new WebsiteController(service), service };
}

describe('W2 WebsiteController — server-derived tenant on every new route', () => {
  it('rename / delete / setHome use req.auth only', async () => {
    const { controller, service } = makeController();
    await controller.renamePage(PAGE, { title: '新标题' }, req());
    await controller.deletePage(PAGE, req());
    await controller.setHomePage(PAGE, req());
    expect(service.renamePage).toHaveBeenCalledWith(AUTH.userId, AUTH.tenantId, PAGE, {
      title: '新标题',
    });
    expect(service.deletePage).toHaveBeenCalledWith(AUTH.userId, AUTH.tenantId, PAGE);
    expect(service.setHomePage).toHaveBeenCalledWith(AUTH.userId, AUTH.tenantId, PAGE);
  });

  it('reorder passes the explicit id list and ignores any forged tenant field', async () => {
    const { controller, service } = makeController();
    const dto = { pageIds: [PAGE], tenant_id: FORGED } as never;
    await controller.reorderPages(SITE, dto, req());
    expect(service.reorderPages).toHaveBeenCalledWith(AUTH.userId, AUTH.tenantId, SITE, dto);
    const args = (service.reorderPages as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(args[1]).toBe(AUTH.tenantId);
    expect(args[1]).not.toBe(FORGED);
  });

  it('settings GET/PATCH and template export/import are tenant-scoped', async () => {
    const { controller, service } = makeController();
    const settingsDto = { seoTitle: '标题', tenant_id: FORGED } as never;
    const importDto = { template: { version: 1 }, tenant_id: FORGED } as never;
    await controller.getSettings(SITE, req());
    await controller.updateSettings(SITE, settingsDto, req());
    await controller.exportTemplate(SITE, req());
    await controller.importTemplate(SITE, importDto, req());
    expect(service.getSettings).toHaveBeenCalledWith(AUTH.userId, AUTH.tenantId, SITE);
    expect(service.updateSettings).toHaveBeenCalledWith(
      AUTH.userId,
      AUTH.tenantId,
      SITE,
      settingsDto,
    );
    expect(service.exportTemplate).toHaveBeenCalledWith(AUTH.userId, AUTH.tenantId, SITE);
    expect(service.importTemplate).toHaveBeenCalledWith(
      AUTH.userId,
      AUTH.tenantId,
      SITE,
      importDto,
    );
  });

  it('theme presets come from the backend safe-token list', async () => {
    const { controller } = makeController();
    const res = await controller.themePresets(req());
    expect(res.data).toBe(THEME_PRESET_OPTIONS);
    for (const preset of THEME_PRESET_OPTIONS) {
      expect(preset.tokens.brand).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
});
