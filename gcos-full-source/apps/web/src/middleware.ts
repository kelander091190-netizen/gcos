import { NextResponse, type NextRequest } from "next/server";

/**
 * Phase31 鉴权跳转中间件。
 * 会话为 httpOnly Cookie（商户 gcos_session / 平台 gcos_platform_session）；
 * 前端只读 Cookie 是否存在，不做权限判断——权限一律由 API 服务端守卫裁决。
 * 显式演示模式（NEXT_PUBLIC_DEMO_MODE=true）下跳过跳转以保留演示入口。
 */
const MERCHANT_SESSION = "gcos_session";
const PLATFORM_SESSION = "gcos_platform_session";

export function middleware(req: NextRequest) {
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "true") return NextResponse.next();

  const { pathname, search } = req.nextUrl;
  /**
   * 登录入口必须豁免：matcher `/platform/:path*` 会把 `/platform/login` 也纳入匹配，
   * 若未豁免，未登录访问登录页会再次重定向到自己，造成 ERR_TOO_MANY_REDIRECTS。
   * 商户登录页 `/login` 当前不在 matcher 内，仍显式豁免以防未来扩展 matcher 时回归。
   */
  const isPlatformLogin = pathname === "/platform/login" || pathname.startsWith("/platform/login/");
  const isMerchantLogin = pathname === "/login" || pathname.startsWith("/login/");
  if (isPlatformLogin || isMerchantLogin) return NextResponse.next();

  const isPlatform = pathname === "/platform" || pathname.startsWith("/platform/");
  const isMerchant = pathname === "/dashboard" || pathname.startsWith("/dashboard/");
  if (!isPlatform && !isMerchant) return NextResponse.next();

  const cookie = req.cookies.get(isPlatform ? PLATFORM_SESSION : MERCHANT_SESSION)?.value;
  if (cookie) return NextResponse.next();

  const login = new URL(isPlatform ? "/platform/login" : "/login", req.url);
  login.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/dashboard/:path*", "/platform/:path*"],
};
