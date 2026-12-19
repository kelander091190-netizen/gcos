import { NextRequest, NextResponse } from 'next/server';

/**
 * Route-level UX guard: redirect浏览器 to the matching login when no session
 * cookie is present. This is NOT the security boundary — the NestJS SessionGuard
 * and PlatformGuard are. It only avoids flashing a page that the API rejects.
 */
export function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  // P15 P0-A fix: the platform root `/platform` has no trailing slash; treat
  // it as a platform route so a successful platform login is not bounced to
  // the merchant login by the UX-only middleware.
  const isPlatform = pathname === '/platform' || pathname.startsWith('/platform/');
  // The platform login itself must never redirect to itself.
  if (isPlatform && pathname === '/platform/login') return NextResponse.next();
  const cookieName = isPlatform ? 'gcos_platform_session' : 'gcos_session';
  const hasSession = Boolean(req.cookies.get(cookieName)?.value);
  if (!hasSession) {
    const url = new URL(isPlatform ? '/platform/login' : '/login', req.url);
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ['/dashboard/:path*', '/platform', '/platform/:path*'] };
