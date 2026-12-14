"use client";

import Link from "next/link";
import { use } from "react";
import { Package, Pencil, FileText, History, ExternalLink } from "lucide-react";
import { Card, CardHeader, CardBody, Badge, Button } from "@/components/ui/primitives";
import { DetailScaffold, DetailSection, FieldList } from "@/components/domain/DetailScaffold";
import { ResourceState } from "@/components/ui/ResourceState";
import { ApiTable } from "@/components/domain/ApiTable";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS, endpoint } from "@/lib/api-client";

/** 商品详情：GET /products/:id；关联文件与订单只展示服务端事实，不编造版本时间线。 */
export default function ProductDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const detail = useApiDetail<Record<string, unknown>>(endpoint(API_PATHS.product.products_id_get, { id }));
  const p = detail.data ?? {};
  const text = (key: string) => (p[key] === undefined || p[key] === null || p[key] === "" ? "—" : String(p[key]));

  return (
    <DetailScaffold
      backHref="/dashboard/products"
      backLabel="返回商品列表"
      title={text("name")}
      desc="历史订单绑定下单时的商品版本快照，后续编辑不会改变已成交记录。"
      breadcrumb={["商户后台", "商品管理", id]}
      status={<Badge tone={text("status") === "active" ? "green" : "slate"}>{text("status")}</Badge>}
      main={
        <ResourceState status={detail.status} error={detail.error} requestId={detail.requestId ?? undefined} onRetry={detail.reload} emptyLabel={`未找到商品 ${id}（服务端返回空结果）`}>
          <>
            <DetailSection
              title="概览"
              desc="GET /products/:id · 仅服务端字段"
              action={<Link href="/dashboard/products/new"><Button variant="secondary" size="sm"><Pencil className="h-3.5 w-3.5" /> 新建商品</Button></Link>}
            >
              <div className="flex items-start gap-4 rounded-xl border border-surface-line p-4">
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600"><Package className="h-6 w-6" /></span>
                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold text-ink">{text("name")}</div>
                  <div className="mt-1 text-[11.5px] text-slate-500">{text("type")} · {text("status")}</div>
                </div>
                <div className="text-right">
                  <div className="text-lg font-semibold tabular-nums text-ink">{text("amount_minor")}</div>
                  <div className="text-[10px] text-slate-400">{text("pricing_currency")}</div>
                </div>
              </div>
            </DetailSection>

            <DetailSection title="交付文件" desc="GET /files · 文件扫描状态以服务端为准">
              <ApiTable path="/files" labels={["文件", "用途", "状态", "扫描状态"]} fields={["filename", "purpose", "status", "scan_status"]} />
              <p className="mt-3 text-[11px] text-amber-800">「已确认」仅表示文件已上传确认，不构成病毒安全结论。</p>
            </DetailSection>

            <DetailSection title="相关事实">
              <div className="flex flex-wrap gap-4 text-[12px]">
                <Link href="/dashboard/orders" className="flex items-center gap-2 text-brand-600 hover:underline"><History className="h-3.5 w-3.5" /> 相关订单</Link>
                <Link href="/dashboard/files" className="flex items-center gap-2 text-brand-600 hover:underline"><FileText className="h-3.5 w-3.5" /> 文件管理</Link>
                <Link href="/dashboard/store" className="flex items-center gap-2 text-brand-600 hover:underline"><ExternalLink className="h-3.5 w-3.5" /> 店铺设置</Link>
              </div>
            </DetailSection>
          </>
        </ResourceState>
      }
      aside={
        <Card>
          <CardHeader title="商品事实" />
          <CardBody>
            <FieldList rows={[
              { k: "商品 ID", v: <span className="font-mono text-[11px]">{id}</span> },
              { k: "名称", v: text("name") },
              { k: "类型", v: text("type") },
              { k: "状态", v: text("status") },
              { k: "金额（分）", v: text("amount_minor") },
              { k: "币种", v: text("pricing_currency") },
              { k: "版本", v: text("version") },
            ]} />
          </CardBody>
        </Card>
      }
    />
  );
}
