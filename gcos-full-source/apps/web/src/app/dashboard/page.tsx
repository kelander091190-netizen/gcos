"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Wallet, ShoppingBag, Percent, Bell, ArrowUpRight, ArrowRight,
  AlertCircle, Clock, Package, DollarSign,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge, Stat } from "@/components/ui/primitives";
import { CapabilityBanner, EmptyHint } from "@/components/ui/Capability";
import { ResourceState } from "@/components/ui/ResourceState";
import { formatMoney } from "@/lib/utils";
import { API_PATHS, DEMO_MODE } from "@/lib/api-client";
import { useApiDetail, useApiList } from "@/lib/use-api-list";

type OrderStatus = "PAID" | "PENDING_PAYMENT" | "IN_PROGRESS" | "WAITING_BUYER_REVIEW" | "REFUND_REQUESTED" | "DELIVERED_ACCEPTED" | "UNKNOWN";
type OrderRow = { id: string; customer: string; product: string; amount: string; currency: string; created: string; status: OrderStatus };
const statusTone: Record<string, "slate" | "brand" | "green" | "amber" | "red" | "blue"> = {
  PAID: "green", PENDING_PAYMENT: "amber", IN_PROGRESS: "brand", WAITING_BUYER_REVIEW: "blue", REFUND_REQUESTED: "red", DELIVERED_ACCEPTED: "green", UNKNOWN: "slate",
};
const statusLabel: Record<string, string> = {
  PAID: "已支付", PENDING_PAYMENT: "待付款", IN_PROGRESS: "进行中", WAITING_BUYER_REVIEW: "待验收", REFUND_REQUESTED: "退款中", DELIVERED_ACCEPTED: "已验收", UNKNOWN: "状态未知（服务端未返回）",
};

const statIcons: Record<string, React.ReactNode> = {
  wallet: <Wallet className="h-4 w-4" />,
  bag: <ShoppingBag className="h-4 w-4" />,
  percent: <Percent className="h-4 w-4" />,
  bell: <Bell className="h-4 w-4" />,
};

const todos = [
  { icon: AlertCircle, tone: "red" as const, title: "退款申请待处理", desc: "退款全链当前冻结，需权威证据链闭合", href: "/dashboard/refunds", action: "查看" },
  { icon: Clock, tone: "amber" as const, title: "委托服务待确认", desc: "PENDING_CONFIRMATION · 建议 3 个工作日内响应", href: "/dashboard/fulfillment", action: "处理" },
  { icon: Package, tone: "brand" as const, title: "商品草稿待完善", desc: "完善内容后发布为新版本", href: "/dashboard/products", action: "编辑" },
  { icon: DollarSign, tone: "green" as const, title: "结算状态观察", desc: "Provider reported · estimated，非确定到账", href: "/dashboard/settlement", action: "详情" },
];

