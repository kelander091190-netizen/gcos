"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ShoppingBag, Mail, ArrowRight, AlertTriangle, Loader2, CheckCircle2, KeyRound,
} from "lucide-react";
import { apiGet, apiPost, DEMO_MODE } from "@/lib/api-client";
import { API_PATHS, fillPath } from "@/lib/api-endpoints";
import { describeError } from "@/lib/errors";

/**
 * 跨设备购物车恢复（契约：GET /buyer/carts/recover、POST /buyer/carts/recover/:cartId/claim）。
 * Buyer Master ID 全链绑定当前 401，因此恢复后需邮箱验证 + 显式 Claim。
 * 安全设计：无论邮箱是否存在，响应文案一致，避免账号枚举。
 */
export default function CartRecoverPage() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [err, setErr] = useState<{ code: string; message: string; requestId: string } | null>(null);
  const [claimCode, setClaimCode] = useState("");
  const [claimState, setClaimState] = useState<"idle" | "claiming" | "done" | "error">("idle");

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);

  async function requestRecovery(e: React.FormEvent) {
    e.preventDefault();
    if (!emailValid) return;
    setState("sending");
    setErr(null);

    // 契约中恢复入口为 GET；邮箱仅作为查询条件，不写入任何前端存储
    const res = await apiGet(
      `${API_PATHS.buyer.buyer_carts_recover_get}?email=${encodeURIComponent(email)}`
    );
    if (res.ok) {
      setState("sent");
      return;
    }
    setErr({
      code: res.error.code,
      message: describeError(res.error.code, res.error.message).message,
      requestId: res.error.request_id,
    });
    setState("error");
  }

  async function claim() {
    if (!claimCode.trim()) return;
    setClaimState("claiming");
    const res = await apiPost(
      fillPath(API_PATHS.buyer.buyer_carts_recover_cartId_claim_post, { cartId: claimCode.trim() }),
      { email }
    );
    if (res.ok) {
      setClaimState("done");
      return;
    }
    setErr({
      code: res.error.code,
      message: describeError(res.error.code, res.error.message).message,
      requestId: res.error.request_id,
    });
    setClaimState("error");
  }

  return (
    <div className="mx-auto max-w-md px-5 py-16">
      <div className="text-center">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <ShoppingBag className="h-5 w-5" />
        </span>
        <h1 className="mt-4 text-xl font-bold tracking-tight text-ink">恢复购物车</h1>
        <p className="mt-1.5 text-[12px] leading-6 text-slate-500">
          在另一台设备加入了商品？输入邮箱即可找回未完成的购物车。
        </p>
      </div>

      {state !== "sent" ? (
        <form onSubmit={requestRecovery} className="mt-7 space-y-4 rounded-2xl border border-surface-line p-5">
          <div>
            <label htmlFor="r-email" className="mb-1.5 block text-xs font-medium text-slate-700">
              下单时使用的邮箱
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="r-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="h-10 w-full rounded-lg border border-surface-line pl-9 pr-3 text-[13px] outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
              />
            </div>
          </div>

          {state === "error" && err && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3">
              <div className="text-[11.5px] font-medium text-red-800">{err.message}</div>
              <div className="mt-1 font-mono text-[10px] text-red-500">{err.code} · {err.requestId}</div>
            </div>
          )}

          <button
            type="submit"
            disabled={!emailValid || state === "sending"}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[13px] font-semibold text-white hover:bg-ink-soft disabled:opacity-40"
          >
            {state === "sending" ? (
              <><Loader2 className="h-3.5 w-3.5 animate-spin" /> 查询中</>
            ) : (
              <>查找我的购物车 <ArrowRight className="h-3.5 w-3.5" /></>
            )}
          </button>
          <p className="text-[10.5px] leading-5 text-slate-400">
            为保护隐私，无论邮箱是否存在，系统都显示相同提示。
          </p>
        </form>
      ) : (
        <div className="mt-7 space-y-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-down" />
              <p className="text-[11.5px] leading-6 text-emerald-800">
                若该邮箱存在未完成购物车，恢复链接已发送。请查收邮件并回到本页完成认领。
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-surface-line p-5">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-slate-400" />
              <div className="text-[12.5px] font-semibold text-ink">显式认领</div>
            </div>
            <p className="mt-1.5 text-[11px] leading-5 text-slate-500">
              购物车不会自动归入账户，需输入恢复链接中的认领码完成绑定。
            </p>
            <input
              value={claimCode}
              onChange={(e) => setClaimCode(e.target.value)}
              placeholder="粘贴认领码"
              className="mt-3 h-10 w-full rounded-lg border border-surface-line px-3 font-mono text-[12.5px] outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
            />
            <button
              onClick={claim}
              disabled={!claimCode.trim() || claimState === "claiming"}
              className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-[13px] font-semibold text-white hover:bg-brand-700 disabled:opacity-40"
            >
              {claimState === "claiming" ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> 认领中</> : "认领购物车"}
            </button>

            {claimState === "done" && (
              <p className="mt-2 text-[11px] text-down">认领成功，购物车已绑定到你的账户。</p>
            )}
            {claimState === "error" && err && (
              <div className="mt-2 rounded-lg border border-red-200 bg-red-50 p-2.5">
                <div className="text-[11px] text-red-800">{err.message}</div>
                <div className="mt-0.5 font-mono text-[10px] text-red-500">{err.code} · {err.requestId}</div>
              </div>
            )}
          </div>

          <button
            onClick={() => { setState("idle"); setClaimState("idle"); }}
            className="w-full text-center text-[11.5px] text-slate-500 hover:text-ink"
          >
            使用其他邮箱
          </button>
        </div>
      )}

      <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3.5">
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
          <p className="text-[11px] leading-5 text-amber-800">
            Buyer 身份全链绑定当前返回 401：需完成邮箱验证与显式 Claim。
            邮件投递在演示构型下不会真实发送。
          </p>
        </div>
      </div>

      <div className="mt-6 text-center">
        <Link href="/s/koto" className="text-[12px] text-brand-600 hover:underline">继续浏览商品</Link>
      </div>

      {DEMO_MODE && (
        <p className="mt-4 text-center text-[10px] leading-5 text-slate-400">
          演示构型：未配置后端时查询会返回真实连接失败，不会伪造购物车数据。
        </p>
      )}
    </div>
  );
}
