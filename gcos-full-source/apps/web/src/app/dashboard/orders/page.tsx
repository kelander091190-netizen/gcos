"use client";

import { useState } from "react";
import Link from "next/link";
import { Search, Filter, Download, Eye } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, Badge, Button } from "@/components/ui/primitives";
import { DataTable, TableRow } from "@/components/ui/DataTable";
import { CapabilityBadge } from "@/components/ui/Capability";
import { ResourceState } from "@/components/ui/ResourceState";
import { formatMoney } from "@/lib/utils";
import { DEMO_MODE } from "@/lib/api-client";
import { useApiList } from "@/lib/use-api-list";

type OrderStatus = "PAID" | "PENDING_PAYMENT" | "IN_PROGRESS" | "WAITING_BUYER_REVIEW" | "REFUND_REQUESTED" | "DELIVERED_ACCEPTED" | "UNKNOWN";
type OrderRow = { id: string; customer: string; product: string; amount: string; currency: string; created: string; status: OrderStatus };
const statusTone: Record<string, "slate" | "brand" | "green" | "amber" | "red" | "blue"> = {
  PAID: "green", PENDING_PAYMENT: "amber", IN_PROGRESS: "brand", WAITING_BUYER_REVIEW: "blue", REFUND_REQUESTED: "red", DELIVERED_ACCEPTED: "green", UNKNOWN: "slate",
};
const statusLabel: Record<string, string> = {
  PAID: "已支付", PENDING_PAYMENT: "待付款", IN_PROGRESS: "进行中", WAITING_BUYER_REVIEW: "待验收", REFUND_REQUESTED: "退款中", DELIVERED_ACCEPTED: "已验收", UNKNOWN: "状态未知（服务端未返回）",
};

const filters: { label: string; value: OrderStatus | "ALL" }[] = [
  { label: "全部", value: "ALL" },
  { label: "待付款", value: "PENDING_PAYMENT" },
  { label: "进行中", value: "IN_PROGRESS" },
  { label: "待验收", value: "WAITING_BUYER_REVIEW" },
  { label: "退款中", value: "REFUND_REQUESTED" },
];

