"use client";

/**
 * 平台总览（Phase36 D-01/D-02 修复）。
 *
 * - 原页面用 lib/mock-data 的 platformMerchants/trustCases 与硬编码 Stat 数字
 *   （148 / $1,284,930 / $64,246 / 5）冒充真实运营数据；现改由真实端点
 *   GET /platform/dashboard 驱动，只显示服务端返回字段。
 * - 原「Trust 案件待分流」与「进入裁决台」指向不存在的 /platform/trust 死链；
 *   现改指真实存在的 /platform/disputes（争议与 T&S）。
 * - 漏斗图等静态示例数据移除；GMV 不得误称 GCOS 营收。
 */
import Link from "next/link";
import {
  Building2, ShoppingBag, Package, ClipboardList, ShieldAlert, ArrowRight, AlertTriangle,
} from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge, Stat } from "@/components/ui/primitives";
import { CapabilityBanner } from "@/components/ui/Capability";
import { ResourceState } from "@/components/ui/ResourceState";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS } from "@/lib/api-client";

type RecentMerchant = { id?: string; name?: string; status?: string; created_at?: string };
type RecentOrder = {
  order_no?: string;
  status?: string;
  product_name_snapshot?: string;
  amount_minor?: string | number;
  pricing_currency?: string;
  created_at?: string;
};
type DashboardData = {
  merchant_total?: number;
  merchant_active?: number;
  merchant_suspended?: number;
  store_total?: number;
  product_published?: number;
  order_total?: number;
  order_mock_paid?: number;
  payment_mode?: string;
  payment_notice?: string;
  recent_merchants?: RecentMerchant[];
  recent_orders?: RecentOrder[];
};

function num(value: number | undefined): string {
  return typeof value === "number" ? String(value) : "未提供";
}

export default function AdminOverview() {
  const dash = useApiDetail<DashboardData>(API_PATHS.platform.platform_dashboard_get);

  return (
    <>
      <PageHeader
        title="平台总览"
        desc="GCOS 平台运营全局视图。所有指标来自 GET /platform/dashboard 服务端返回，前端不参与计算。"
        breadcrumb={["平台后台", "平台总览"]}
        cap="ANALYTICS"
        actions={<Badge tone="amber">实时服务端字段</Badge>}
      />
      <CapabilityBanner cap="ANALYTICS" />

      <ResourceState
        status={dash.status}
        error={dash.error}
        requestId={dash.requestId ?? undefined}
        onRetry={dash.reload}
        emptyLabel="服务端未返回平台总览数据"
      >
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="商户总数" value={num(dash.data?.merchant_total)} hint="tenant 表服务端计数" icon={<Building2 className="h-4 w-4" />} />
          <Stat label="活跃商户" value={num(dash.data?.merchant_active)} hint="status=active（服务端）" icon={<ShieldAlert className="h-4 w-4" />} />
          <Stat label="已发布商品" value={num(dash.data?.product_published)} hint="product status=active（服务端）" icon={<Package className="h-4 w-4" />} />
          <Stat label="订单总数" value={num(dash.data?.order_total)} hint="customer_order 服务端计数" icon={<ClipboardList className="h-4 w-4" />} />
        </div>

        {(dash.data?.payment_notice || dash.data?.payment_mode) && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            <Badge tone="amber">{dash.data?.payment_mode ?? "PAYMENT_MODE 未提供"}</Badge>
            <span>{dash.data?.payment_notice ?? "支付模式由服务端返回"}</span>
          </div>
        )}

        <div className="mt-5 grid gap-5 xl:grid-cols-2">
          <Card>
            <CardHeader
              title="最近商户"
              desc="GET /platform/dashboard · recent_merchants（服务端事实）"
              action={<Link href="/platform/merchants"><button className="text-xs font-medium text-brand-600 hover:underline">查看全部 →</button></Link>}
            />
            <CardBody className="space-y-2">
              {(dash.data?.recent_merchants ?? []).length === 0 ? (
                <div className="text-[12px] text-slate-400">服务端未返回最近商户</div>
              ) : (
                (dash.data?.recent_merchants ?? []).map((m) => (
                  <div key={m.id} className="flex items-center gap-3 rounded-lg border border-surface-line p-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-[11px] font-semibold text-slate-600">
                      {(m.name ?? "?").slice(0, 2)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-ink">{m.name ?? "—"}</span>
                      <span className="block text-[10px] text-slate-400">{m.id ?? "—"}</span>
                    </span>
                    <Badge tone={m.status === "active" ? "green" : m.status === "suspended" ? "red" : "slate"}>
                      {m.status ?? "—"}
                    </Badge>
                  </div>
                ))
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="最近订单"
              desc="GET /platform/dashboard · recent_orders（金额整数 minor + 币种）"
              action={<Link href="/platform/orders"><button className="text-xs font-medium text-brand-600 hover:underline">查看全部 →</button></Link>}
            />
            <CardBody className="space-y-2">
              {(dash.data?.recent_orders ?? []).length === 0 ? (
                <div className="text-[12px] text-slate-400">服务端未返回最近订单</div>
              ) : (
                (dash.data?.recent_orders ?? []).map((o) => (
                  <div key={o.order_no} className="flex items-center gap-3 rounded-lg border border-surface-line p-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-50 text-brand-600"><ShoppingBag className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">{o.product_name_snapshot ?? o.order_no ?? "—"}</span>
                      <span className="block text-[10px] text-slate-400">{o.order_no ?? "—"}</span>
                    </span>
                    <span className="tabular-nums text-[12px] text-slate-600">
                      {o.amount_minor !== undefined ? `${String(o.amount_minor)} ${o.pricing_currency ?? "币种未提供"}` : "金额未提供"}
                    </span>
                    <Badge tone="slate">{o.status ?? "—"}</Badge>
                  </div>
                ))
              )}
            </CardBody>
          </Card>
        </div>

        <Card className="mt-5">
          <CardHeader title="快捷入口" desc="仅指向已存在的真实路由" />
          <CardBody className="flex flex-wrap gap-2">
            {[
              { label: "商户管理", href: "/platform/merchants", icon: Building2 },
              { label: "争议与 T&S", href: "/platform/disputes", icon: AlertTriangle },
              { label: "身份审核", href: "/platform/identity/cases", icon: ShieldAlert },
              { label: "财务对账", href: "/platform/reconciliation", icon: ClipboardList },
            ].map((x) => (
              <Link key={x.label} href={x.href}>
                <button className="inline-flex h-9 items-center gap-2 rounded-lg border border-surface-line bg-white px-3 text-[12px] font-medium text-slate-700 hover:bg-slate-50">
                  <x.icon className="h-3.5 w-3.5" /> {x.label} <ArrowRight className="h-3 w-3" />
                </button>
              </Link>
            ))}
          </CardBody>
        </Card>
      </ResourceState>
    </>
  );
}
