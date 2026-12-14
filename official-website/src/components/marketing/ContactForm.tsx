"use client";

import { useState } from "react";
import Link from "next/link";
import { Mail, MessageSquare, Building2, AlertCircle, ArrowRight } from "lucide-react";

const TOPICS = ["商户准入", "建站与页面", "订单与履约", "结算与对账", "账号与安全", "其他"];

export function ContactForm() {
  const [topic, setTopic] = useState(TOPICS[0]);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    // 契约（02_PAGE_INVENTORY）未定义联系表单 API，因此不发起请求、不伪造提交成功。
    setSubmitted(true);
  }

  return (
    <div className="mx-auto max-w-4xl px-5 lg:px-8">
      <div className="text-center">
        <span className="text-[12px] font-semibold uppercase tracking-wider text-brand-600">联系我们</span>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-ink sm:text-4xl">我们乐意协助</h1>
        <p className="mt-3 text-[14px] text-slate-500">商户准入、技术对接与合规问题，都可以在这里提出。</p>
      </div>

      <div className="mt-12 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="rounded-2xl border border-surface-line bg-white p-6 shadow-card sm:p-7">
          {submitted ? (
            <div className="py-8 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                <AlertCircle className="h-6 w-6" />
              </span>
              <h2 className="mt-4 text-[15px] font-semibold text-ink">表单尚未接入后端</h2>
              <p className="mx-auto mt-2 max-w-sm text-[12px] leading-6 text-slate-500">
                当前交接契约未定义联系表单提交接口，因此本次提交<strong className="text-ink">没有被发送</strong>，
                也不会生成工单。请直接发送邮件至下方地址，或在登录后通过商户后台创建工单。
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-3">
                <a
                  href="mailto:support@gcos.example"
                  className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-brand-600 px-4 text-[13px] font-semibold text-white hover:bg-brand-700"
                >
                  <Mail className="h-4 w-4" /> 发送邮件
                </a>
                <button
                  onClick={() => setSubmitted(false)}
                  className="inline-flex h-10 items-center rounded-lg border border-surface-line px-4 text-[13px] font-medium text-ink hover:bg-slate-50"
                >
                  返回修改
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700">问题类型</label>
                <div className="flex flex-wrap gap-2">
                  {TOPICS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTopic(t)}
                      className={`rounded-lg border px-3 py-1.5 text-[12px] transition ${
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

              <div>
                <label htmlFor="c-email" className="mb-1.5 block text-xs font-medium text-slate-700">
                  联系邮箱
                </label>
                <input
                  id="c-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@studio.com"
                  className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
                />
              </div>

              <div>
                <label htmlFor="c-msg" className="mb-1.5 block text-xs font-medium text-slate-700">
                  详细说明
                </label>
                <textarea
                  id="c-msg"
                  required
                  rows={6}
                  minLength={10}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="请描述你遇到的问题、涉及的市场与期望结果…"
                  className="w-full resize-none rounded-lg border border-surface-line p-3 text-sm outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
                />
                <div className="mt-1 text-right text-[10px] text-slate-400">{message.length} / 2000</div>
              </div>

              <button
                type="submit"
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-600 text-sm font-semibold text-white transition hover:bg-brand-700"
              >
                提交咨询 <ArrowRight className="h-4 w-4" />
              </button>
              <p className="text-center text-[11px] text-slate-400">
                提交前请勿填写密码、证件号或支付凭据等敏感信息。
              </p>
            </form>
          )}
        </div>

        <aside className="space-y-4">
          {[
            {
              icon: Mail,
              title: "邮件支持",
              body: "support@gcos.example",
              note: "工作日 24 小时内回复",
            },
            {
              icon: MessageSquare,
              title: "已有账户",
              body: "在后台创建工单",
              note: "工单可追踪处理进度",
              href: "/dashboard/tickets",
            },
            {
              icon: Building2,
              title: "平台运营",
              body: "平台后台独立入口",
              note: "仅限内部运营人员",
              href: "/platform",
            },
          ].map((c) => {
            const Icon = c.icon;
            return (
              <div key={c.title} className="rounded-2xl border border-surface-line bg-white p-5">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="mt-3 text-[13px] font-semibold text-ink">{c.title}</div>
                {c.href ? (
                  <Link href={c.href} className="mt-1 block text-[12px] font-medium text-brand-600 hover:underline">
                    {c.body}
                  </Link>
                ) : (
                  <div className="mt-1 text-[12px] text-slate-600">{c.body}</div>
                )}
                <div className="mt-1 text-[11px] text-slate-400">{c.note}</div>
              </div>
            );
          })}
        </aside>
      </div>
    </div>
  );
}
