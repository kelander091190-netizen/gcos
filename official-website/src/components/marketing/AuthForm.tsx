"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, AlertCircle, Loader2, CheckCircle2 } from "lucide-react";
import { apiPost, DEMO_MODE, API_PATHS } from "@/lib/api-client";
import { describeError } from "@/lib/errors";

type Mode = "login" | "register";

const COPY: Record<Mode, { title: string; sub: string; cta: string; endpoint: string }> = {
  login: {
    title: "登录 GCOS",
    sub: "进入你的商户后台，管理店铺、订单与结算。",
    cta: "登录",
    endpoint: API_PATHS.auth.auth_login_post,
  },
  register: {
    title: "创建商户账户",
    sub: "提交后进入 GCOS 审核流程，通过后方可上线经营。",
    cta: "创建账户",
    endpoint: API_PATHS.auth.auth_register_post,
  },
};

export function AuthForm({ mode }: { mode: Mode }) {
  const router = useRouter();
  const copy = COPY[mode];
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [merchantName, setMerchantName] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "ok" | "error">("idle");
  const [error, setError] = useState<{ code: string; message: string; requestId: string } | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setState("loading");
    setError(null);

    const payload =
      mode === "register" ? { email, password, merchantName } : { email, password };

    const res = await apiPost<{ user?: { email: string } }>(copy.endpoint, payload);

    if (res.ok) {
      setState("ok");
      router.push("/dashboard");
      return;
    }

    const meta = describeError(res.error.code, res.error.message);
    setError({ code: res.error.code, message: meta.message, requestId: res.error.request_id });
    setState("error");
  }

  return (
    <div className="mx-auto w-full max-w-md">
      <div className="rounded-2xl border border-surface-line bg-white p-7 shadow-card sm:p-8">
        <h1 className="text-2xl font-bold tracking-tight text-ink">{copy.title}</h1>
        <p className="mt-2 text-[13px] leading-6 text-slate-500">{copy.sub}</p>

        <form className="mt-7 space-y-4" onSubmit={onSubmit}>
          <div>
            <label htmlFor="email" className="mb-1.5 block text-xs font-medium text-slate-700">
              工作邮箱
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@studio.com"
              className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm text-ink outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
            />
          </div>

          {mode === "register" && (
            <div>
              <label htmlFor="merchant" className="mb-1.5 block text-xs font-medium text-slate-700">
                商户名称
              </label>
              <input
                id="merchant"
                required
                minLength={1}
                maxLength={120}
                value={merchantName}
                onChange={(e) => setMerchantName(e.target.value)}
                placeholder="Studio Koto"
                className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm text-ink outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              />
            </div>
          )}

          <div>
            <label htmlFor="password" className="mb-1.5 block text-xs font-medium text-slate-700">
              密码
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={mode === "register" ? 8 : 1}
              maxLength={128}
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "register" ? "至少 8 位字符" : "请输入密码"}
              className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm text-ink outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
            />
          </div>

          {state === "error" && error && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-up" />
                <div className="text-[12px] leading-5 text-red-800">
                  <div className="font-medium">{error.message}</div>
                  <div className="mt-1 font-mono text-[10px] text-red-500">
                    {error.code} · request_id: {error.requestId}
                  </div>
                </div>
              </div>
            </div>
          )}

          {state === "ok" && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-[12px] text-emerald-800">
              <CheckCircle2 className="h-4 w-4" /> 已通过验证，正在进入后台…
            </div>
          )}

          <button
            type="submit"
            disabled={state === "loading"}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-sm font-semibold text-white transition hover:bg-brand-700 disabled:opacity-60"
          >
            {state === "loading" ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> 提交中
              </>
            ) : (
              <>
                {copy.cta} <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>

        {DEMO_MODE && (
          <p className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-5 text-amber-800">
            当前为演示构型（<span className="font-mono">NEXT_PUBLIC_DEMO_MODE=true</span>），
            未配置后端 <span className="font-mono">API_UPSTREAM</span> 时提交会返回真实的连接失败提示，
            不会伪造登录成功。若需真实联调，请按交付说明设置环境变量后重启。
          </p>
        )}

        <div className="mt-5 text-center text-[12px] text-slate-500">
          {mode === "login" ? (
            <>
              还没有账户？{" "}
              <Link href="/register" className="font-medium text-brand-600 hover:underline">
                创建商户账户
              </Link>
            </>
          ) : (
            <>
              已有账户？{" "}
              <Link href="/login" className="font-medium text-brand-600 hover:underline">
                直接登录
              </Link>
            </>
          )}
        </div>
      </div>

      <p className="mt-6 text-center text-[11px] text-slate-400">
        继续即表示同意{" "}
        <Link href="/legal/terms" className="underline hover:text-slate-600">
          服务条款
        </Link>{" "}
        与{" "}
        <Link href="/legal/privacy" className="underline hover:text-slate-600">
          隐私政策
        </Link>
        。平台后台请使用独立入口。
      </p>
    </div>
  );
}
