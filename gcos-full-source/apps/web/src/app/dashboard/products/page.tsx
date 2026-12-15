"use client";

import Link from "next/link";
import { useState } from "react";
import { Search, Plus, Package, PenTool, ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, Badge, Button, Dot } from "@/components/ui/primitives";
import { DataTable, TableRow } from "@/components/ui/DataTable";
import { CapabilityBadge } from "@/components/ui/Capability";
import { ResourceState } from "@/components/ui/ResourceState";
import { formatMoney } from "@/lib/utils";
import { DEMO_MODE } from "@/lib/api-client";
import { useApiList } from "@/lib/use-api-list";

type ProductRow = { id: string; name: string; type: string; price: string; currency: string; status: string; version: string };

export default function ProductsPage() {
  const [q, setQ] = useState("");
  const { rows: realProducts, status: apiStatus, error: productsError, requestId, reload } = useApiList<ProductRow>(
    DEMO_MODE ? null : "/products",
    {
      map: (raw) => {
      const r = raw as Record<string, unknown>;
      return {
        id: String(r.id ?? "—"),
        name: String(r.name ?? "—"),
        type: r.type === "digital" ? "数字商品" : "委托服务",
        // 金额展示统一走 @gcos/shared 货币合同（整数 minor + 币种），不做固定除以 100。
        price: formatMoney(r.amount_minor, String(r.pricing_currency ?? "")),
        currency: String(r.pricing_currency ?? "USD"),
        status: r.status === "active" ? "已发布" : r.status === "draft" ? "草稿" : "已下架",
        version: "—",
      };
      },
    },
  );
  // 演示模式不请求真实接口，也不展示示例商品。
  const list = realProducts.filter((p) => p.name.includes(q));
  const productStatsRows = realProducts;
  return (
    <>
      <PageHeader
        title="商品管理"
        desc="商品编辑采用 Draft 与 Published Version 分离；发布时创建不可变版本号，历史订单不受影响。"
        breadcrumb={["商户后台", "商业", "商品管理"]}
        actions={<Link href="/dashboard/products/new"><Button><Plus className="h-4 w-4" /> 新建商品</Button></Link>}
      />
      <CapabilityBadge cap="SOURCE_EXTRACTED" showRef className="mb-4" />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {[
          { label: "已发布商品", value: DEMO_MODE ? "—" : String(productStatsRows.filter((p) => p.status === "已发布").length), icon: Package, tone: "green" as const },
          { label: "草稿", value: DEMO_MODE ? "—" : String(productStatsRows.filter((p) => p.status === "草稿").length), icon: PenTool, tone: "amber" as const },
          { label: "已下架", value: DEMO_MODE ? "—" : String(productStatsRows.filter((p) => p.status === "已下架").length), icon: Package, tone: "slate" as const },
        ].map((s) => {
          const SIcon = s.icon;
          return (
          <Card key={s.label} className="flex items-center gap-3 p-4">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
              <SIcon className="h-4 w-4" />
            </span>
            <div>
              <div className="text-xl font-semibold text-ink">{s.value}</div>
              <div className="text-[11px] text-slate-500">{s.label}</div>
            </div>
          </Card>
          );
        })}
      </div>

      <Card>
        <div className="flex items-center gap-3 border-b border-surface-line p-4">
          <div className="relative max-w-sm flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索商品…"
              className="h-9 w-full rounded-lg border border-surface-line bg-slate-50 pl-9 pr-3 text-sm focus:border-brand-400 focus:bg-white focus:outline-none"
            />
          </div>
          <span className="text-[11px] text-slate-400">共 {list.length} 个商品</span>
        </div>
        <ResourceState
          status={apiStatus === "ready" && list.length === 0 ? "empty" : apiStatus}
          emptyLabel={DEMO_MODE ? "演示模式：不请求真实商品接口，不展示示例商品" : "服务端暂无商品"}
          error={productsError}
          requestId={requestId ?? undefined}
          onRetry={reload}
        >
        <DataTable
          columns={[
            { key: "name", label: "商品 / 服务" },
            { key: "type", label: "类型" },
            { key: "price", label: "价格" },
            { key: "version", label: "版本" },
            { key: "status", label: "状态" },
            { key: "action", label: "", className: "text-right" },
          ]}
        >
          {list.map((p: ProductRow) => (
            <TableRow key={p.id}>
              <td className="px-5 py-3">
                <div className="font-medium text-ink">{p.name}</div>
                <div className="font-mono text-[10px] text-slate-400">{p.id}</div>
              </td>
              <td className="px-5 py-3"><Badge tone={p.type === "委托服务" ? "blue" : "slate"}>{p.type}</Badge></td>
              <td className="px-5 py-3 font-medium tabular-nums text-ink">{p.price}</td>
              <td className="px-5 py-3 font-mono text-[12px] text-slate-500">{p.version}</td>
              <td className="px-5 py-3">
                <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-700">
                  <Dot tone={p.status === "已发布" ? "green" : p.status === "草稿" ? "amber" : "slate"} />
                  {p.status}
                </span>
              </td>
              <td className="px-5 py-3 text-right">
                <Link
                  href={`/dashboard/products/${p.id}`}
                  className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline"
                >
                  编辑 <ExternalLink className="h-3 w-3" />
                </Link>
              </td>
            </TableRow>
          ))}
        </DataTable>
        </ResourceState>
      </Card>
    </>
  );
}
