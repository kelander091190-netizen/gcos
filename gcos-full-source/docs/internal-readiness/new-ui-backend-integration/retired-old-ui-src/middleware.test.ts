import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import { middleware } from './middleware';

function request(path: string, cookie?: string): NextRequest {
  return new NextRequest(
    `http://localhost:3000${path}`,
    cookie ? { headers: { cookie } } : undefined,
  );
}

describe('route-level UX middleware', () => {
  it('redirects a platform route without a platform session to /platform/login', () => {
    const res = middleware(request('/platform/notifications'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain(
      '/platform/login?next=%2Fplatform%2Fnotifications',
    );
  });

  it('allows a platform route with the dedicated platform cookie', () => {
    const res = middleware(request('/platform/notifications', 'gcos_platform_session=abc'));
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
  });

  it('never redirects /platform/login to itself', () => {
    expect(middleware(request('/platform/login')).status).toBe(200);
  });

  it('treats the platform root /platform as a platform route (P15 P0-A)', () => {
    const res = middleware(request('/platform'));
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('/platform/login?next=%2Fplatform');
    expect(middleware(request('/platform', 'gcos_platform_session=abc')).status).toBe(200);
  });

  it('keeps dashboard routes on the merchant session', () => {
    expect(middleware(request('/dashboard/orders')).status).toBe(307);
    expect(middleware(request('/dashboard/orders', 'gcos_session=abc')).status).toBe(200);
  });
});
