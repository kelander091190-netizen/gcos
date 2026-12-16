import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

import {
  DELIVERY_ATTEMPT_STATUSES,
  OUTBOX_STATUSES,
  REASON_MAX_LENGTH,
  canReplay,
  outboxRowFields,
  readDeliveryAttempts,
  readOutboxHealthSignals,
  validateReason,
} from '@/lib/ops-outbox-view';
import {
  PLATFORM_PERMISSION_BITS,
  hasPermission,
  isPermissionDenied,
  normalizePlatformIdentity,
} from '@/lib/platform-permissions';
import {
  TRACKING_MESSAGES,
  SAFE_DESTINATION_PATTERN,
  buildTrackingView,
  destinationLabel,
  isSafeDestination,
  isValidTrackingSlug,
  pickDestination,
} from '@/lib/public-tracking';
import { config as middlewareConfig } from '@/middleware';
import {
  PLATFORM_MEDIA_ENDPOINTS,
  PLATFORM_MEDIA_PERMISSION,
  PLATFORM_MEDIA_SECTIONS,
  cellText,
  envelopeFlag,
  moneyCellText,
  parsePlatformMediaEnvelope,
} from '@/lib/platform-media';

const root = resolve(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('Phase I — 平台权限位与拒绝态', () => {
  it('使用新权限位常量，不复用 0026 旧位', () => {
    expect(PLATFORM_PERMISSION_BITS.OUTBOX_READ).toBe('platform:ops:outbox:read');
    expect(PLATFORM_PERMISSION_BITS.OUTBOX_MANAGE).toBe('platform:ops:outbox:manage');
    expect(PLATFORM_PERMISSION_BITS.SLA_READ).toBe('platform:ops:sla:read');
    expect(PLATFORM_PERMISSION_BITS.SLA_MANAGE).toBe('platform:ops:sla:manage');
    expect(PLATFORM_PERMISSION_BITS.MEDIA_READ).toBe('platform:ops:media:read');
  });

  it('身份响应缺 permissions 时 fail-closed', () => {
    expect(normalizePlatformIdentity({ user_id: 'u1', role: 'PLATFORM_OWNER' })).toBeNull();
    expect(normalizePlatformIdentity({ permissions: 'platform:ops:outbox:read' })).toBeNull();
    expect(normalizePlatformIdentity(null)).toBeNull();
    const ok = normalizePlatformIdentity({
      user_id: 'u1',
      role: 'PLATFORM_SUPPORT',
      permissions: ['platform:ops:outbox:read'],
    });
    expect(ok?.permissions).toEqual(['platform:ops:outbox:read']);
  });

  it('身份不可用时一律视为无权限', () => {
    expect(hasPermission(null, PLATFORM_PERMISSION_BITS.OUTBOX_MANAGE)).toBe(false);
    const identity = normalizePlatformIdentity({ permissions: ['platform:ops:outbox:read'] });
    expect(hasPermission(identity, PLATFORM_PERMISSION_BITS.OUTBOX_READ)).toBe(true);
    expect(hasPermission(identity, PLATFORM_PERMISSION_BITS.OUTBOX_MANAGE)).toBe(false);
  });

  it('403/401 与平台守卫语义码识别为拒绝态，5xx 与业务码不算', () => {
    const denied = (code: string) => isPermissionDenied({ error: { code, message: '', request_id: 'r', retryable: false } });
    expect(denied('HTTP_403')).toBe(true);
    expect(denied('HTTP_401')).toBe(true);
    expect(denied('PLATFORM_FORBIDDEN')).toBe(true);
    expect(denied('PLATFORM_UNAUTHENTICATED')).toBe(true);
    expect(denied('HTTP_500')).toBe(false);
    expect(denied('OPS_OUTBOX_NOT_FOUND')).toBe(false);
  });

  it('Outbox 与 SLA 页面接入权限位并在非平台身份时渲染拒绝态', () => {
    const outbox = read('app/platform/(console)/outbox/page.tsx');
    const sla = read('components/platform/SlaAutomation.tsx');
    for (const page of [outbox, sla]) {
      expect(page).toContain('usePlatformPermissions');
      expect(page).toContain('PermissionDeniedState');
      expect(page).toContain('missingPermissionHint');
    }
    expect(outbox).toContain('PLATFORM_PERMISSION_BITS.OUTBOX_MANAGE');
    expect(sla).toContain('PLATFORM_PERMISSION_BITS.SLA_MANAGE');
  });
});

describe('Phase I — Outbox 重放必须带 reason', () => {
  const page = read('app/platform/(console)/outbox/page.tsx');

  it('reason 校验：空/过短/过长一律拒绝', () => {
    expect(validateReason('')).toBeTruthy();
    expect(validateReason('   ')).toBeTruthy();
    expect(validateReason('ab')).toBeTruthy();
    expect(validateReason('x'.repeat(REASON_MAX_LENGTH + 1))).toBeTruthy();
    expect(validateReason('死信因渠道限流，人工重放')).toBeNull();
  });

  it('重放请求体携带 reason，且提交前先校验', () => {
    expect(page).toContain('validateReason(reason)');
    expect(page).toContain('/replay');
    expect(page).toContain('reason: reason.trim()');
  });

  it('状态筛选只使用服务端白名单，避免 ValidationPipe 400', () => {
    expect([...OUTBOX_STATUSES]).toEqual(['PENDING', 'SENT', 'DEAD_LETTER']);
    expect(page).toContain('OUTBOX_STATUSES');
    expect(page).not.toContain('"PROCESSING"');
    expect(page).not.toContain('"FAILED"');
  });

  it('只有死信允许重放', () => {
    expect(canReplay('DEAD_LETTER')).toBe(true);
    expect(canReplay('PENDING')).toBe(false);
    expect(canReplay('SENT')).toBe(false);
    expect(canReplay(undefined)).toBe(false);
  });

  it('投递尝试记录：服务端未返回时不得伪造为空或「无失败」', () => {
    const missing = readDeliveryAttempts({ id: 'o1', status: 'DEAD_LETTER' });
    expect(missing.available).toBe(false);
    expect(missing.rows).toEqual([]);

    const present = readDeliveryAttempts({
      delivery_attempts: [
        {
          id: 'a1',
          status: 'FENCED',
          idempotency_key: 'idem-1',
          generation: 3,
          external_ref: 'ext-9',
          created_at: '2026-01-01T00:00:00.000Z',
          error: 'fenced by newer generation',
        },
        { id: 'a2', status: 'UNKNOWN' },
      ],
    });
    expect(present.available).toBe(true);
    expect(present.rows[0]).toMatchObject({
      id: 'a1',
      status: 'FENCED',
      idempotencyKey: 'idem-1',
      generation: '3',
      externalRef: 'ext-9',
    });
    expect(present.rows[1].status).toBe('UNKNOWN');
    expect([...DELIVERY_ATTEMPT_STATUSES]).toContain('FENCED');
    expect(page).toContain('readDeliveryAttempts');
  });

  it('health 指标缺失项如实显示「服务端未返回」，不补 0', () => {
    const signals = readOutboxHealthSignals({
      backlog: { dead_letter: 4 },
      metrics: { runs: 10 },
    });
    const byKey = Object.fromEntries(signals.map((s) => [s.key, s]));
    expect(byKey.dead_letter.available).toBe(true);
    expect(byKey.dead_letter.value).toBe('4');
    expect(byKey.expired_leases.available).toBe(false);
    expect(byKey.expired_leases.value).toBe('服务端未返回');
    expect(byKey.fenced_rejections.available).toBe(false);
    expect(byKey.audit_failures.available).toBe(false);
    expect(page).toContain('readOutboxHealthSignals');
  });

  it('列表字段兼容 camelCase，缺失显示为 —', () => {
    const fields = outboxRowFields({ id: 'o1', type: 'ORDER_PAID', status: 'SENT', attempts: 2, createdAt: 'x' });
    expect(fields).toMatchObject({ id: 'o1', type: 'ORDER_PAID', status: 'SENT', attempts: '2', createdAt: 'x' });
    expect(outboxRowFields({}).id).toBe('—');
  });
});

describe('Phase I — 平台 Media 只读监控（真实跨租户只读路由）', () => {
  const page = read('app/platform/(console)/media/page.tsx');

  it('改为真实调用 8 条只读 GET，不再有占位/待后端文案', () => {
    expect(page).toContain('platformGet');
    expect(page).toContain('PLATFORM_MEDIA_ENDPOINTS');
    expect(page).not.toContain('BLOCKED_BACKEND_ROUTES');
    expect(page).not.toContain('等待后端');
    expect(page).not.toContain('平台 Media 监控路由尚未落地');
    // 只读：不得出现任何写请求
    expect(page).not.toContain('platformRequest(');
    expect(page).not.toContain('mediaRequest(');
    expect(read('config/navigation.ts')).not.toContain('待后端');
  });

  it('8 条端点与后端 platform-media.controller.ts 的 @Get 路径逐条一致', () => {
    expect({ ...PLATFORM_MEDIA_ENDPOINTS }).toEqual({
      overview: '/platform/media/overview',
      channels: '/platform/media/channels',
      assets: '/platform/media/assets',
      distributions: '/platform/media/distributions',
      analytics: '/platform/media/analytics',
      growth: '/platform/media/growth',
      leads: '/platform/media/leads',
      attribution: '/platform/media/attribution',
    });
    const controller = readFileSync(resolve(root, '../../api/src/media/platform-media.controller.ts'), 'utf8');
    for (const sub of Object.keys(PLATFORM_MEDIA_ENDPOINTS)) {
      expect(controller).toContain(`@Get('${sub}')`);
    }
    expect(controller).toContain("@Controller('platform/media')");
    expect(controller).toContain("const PLATFORM_MEDIA_PERMISSION = 'platform:ops:media:read';");
    expect(controller).toContain('@RequirePlatform(PLATFORM_MEDIA_PERMISSION)');
    // 只读控制器：不存在任何写路由
    expect(controller).not.toContain('@Post(');
    expect(controller).not.toContain('@Patch(');
    expect(controller).not.toContain('@Put(');
    expect(controller).not.toContain('@Delete(');
    expect(PLATFORM_MEDIA_PERMISSION).toBe('platform:ops:media:read');
  });

  it('列定义覆盖 controller SELECT 的关键字段，字段缺失显示「服务端未返回」', () => {
    const columns = new Map(PLATFORM_MEDIA_SECTIONS.map((s) => [s.subdomain, s.columns.map((c) => c.key)]));
    expect(columns.get('overview')).toEqual(
      expect.arrayContaining(['tenant_id', 'channels', 'connected_channels', 'in_flight', 'reconciliation_required', 'dead_letter']),
    );
    expect(columns.get('channels')).toEqual(expect.arrayContaining(['provider_code', 'status', 'last_health_check_at']));
    expect(columns.get('distributions')).toEqual(
      expect.arrayContaining(['attempt_count', 'max_attempts', 'generation', 'reconciliation_required', 'error_code']),
    );
    expect(columns.get('analytics')).toEqual(expect.arrayContaining(['mock_events', 'deduplicated_events']));
    expect(columns.get('growth')).toEqual(expect.arrayContaining(['leads', 'converted', 'attributed_orders']));
    expect(columns.get('leads')).toEqual(expect.arrayContaining(['consented', 'expired', 'anonymized']));
    expect(columns.get('attribution')).toEqual(expect.arrayContaining(['model', 'orders', 'attributed_revenue_minor', 'currency']));
    // 不得展示 Lead 联系人等敏感字段
    for (const forbidden of ['contact_email', 'contact_phone', 'contact_name', 'raw_payload']) {
      expect(page).not.toContain(forbidden);
    }

    expect(cellText({ a: 1 }, 'a')).toBe('1');
    expect(cellText({ a: null }, 'a')).toBe('null');
    expect(cellText({ a: 0 }, 'a')).toBe('0');
    expect(cellText({}, 'a')).toBe('服务端未返回');
    expect(cellText({ a: undefined }, 'a')).toBe('服务端未返回');
  });

  it('信封解析 fail-closed：items 缺失/非数组即视为契约不符，空数组才是 not_implemented', () => {
    expect(parsePlatformMediaEnvelope({ subdomain: 'x' })).toBeNull();
    expect(parsePlatformMediaEnvelope({ items: 'nope' })).toBeNull();
    expect(parsePlatformMediaEnvelope({ items: [1, 2] })).toBeNull();
    expect(parsePlatformMediaEnvelope(null)).toBeNull();

    const empty = parsePlatformMediaEnvelope({
      subdomain: 'analytics',
      read_only: true,
      cross_tenant: true,
      tenant_scoped: true,
      items: [],
      not_implemented: true,
    });
    expect(empty).not.toBeNull();
    expect(empty?.items).toEqual([]);
    expect(empty?.notImplemented).toBe(true);
    expect(empty?.readOnly).toBe(true);

    const filled = parsePlatformMediaEnvelope({
      subdomain: 'channels',
      read_only: false,
      cross_tenant: true,
      tenant_scoped: true,
      items: [{ tenant_id: 't1', id: 'c1', status: 'CONNECTED' }],
    });
    expect(filled?.items).toHaveLength(1);
    expect(filled?.notImplemented).toBe(false);
    expect(filled?.readOnly).toBe(false);
    expect(filled?.tenantScoped).toBe(true);
  });

  it('信封标记缺失时不假设 true；金额只用 presentMoney 按显式币种呈现', () => {
    expect(envelopeFlag(true)).toBe('是');
    expect(envelopeFlag(false)).toBe('否');
    expect(envelopeFlag(null)).toBe('服务端未返回');
    expect(envelopeFlag(undefined)).toBe('服务端未返回');

    // bigint 列以字符串返回也可安全展示
    expect(moneyCellText({ attributed_revenue_minor: '1999', currency: 'CNY' }, 'attributed_revenue_minor')).toContain('19.99');
    // JPY 无小数位：不固定除以 100
    expect(moneyCellText({ attributed_revenue_minor: 1999, currency: 'JPY' }, 'attributed_revenue_minor')).toContain('1,999');
    expect(moneyCellText({ currency: 'CNY' }, 'attributed_revenue_minor')).toBe('服务端未返回');
    expect(moneyCellText({ attributed_revenue_minor: 1999 }, 'attributed_revenue_minor')).toContain('CURRENCY_MISSING');
    expect(moneyCellText({ attributed_revenue_minor: '99999999999999999999', currency: 'CNY' }, 'attributed_revenue_minor')).toContain('金额不可用');
  });

  it('非平台身份与 403 均显示拒绝态，不降级为空列表', () => {
    expect(page).toContain('PermissionDeniedState');
    expect(page).toContain('isPermissionDenied');
    expect(page).toContain('usePlatformPermissions');
    expect(page).toContain('PLATFORM_MEDIA_PERMISSION');
    expect(read('config/navigation.ts')).toContain('href: "/platform/media"');
  });
});

describe('Phase I — 匿名公开追踪页 /t/[slug]', () => {
  const page = read('app/t/[slug]/page.tsx');

  it('slug 校验：非法 slug 不触发后端请求（与后端 TRACKING_SLUG_RE 一致：10 位小写 base36）', () => {
    expect(isValidTrackingSlug('abc123xyz0')).toBe(true);
    expect(isValidTrackingSlug('abc123XYZ0')).toBe(false);
    expect(isValidTrackingSlug('ab')).toBe(false);
    expect(isValidTrackingSlug('../etc/passwd')).toBe(false);
    expect(isValidTrackingSlug('a b')).toBe(false);
  });

  it('跳转目标只接受站点相对路径：拒绝任何 scheme（含 http/https）、// 开头、.. 穿越与控制字符', () => {
    expect(isSafeDestination('/products/1')).toBe(true);
    expect(isSafeDestination('/s/acme/products/ID_1~x')).toBe(true);
    // 收紧后：绝对地址（含 http/https）一律拒绝，与后端 DESTINATION_PATH_RE 一致
    expect(isSafeDestination('https://example.com/x')).toBe(false);
    expect(isSafeDestination('http://example.com/x')).toBe(false);
    expect(isSafeDestination('//example.com/x')).toBe(false);
    expect(isSafeDestination('javascript:alert(1)')).toBe(false);
    expect(isSafeDestination('data:text/html,<script>')).toBe(false);
    expect(isSafeDestination('/a/../b')).toBe(false);
    expect(isSafeDestination('/p/1?utm_source=x')).toBe(false);
    expect(isSafeDestination('/p/1#frag')).toBe(false);
    expect(isSafeDestination('/中文')).toBe(false);
    expect(isSafeDestination('/a\\b')).toBe(false);
    expect(isSafeDestination('/p/1\u0000')).toBe(false);
    expect(isSafeDestination('')).toBe(false);
    expect(isSafeDestination(null)).toBe(false);
  });

  it('只提取跳转目标，不读取内部标识字段', () => {
    expect(pickDestination({ destination_path: '/p/1', id: 'x', tenant_id: 't' })).toBe('/p/1');
    expect(pickDestination({ destination_path: '/s/acme/products/1' })).toBe('/s/acme/products/1');
    expect(pickDestination({ id: 'x', tenant_id: 't' })).toBeNull();
    expect(pickDestination(null)).toBeNull();
  });

  it('不存在 / 停用 / 过期统一为同一友好文案，5xx 才是暂时不可用', () => {
    const notFound = buildTrackingView({ ok: false, status: 404 });
    const gone = buildTrackingView({ ok: false, status: 410 });
    const forbidden = buildTrackingView({ ok: false, status: 403 });
    expect(notFound.message).toBe(TRACKING_MESSAGES.not_found);
    expect(gone.message).toBe(notFound.message);
    expect(forbidden.message).toBe(notFound.message);
    expect(buildTrackingView({ ok: false, status: 500 }).kind).toBe('unavailable');
    expect(buildTrackingView({ ok: false, status: 0 }).kind).toBe('unavailable');
    // 后端限流 429 不是「不存在」，归为暂时不可用
    expect(buildTrackingView({ ok: false, status: 429 }).kind).toBe('unavailable');
    expect(buildTrackingView({ ok: false, status: 429 }).message).toBe(TRACKING_MESSAGES.unavailable);
  });

  it('200 但目标缺失或不安全（绝对地址 / 协议相对 / 穿越）时 fail-closed，不渲染按钮', () => {
    const missing = buildTrackingView({ ok: true, payload: { id: 'x' } });
    expect(missing.kind).toBe('not_found');
    expect(missing.destination).toBeNull();
    expect(missing.message).toBe(TRACKING_MESSAGES.missing_destination);

    for (const unsafe of [
      'https://evil.example.com/phish',
      'http://evil.example.com',
      '//evil.example.com',
      'javascript:alert(1)',
      '/a/../admin',
    ]) {
      const view = buildTrackingView({ ok: true, payload: { destination_path: unsafe } });
      expect(view.kind).toBe('not_found');
      expect(view.destination).toBeNull();
      expect(view.label).toBeNull();
      expect(view.message).toBe(TRACKING_MESSAGES.missing_destination);
    }

    const ready = buildTrackingView({ ok: true, payload: { destination_path: '/s/acme/products/1' } });
    expect(ready.kind).toBe('ready');
    expect(ready.destination).toBe('/s/acme/products/1');
    expect(ready.label).toBe('/s/acme/products/1');
  });

  it('按钮标签只展示相对路径，不合法目标不给标签', () => {
    expect(destinationLabel('/products/1')).toBe('/products/1');
    // `#` 与 `?` 不在后端允许字符集内 → fail-closed，不给标签
    expect(destinationLabel('/products/1#frag')).toBe('');
    expect(destinationLabel('/products/1?utm_source=x')).toBe('');
    expect(destinationLabel('https://shop.example.com/a?token=secret')).toBe('');
    expect(destinationLabel('javascript:alert(1)')).toBe('');
  });

  it('页面为匿名服务端渲染：不带凭据、不引入后台 UI bundle、不新开外部窗口', () => {
    expect(page).toContain('cache: "no-store"');
    expect(page).not.toContain('credentials');
    expect(page).not.toContain('localStorage');
    expect(page).not.toContain('sessionStorage');
    expect(page).not.toContain('components/media/MediaKit');
    expect(page).not.toContain('components/layout/PageHeader');
    expect(page).not.toContain('platformGet');
    expect(page).not.toContain('_blank');
    expect(page).toContain('rel="noopener noreferrer nofollow"');
    expect(page).toContain('index: false');
  });

  it('前端目标正则与后端 SAFE_DESTINATION_PATH_RE 逐字符一致（防前后端口径漂移）', () => {
    // 后端 0062 起把该正则收敛到 media.logic.ts，dto 以 SAFE_DESTINATION_PATH_RE 引用
    const logic = readFileSync(resolve(root, '../../api/src/media/media.logic.ts'), 'utf8');
    const dto = readFileSync(resolve(root, '../../api/src/media/media.dto.ts'), 'utf8');
    const match = logic.match(/export const SAFE_DESTINATION_PATH_RE = (\/.*\/);/);
    expect(match).not.toBeNull();
    expect(match?.[1]).toBe(String(SAFE_DESTINATION_PATTERN));
    expect(logic).toContain('export const SAFE_DESTINATION_MAX_LENGTH = 300;');
    expect(dto).toContain('const DESTINATION_PATH_RE = SAFE_DESTINATION_PATH_RE;');
    expect(dto).toContain('const TRACKING_SLUG_RE = /^[0-9a-z]{10}$/;');
    // 长度上限镜像：超过 300 字符一律 fail-closed
    expect(isSafeDestination(`/${'a'.repeat(299)}`)).toBe(true);
    expect(isSafeDestination(`/${'a'.repeat(300)}`)).toBe(false);
  });

  it('页面不输出租户 / 订单 / Lead 等敏感字段', () => {
    for (const forbidden of ['tenant_id', 'tenantId', 'orderNo', 'order_no', 'lead_id', 'principalId']) {
      expect(page).not.toContain(forbidden);
    }
  });

  it('匿名路径不被鉴权中间件拦截', () => {
    expect(middlewareConfig.matcher).not.toContain('/t/:path*');
    expect(middlewareConfig.matcher).toEqual(['/dashboard/:path*', '/platform/:path*']);
  });
});
