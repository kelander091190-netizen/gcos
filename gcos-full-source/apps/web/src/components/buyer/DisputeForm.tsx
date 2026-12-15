"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Loader2, ShieldAlert, CheckCircle2 } from "lucide-react";
import { apiPost, buyerCsrfHeaders, DEMO_MODE } from "@/lib/api-client";
import { API_PATHS } from "@/lib/api-endpoints";
import { describeError } from "@/lib/errors";

const REASONS = [
  "重复扣款",
  "金额与页面显示不符",
  "支付成功但订单未生成",
  "已取消但仍被扣款",
  "疑似未经授权的支付",
];

/** 支付争议提交（契约：POST /buyer/ops/disputes）。 */
export function DisputeForm({ orderNo }: { orderNo: string }) {
  const [reason, setReason] = useState(REASONS[0]);
  const [detail, setDetail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "ok" | "error">("idle");
  const [err, setErr] = useState<{ code: string; message: string; requestId: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (detail.trim().length < 10) return;
    setState("sending");
    setErr(null);

    const combinedReason = `${reason}：${detail.trim()}`.slice(0, 1000);
    const res = await apiPost(
      API_PATHS.ops.buyer_ops_disputes_post,
      {
        orderNo,
        reason: combinedReason,
        idempotencyKey: `ds-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`,
      },
      buyerCsrfHeaders(),
    );

    if (res.ok) {
      setState("ok");
      return;
    }
    setErr({
      code: res.error.code,
      message: describeError(res.error.code, res.error.message).message,
      requestId: res.error.request_id,
    });
    setState("error");
  }

  if (state === "ok") {
    return (
      <div className="mx-auto max-w-lg px-5 py-16 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-down">
          <CheckCircle2 className="h-6 w-6" />
        </span>
        <h1 className="mt-4 text-lg font-semibold text-ink">争议已提交</h1>
        <p className="mt-2 text-[12.5px] leading-6 text-slate-500">
          平台将按争议流程处理。你可以在工单中心追踪进展，也可继续补充证据。
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/disputes" className="rounded-lg bg-ink px-4 py-2 text-[12.5px] font-medium text-white">
            查看争议
          </Link>
          <Link href={`/order/${orderNo}`} className="rounded-lg border border-surface-line px-4 py-2 text-[12.5px] font-medium text-ink">
            返回订单
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-5 py-12">
      <h1 className="text-xl font-bold tracking-tight text-ink">支付问题</h1>
      <p className="mt-1 text-[12px] text-slate-500">订单 {orderNo} · 提交后由平台介入处理</p>

      <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3.5">
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p className="text-[11px] leading-5 text-amber-800">
            争议处理会暂停该订单的结算。请如实描述，虚假申诉可能影响账户信用。
            完整争议状态机尚在验证中（UNVERIFIED），处理时效以平台工单回复为准。
          </p>
        </div>
      </div>

      <form onSubmit={submit} className="mt-5 space-y-4 rounded-2xl border border-surface-line p-5">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-700">问题类型</label>
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="h-10 w-full rounded-lg border border-surface-line px-3 text-[13px] outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          >
            {REASONS.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="d-detail" className="mb-1.5 block text-xs font-medium text-slate-700">
            详细说明 <span className="text-up">*</span>
          </label>
          <textarea
            id="d-detail"
            rows={5}
            minLength={10}
            maxLength={1000}
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            placeholder="请描述发生了什么、时间、金额与你期望的处理方式…"
            className="w-full resize-none rounded-lg border border-surface-line p-3 text-[13px] outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          />
          <div className="mt-1 text-right text-[10.5px] text-slate-400">{detail.length} / 1000</div>
        </div>

        {state === "error" && err && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3">
            <div className="text-[11.5px] font-medium text-red-800">{err.message}</div>
            <div className="mt-1 font-mono text-[10px] text-red-500">{err.code} · {err.requestId}</div>
          </div>
        )}

        <button
          type="submit"
          disabled={detail.trim().length < 10 || state === "sending"}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[13.5px] font-semibold text-white transition hover:bg-ink-soft disabled:opacity-40"
        >
          {state === "sending" ? <><Loader2 className="h-4 w-4 animate-spin" /> 提交中</> : <><ShieldAlert className="h-4 w-4" /> 提交争议</>}
        </button>

        {DEMO_MODE && (
          <p className="text-[10.5px] leading-5 text-slate-400">
            演示构型：未配置后端时提交会返回真实连接失败，不会生成争议记录。
          </p>
        )}
      </form>
    </div>
  );
}
