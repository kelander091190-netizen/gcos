import Link from "next/link";
import { LifeBuoy, Plus, ArrowRight } from "lucide-react";
import { Badge } from "@/components/ui/primitives";

const TICKETS = [
  { id: "TK-5521", subject: "下载链接失效", order: "ORD-88213", status: "处理中", tone: "brand", time: "12 分钟前" },
  { id: "TK-5490", subject: "请求重新发送授权文件", order: "ORD-88190", status: "已解决", tone: "green", time: "昨天" },
  { id: "TK-5477", subject: "发票信息修改", order: "ORD-88102", status: "已关闭", tone: "slate", time: "5 天前" },
];

export default function BuyerTicketsPage() {
  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink">售后工单</h1>
          <p className="mt-1 text-[12px] text-slate-500">与商户沟通交付、下载与售后问题。</p>
        </div>
        <Link
          href="/support/new"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink px-3.5 text-[12px] font-medium text-white hover:bg-ink-soft"
        >
          <Plus className="h-3.5 w-3.5" /> 新建工单
        </Link>
      </div>

      <div className="mt-6 divide-y divide-surface-line overflow-hidden rounded-2xl border border-surface-line bg-white">
        {TICKETS.map((t) => (
          <Link key={t.id} href="/support/new" className="flex items-center gap-3 p-4 transition hover:bg-slate-50/60">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
              <LifeBuoy className="h-4 w-4" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-medium text-ink">{t.subject}</span>
                <Badge tone={t.tone as "brand"}>{t.status}</Badge>
              </div>
              <div className="mt-0.5 font-mono text-[10.5px] text-slate-400">{t.id} · {t.order} · {t.time}</div>
            </div>
            <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
          </Link>
        ))}
      </div>

      <p className="mt-6 text-[10.5px] text-slate-400">
        示例工单 · 完整工单状态机（分配、变更、备注）尚在验证中（UNVERIFIED）。
      </p>
    </div>
  );
}
