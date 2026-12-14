"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ShieldCheck, ArrowRight, AlertCircle, Loader2, LockKeyhole } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { apiPost, API_PATHS, DEMO_MODE } from "@/lib/api-client";
import { describeError } from "@/lib/errors";

/**
 * 平台后台登录（契约：POST /platform/auth/login）。
 * 平台身份与商户身份隔离：平台会话不继承商户 Cookie，且高风险操作需 step-up。
 */
export default function PlatformLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mfa, setMfa] = useState("");
  const [needMfa, setNeedMfa] = useState(false);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [err, setErr] = useState<{ code: string; message: string; requestId: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("loading");
    setErr(null);

    const res = await apiPost<{ mfaRequired?: boolean }>(API_PATHS.platform.platform_auth_login_post, {
      email,
      password,
      ...(needMfa ? { mfaCode: mfa } : {}),
    });

    if (res.ok) {
      router.push("/platform");
      return;
    }

    if (res.error.code === "MFA_STEP_UP_REQUIRED" || res.error.code === "MFA_ENROLLMENT_REQUIRED") {
      setNeedMfa(true);
      setState("idle");
      setErr({
        code: res.error.code,
        message: describeError(res.error.code).message,
        requestId: res.error.request_id,
      });
      return;
    }

    setErr({
      code: res.error.code,
      message: describeError(res.error.code, res.error.message).message,
      requestId: res.error.request_id,
    });
    setState("error");
  }

  return (
    <div className="flex min-h-screen flex-col bg-ink">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-32 top-0 h-[420px] w-[420px] rounded-full bg-brand-700/25 blur-3xl" />
        <div className="absolute right-0 bottom-0 h-[380px] w-[380px] rounded-full bg-brand-500/15 blur-3xl" />
      </div>

      <header className="relative flex h-16 items-center px-6 lg:px-10">
        <Link href="/" className="flex items-center gap-2.5">
          <Logo size={30} />
        </Link>
        <span className="ml-3 rounded-md border border-white/15 px-2 py-0.5 text-[10px] font-medium text-white/60">
          Operations
        </span>
      </header>

      <main className="relative flex flex-1 items-center justify-center px-5 py-14">
        <div className="w-full max-w-sm">
          <div className="mb-7 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5">
              <ShieldCheck className="h-6 w-6 text-brand-300" />
            </span>
            <h1 className="mt-4 text-xl font-semibold text-white">平台后台登录</h1>
            <p className="mt-1.5 text-[12px] text-white/45">仅限授权运营人员。所有操作留痕并纳入审计。</p>
          </div>

          <form onSubmit={submit} className="rounded-2xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur">
            <div className="space-y-4">
              <div>
                <label htmlFor="p-email" className="mb-1.5 block text-[11px] font-medium text-white/60">
                  平台账号
                </label>
                <input
                  id="p-email"
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ops@gcos.example"
                  className="h-10 w-full rounded-lg border border-white/10 bg-white/5 px-3 text-[13px] text-white placeholder:text-white/25 outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-500/25"
                />
              </div>
              <div>
                <label htmlFor="p-pass" className="mb-1.5 block text-[11px] font-medium text-white/60">
                  密码
                </label>
                <input
                  id="p-pass"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-10 w-full rounded-lg border border-white/10 bg-white/5 px-3 text-[13px] text-white outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-500/25"
                />
              </div>

              {needMfa && (
                <div className="animate-fade-in">
                  <label htmlFor="p-mfa" className="mb-1.5 block text-[11px] font-medium text-white/60">
                    二次验证码
                  </label>
                  <input
                    id="p-mfa"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={mfa}
                    onChange={(e) => setMfa(e.target.value)}
                    placeholder="6 位验证码"
                    className="h-10 w-full rounded-lg border border-brand-400/40 bg-white/5 px-3 text-[13px] tracking-[0.3em] text-white placeholder:tracking-normal placeholder:text-white/25 outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-500/25"
                  />
                </div>
              )}

              {err && (
                <div className="rounded-lg border border-red-400/25 bg-red-500/10 p-3">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-300" />
                    <div className="text-[11px] leading-5 text-red-200">
                      <div>{err.message}</div>
                      <div className="mt-1 font-mono text-[10px] text-red-300/70">
                        {err.code} · {err.requestId}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={state === "loading"}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-sm font-semibold text-white transition hover:bg-brand-500 disabled:opacity-60"
              >
                {state === "loading" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> 验证中
                  </>
                ) : (
                  <>
                    {needMfa ? "完成验证" : "登录平台"} <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>

            <div className="mt-4 flex items-center justify-center gap-1.5 text-[10px] text-white/30">
              <LockKeyhole className="h-3 w-3" /> 平台会话与商户会话相互隔离
            </div>
          </form>

          {DEMO_MODE && (
            <p className="mt-5 rounded-lg border border-amber-400/20 bg-amber-400/10 p-3 text-[10.5px] leading-5 text-amber-200/80">
              演示构型：未配置后端时登录将返回真实连接失败，不做任何模拟放行。
            </p>
          )}

          <p className="mt-6 text-center text-[11px] text-white/35">
            商户请使用{" "}
            <Link href="/login" className="text-brand-300 hover:underline">
              商户登录入口
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
