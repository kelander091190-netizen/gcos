"use client";

import { useState } from "react";
import Link from "next/link";
import { LifeBuoy, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { apiPost, DEMO_MODE } from "@/lib/api-client";
import { API_PATHS } from "@/lib/api-endpoints";
import { describeError } from "@/lib/errors";

const TOPICS = ["交付与下载", "订单与支付", "退款与售后", "商品咨询", "其他"];

/** 新建售后工单（契约：POST /buyer/ops/tickets）。 */
export default function NewTicketPage() {
  const [topic, setTopic] = useState(TOPICS[0]);
  const [email, setEmail] = useState("");
  const [orderNo, setOrderNo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "ok" | "error">("idle");
  const [err, setErr] = useState<{ code: string; message: string; requestId: string } | null>(null);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  const valid = emailValid && subject.trim().length >= 3 && body.trim().length >= 10;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setState("sending");
    setErr(null);

    const res = await apiPost(API_PATHS.ops.buyer_ops_tickets_post, {
      topic,
      email,
      orderNo: orderNo.trim() || undefined,
      subject: subject.trim(),
      body: body.trim(),
    });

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
      <div className="mx-auto max-w-md px-5 py-20 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-down">
          <CheckCircle2 className="h-6 w-6" />
        </span>
        <h1 className="mt-4 text-lg font-semibold text-ink">工单已创建</h1>
        <p className="mt-2 text-[12.5px] leading-6 text-slate-500">
          工单已提交到服务端（POST /buyer/ops/tickets）。当前工单列表页尚未接入服务端查询接口（NOT_IMPLEMENTED），
          因此暂时无法在此查看处理进展；这里不会用示例工单伪装记录。
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <Link href="/support/tickets" className="rounded-lg bg-ink px-4 py-2 text-[12.5px] font-medium text-white">
            前往工单页
          </Link>
          <Link href="/" className="rounded-lg border border-surface-line px-4 py-2 text-[12.5px] font-medium text-ink">
            返回店铺
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <div className="flex items-center gap-2">
        <LifeBuoy className="h-4 w-4 text-slate-400" />
        <h1 className="text-xl font-bold tracking-tight text-ink">联系商户</h1>
      </div>
      <p className="mt-1 text-[12px] text-slate-500">
        提交后由商户回复。涉及支付争议请使用订单页的「支付争议」入口。
      </p>

      <form onSubmit={submit} className="mt-6 space-y-4 rounded-2xl border border-surface-line p-5">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-700">问题类型</label>
          <div className="flex flex-wrap gap-2">
            {TOPICS.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTopic(t)}
                className={`rounded-lg border px-3 py-1.5 text-[11.5px] transition ${
                  topic === t
                    ? "border-brand-400 bg-brand-50 text-brand-700"
                    : "border-surface-line text-slate-600 hover:bg-slate-50"
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="s-email" className="mb-1.5 block text-xs font-medium text-slate-700">
              联系邮箱 <span className="text-up">*</span>
            </label>
            <input
              id="s-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="h-10 w-full rounded-lg border border-surface-line px-3 text-[13px] outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
            />
          </div>
          <div>
            <label htmlFor="s-order" className="mb-1.5 block text-xs font-medium text-slate-700">
              订单号（可选）
            </label>
            <input
              id="s-order"
              value={orderNo}
              onChange={(e) => setOrderNo(e.target.value)}
              placeholder="你订单页上的订单号（可选）"
              className="h-10 w-full rounded-lg border border-surface-line px-3 font-mono text-[12.5px] outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
            />
          </div>
        </div>

        <div>
          <label htmlFor="s-subject" className="mb-1.5 block text-xs font-medium text-slate-700">
            主题 <span className="text-up">*</span>
          </label>
          <input
            id="s-subject"
            required
            maxLength={120}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="一句话说明问题"
            className="h-10 w-full rounded-lg border border-surface-line px-3 text-[13px] outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          />
        </div>

        <div>
          <label htmlFor="s-body" className="mb-1.5 block text-xs font-medium text-slate-700">
            详细说明 <span className="text-up">*</span>
          </label>
          <textarea
            id="s-body"
            required
            rows={6}
            minLength={10}
            maxLength={2000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="请描述发生了什么、你的环境（浏览器/设备）与期望的处理方式…"
            className="w-full resize-none rounded-lg border border-surface-line p-3 text-[13px] outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
          />
          <div className="mt-1 text-right text-[10.5px] text-slate-400">{body.length} / 2000</div>
        </div>

        {state === "error" && err && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-up" />
              <div>
                <div className="text-[11.5px] font-medium text-red-800">{err.message}</div>
                <div className="mt-0.5 font-mono text-[10px] text-red-500">{err.code} · {err.requestId}</div>
              </div>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={!valid || state === "sending"}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[13.5px] font-semibold text-white transition hover:bg-ink-soft disabled:opacity-40"
        >
          {state === "sending" ? <><Loader2 className="h-4 w-4 animate-spin" /> 提交中</> : "提交工单"}
        </button>

        <p className="text-[10.5px] leading-5 text-slate-400">
          请勿在工单中填写密码、完整卡号或证件号码。
          {DEMO_MODE && " 演示构型下提交会返回真实连接失败，不会生成工单。"}
        </p>
      </form>
    </div>
  );
}