export default function DashboardPage() {
  const { rows: realOrders, status: ordersStatus, error: ordersError, requestId, reload } = useApiList<OrderRow>(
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
  const { rows: realProducts } = useApiList<Record<string, unknown>>(
    DEMO_MODE ? null : "/products"
  );
  // 报表端点要求必填 UTC from/to 查询参数（ReportQueryDto）。挂载后生成合法区间，
  // 初始 null 避免 SSR/CSR 水合不一致；from<to 且经 encodeURIComponent 保证 Z 结尾。
  const [overviewPath, setOverviewPath] = useState<string | null>(null);
  useEffect(() => {
    const now = new Date();
    const to = now.toISOString();
    let from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    if (from >= to) from = new Date(Date.parse(to) - 86400000).toISOString();
    setOverviewPath(`/merchant/reports/overview?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
  }, []);
  const overview = useApiDetail<Record<string, unknown>>(DEMO_MODE ? null : overviewPath);
  // D-06：欢迎语不再硬编码示例商户名，改为 GET /auth/me 服务端返回的 merchant_name。
  const me = useApiDetail<{ merchant_name?: string; tenant_name?: string; email?: string }>(
    DEMO_MODE ? null : API_PATHS.auth.auth_me_get,
  );
  const welcomeName = DEMO_MODE
    ? "当前会话"
    : (me.data?.merchant_name ?? me.data?.tenant_name ?? me.data?.email ?? "当前商户");
  // 演示模式不请求真实接口，也不展示任何示例订单。
  const recentOrders = realOrders;
  const realStats = [
    { label: "有效订单", value: String(realOrders.length), delta: undefined, hint: "服务端订单数", icon: "bag" },
    { label: "已发布商品", value: String(realProducts.filter((p) => p.status === "active").length), delta: undefined, hint: "服务端商品状态", icon: "wallet" },
    { label: "草稿商品", value: String(realProducts.filter((p) => p.status === "draft").length), delta: undefined, hint: "服务端商品状态", icon: "percent" },
    { label: "平台服务费", value: "以服务端为准", delta: undefined, hint: "未对接收入聚合接口", icon: "bell" },
  ];
  const stats = DEMO_MODE
    ? realStats.map((s) => ({ ...s, value: "—", hint: "演示模式不请求真实接口" }))
    : realStats;
  return (
    <>
      <PageHeader
        title="经营仪表盘"
        desc={`欢迎回来，${welcomeName}。这是你的店铺经营概览。`}
        breadcrumb={["商户后台", "经营仪表盘"]}
        cap="SOURCE_EXTRACTED"
        actions={
          <>
            <Badge tone="amber">📅 近 30 天</Badge>
            <Link href="/dashboard/reports">
              <button className="inline-flex h-10 items-center gap-2 rounded-lg border border-surface-line bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">
                查看完整分析 <ArrowRight className="h-4 w-4" />
              </button>
            </Link>
          </>
        }
      />

      <CapabilityBanner cap="ANALYTICS" />

      {/* 指标卡 */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats.map((s) => (
          <Stat
            key={s.label}
            label={s.label}
            value={s.value}
            delta={s.delta}
            hint={s.hint}
            icon={statIcons[s.icon]}
          />
        ))}
      </div>

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        {/* 销售趋势 */}
        <Card className="xl:col-span-2">
          <CardHeader
            title="销售趋势"
            desc="GMV 与订单量 · 服务端返回值，前端不参与计算"
            action={<Badge tone="slate">服务端口径</Badge>}
          />
          <ResourceState
            status={DEMO_MODE ? "empty" : overview.status}
            emptyLabel="演示模式：不请求真实报表接口，不展示示例趋势"
            error={overview.error}
            requestId={overview.requestId ?? undefined}
            onRetry={overview.reload}
          >
            <CardBody>
              {DEMO_MODE ? (
                <EmptyHint text="演示模式：未连接报表端点，不展示示例趋势图。" />
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {Object.entries(overview.data ?? {})
                    .filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v))
                    .map(([k, v]) => (
                      <div key={k} className="rounded-lg border border-surface-line p-3">
                        <div className="font-mono text-[10px] text-slate-400">{k}</div>
                        <div className="mt-1 text-lg font-semibold tabular-nums text-ink">{String(v)}</div>
                      </div>
                    ))}
                </div>
              )}
              <div className="mt-4 border-t border-surface-line pt-4 text-[11px] text-slate-400">
                {DEMO_MODE ? "演示模式：未请求真实报表" : "GET /merchant/reports/overview · 仅显示服务端字段，前端不计算金额"}
              </div>
            </CardBody>
          </ResourceState>
        </Card>

        {/* 待办 */}
        <Card>
          <CardHeader
            title="待办事项"
            desc={<span>共 4 项 · <span className="text-up">3 项被 BLOCKED</span></span>}
            action={<Badge tone="red">4</Badge>}
          />
          <CardBody className="p-2">
            <div className="space-y-0.5">
              {todos.map((t, i) => {
                const TodoIcon = t.icon;
                return (
                <Link
                  key={i}
                  href={t.href}
                  className="group flex gap-3 rounded-lg p-3 transition hover:bg-slate-50"
                >
                  <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                    t.tone === "red" ? "bg-red-50 text-up" :
                    t.tone === "amber" ? "bg-amber-50 text-amber-600" :
                    t.tone === "green" ? "bg-emerald-50 text-down" : "bg-brand-50 text-brand-600"
                  }`}>
                    <TodoIcon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-medium text-ink">{t.title}</span>
                    <span className="mt-0.5 block text-[11px] leading-4 text-slate-500">{t.desc}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1 self-center text-[11px] font-medium text-brand-600 opacity-0 transition group-hover:opacity-100">
                    {t.action} <ArrowUpRight className="h-3 w-3" />
                  </span>
                </Link>
                );
              })}
            </div>
          </CardBody>
        </Card>
      </div>

      {/* 最近订单 */}
      <Card className="mt-5">
        <CardHeader
          title="最近订单"
          desc="订单详情引用 product_version_id 与报价快照，历史不可变"
          action={<Link href="/dashboard/orders"><button className="text-xs font-medium text-brand-600 hover:underline">查看全部 →</button></Link>}
        />
        <ResourceState
          status={ordersStatus === "ready" && recentOrders.length === 0 ? "empty" : ordersStatus}
          emptyLabel={DEMO_MODE ? "演示模式：不请求真实订单接口" : "服务端暂无订单"}
          error={ordersError}
          requestId={requestId ?? undefined}
          onRetry={reload}
        >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-surface-line bg-slate-50/70 text-[11px] font-medium text-slate-500">
                <th className="px-5 py-2.5">订单号</th>
                <th className="px-5 py-2.5">客户</th>
                <th className="px-5 py-2.5">商品</th>
                <th className="px-5 py-2.5">金额</th>
                <th className="px-5 py-2.5">状态</th>
                <th className="px-5 py-2.5">创建时间</th>
              </tr>
            </thead>
            <tbody>
              {recentOrders.slice(0, 5).map((o) => (
                <tr key={o.id} className="border-b border-surface-line/70 last:border-0 hover:bg-slate-50/50">
                  <td className="px-5 py-3 font-mono text-[12px] text-brand-700">{o.id}</td>
                  <td className="px-5 py-3 text-ink">{o.customer}</td>
                  <td className="px-5 py-3 text-slate-600">{o.product}</td>
                  <td className="px-5 py-3 font-medium tabular-nums text-ink">{o.amount}</td>
                  <td className="px-5 py-3"><Badge tone={statusTone[o.status] ?? "slate"}>{statusLabel[o.status] ?? o.status}</Badge></td>
                  <td className="px-5 py-3 text-[12px] text-slate-400">{o.created}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </ResourceState>
      </Card>
    </>
  );
}
