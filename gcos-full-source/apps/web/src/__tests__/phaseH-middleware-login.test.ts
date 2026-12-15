import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware, config } from '@/middleware';

const ORIGINAL_DEMO = process.env.NEXT_PUBLIC_DEMO_MODE;

beforeEach(() => {
  // 确保测试走真实鉴权跳转分支，而不是演示模式短路。
  process.env.NEXT_PUBLIC_DEMO_MODE = 'false';
});

afterEach(() => {
  if (ORIGINAL_DEMO === undefined) delete process.env.NEXT_PUBLIC_DEMO_MODE;
  else process.env.NEXT_PUBLIC_DEMO_MODE = ORIGINAL_DEMO;
});

function req(url: string): NextRequest {
  return new NextRequest(new URL(url, 'http://localhost:3000'));
}

describe('Phase H — 登录入口豁免，消除重定向死循环', () => {
  it('未登录访问 /platform/login 不重定向自身', () => {
    const res = middleware(req('/platform/login'));
    expect(res.status).not.toBe(307);
    expect(res.headers.get('location')).toBeNull();
    expect(res.headers.get('x-middleware-next')).toBe('1');
  });

  it('未登录访问 /platform/login 子路径同样不重定向', () => {
    const res = middleware(req('/platform/login/reset'));
    expect(res.headers.get('location')).toBeNull();
  });

  it('未登录访问 /platform/ops/tasks 仍跳 /platform/login?next=...', () => {
    const res = middleware(req('/platform/ops/tasks?state=OPEN'));
    expect(res.status).toBe(307);
    const location = res.headers.get('location') ?? '';
    expect(location).toContain('/platform/login?');
    const next = new URL(location, 'http://localhost:3000').searchParams.get('next');
    expect(next).toBe('/platform/ops/tasks?state=OPEN');
  });

  it('商户后台未登录仍跳 /login，登录入口自身豁免', () => {
    const dashboard = middleware(req('/dashboard/orders'));
    expect(dashboard.status).toBe(307);
    expect(new URL(dashboard.headers.get('location') ?? '', 'http://localhost:3000').pathname).toBe('/login');

    const login = middleware(req('/login'));
    expect(login.headers.get('location')).toBeNull();
  });

  it('已有平台会话时任务中心直接放行', () => {
    const request = req('/platform/ops/tasks');
    request.cookies.set('gcos_platform_session', 'session-value');
    const res = middleware(request);
    expect(res.headers.get('location')).toBeNull();
  });

  it('matcher 仍覆盖平台与商户工作区', () => {
    expect(config.matcher).toContain('/platform/:path*');
    expect(config.matcher).toContain('/dashboard/:path*');
  });
});