export default function OrdersPage() {
  const [active, setActive] = useState<OrderStatus | "ALL">("ALL");
  const [q, setQ] = useState("");
  const [showFilter, setShowFilter] = useState(false);
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 5;
  const { rows: realOrders, status: apiStatus, error: ordersError, requestId, reload } = useApiList<OrderRow>(
    DEMO_MODE ? null : "/orders",
    {
      map: (raw) => {
        const r = raw as Record<string, unknown>;
        return {
          id: String(r.order_no ?? r.id ?? "—"),
          customer: String(r.buyer_email ?? "—"),
          product: String(r.product_name ?? "—"),
          // 金额展示统一走 @gcos/shared 货币合同（整数 minor + 币种），不做固定除以 100。
          amount: formatMoney(r.amount_minor, String(r.pricing_currency ?? "")),
          currency: String(r.pricing_currency ?? "USD"),
          created: String(r.created_at ?? "—"),
          status: String(r.status ?? "UNKNOWN").toUpperCase() as OrderStatus,
        };
      },
    },
  );
  // 演示模式不请求真实接口，也不使用示例订单行。
  const source = realOrders;
  const list = source.filter(
    (o) =>
      (active === "ALL" || o.status === active) &&
      (o.customer.toLowerCase().includes(q.toLowerCase()) ||
        o.product.includes(q) ||
        o.id.toLowerCase().includes(q.toLowerCase()))
  );
  const pageCount = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const paged = list.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  return (
    <>
      <PageHeader
        title="订单管理"
        desc="订单引用 product_version_id 与报价快照，历史订单不可通过当前商品表反算。"
        breadcrumb={["商户后台", "商业", "订单管理"]}
        actions={
          <>
            <Button variant="secondary" size="md" disabled title="导出依赖后端报表端点，当前未接入">
              <Download className="h-4 w-4" /> 导出
            </Button>
            <Link href="/dashboard/website">
              <Button size="md">查看店铺</Button>
            </Link>
          </>
        }
      />
      <CapabilityBadge cap="SOURCE_EXTRACTED" showRef className="mb-4" />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-surface-line p-4">
          <div className="relative min-w-[220px] flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索订单号、客户或商品…"
              className="h-9 w-full rounded-lg border border-surface-line bg-slate-50 pl-9 pr-3 text-sm focus:border-brand-400 focus:bg-white focus:outline-none"
            />
          </div>
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1">
            {filters.map((f) => (
              <button
                key={f.value}
                onClick={() => setActive(f.value)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  active === f.value ? "bg-white text-ink shadow-sm" : "text-slate-500 hover:text-ink"
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setShowFilter((v) => !v)}
            aria-expanded={showFilter}
            className={`flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs transition ${
              showFilter
                ? "border-brand-300 bg-brand-50 text-brand-700"
                : "border-surface-line text-slate-600 hover:bg-slate-50"
            }`}
          >
            <Filter className="h-3.5 w-3.5" /> 筛选
          </button>
        </div>

        {showFilter && (
          <div className="animate-fade-in border-b border-surface-line bg-slate-50/60 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-slate-500">金额区间</span>
              {["全部", "< $100", "$100–500", "> $500"].map((r) => (
                <span key={r} className="rounded-md border border-surface-line bg-white px-2 py-1 text-[11px] text-slate-600">
                  {r}
                </span>
              ))}
              <span className="ml-3 text-[11px] font-medium text-slate-500">时间</span>
              {["近 7 天", "近 30 天", "全部"].map((r) => (
                <span key={r} className="rounded-md border border-surface-line bg-white px-2 py-1 text-[11px] text-slate-600">
                  {r}
                </span>
              ))}
              <span className="ml-auto text-[10.5px] text-slate-400">
                高级筛选需服务端查询参数，当前仅展示可用维度
              </span>
            </div>
          </div>
        )}

        <ResourceState
          status={apiStatus === "ready" && source.length === 0 ? "empty" : apiStatus}
          emptyLabel={DEMO_MODE ? "演示模式：不请求真实订单接口，不展示示例订单" : "服务端暂无订单"}
          error={ordersError}
          requestId={requestId ?? undefined}
          onRetry={reload}
        >
        <DataTable
          columns={[
            { key: "id", label: "订单号" },
            { key: "customer", label: "客户" },
            { key: "product", label: "商品 / 服务" },
            { key: "amount", label: "金额" },
            { key: "status", label: "状态" },
            { key: "created", label: "创建时间" },
            { key: "action", label: "", className: "text-right" },
          ]}
        >
          {paged.map((o) => (
            <TableRow key={o.id}>
              <td className="px-5 py-3 font-mono text-[12px] text-brand-700">{o.id}</td>
              <td className="px-5 py-3 font-medium text-ink">{o.customer}</td>
              <td className="px-5 py-3 text-slate-600">{o.product}</td>
              <td className="px-5 py-3 font-medium tabular-nums text-ink">{o.amount}</td>
              <td className="px-5 py-3"><Badge tone={statusTone[o.status] ?? "slate"}>{statusLabel[o.status] ?? o.status}</Badge></td>
              <td className="px-5 py-3 text-[12px] text-slate-400">{o.created}</td>
              <td className="px-5 py-3 text-right">
                <Link href={`/dashboard/orders/${o.id}`}>
                  <button className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline">
                    <Eye className="h-3.5 w-3.5" /> 详情
                  </button>
                </Link>
              </td>
            </TableRow>
          ))}
        </DataTable>
        </ResourceState>

        <div className="flex items-center justify-between border-t border-surface-line px-5 py-3 text-[11px] text-slate-500">
          <span>
            显示 {paged.length} / {list.length} 条
            {list.length !== source.length && `（共 ${source.length} 条）`} · {DEMO_MODE ? '演示模式（无数据）' : '真实后端数据'}
          </span>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="rounded border border-surface-line px-2.5 py-1 transition hover:bg-slate-50 disabled:opacity-40"
            >
              上一页
            </button>
            {Array.from({ length: Math.max(1, pageCount) }).map((_, i) => (
              <button
                key={i}
                onClick={() => setPage(i)}
                className={`rounded border px-2.5 py-1 transition ${
                  i === safePage
                    ? "border-brand-200 bg-brand-50 text-brand-700"
                    : "border-surface-line hover:bg-slate-50"
                }`}
              >
                {i + 1}
              </button>
            ))}
            <button
              onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              disabled={page >= pageCount - 1}
              className="rounded border border-surface-line px-2.5 py-1 transition hover:bg-slate-50 disabled:opacity-40"
            >
              下一页
            </button>
          </div>
        </div>
      </Card>
    </>
  );
}
