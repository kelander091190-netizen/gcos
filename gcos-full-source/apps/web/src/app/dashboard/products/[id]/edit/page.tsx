"use client";

import { use } from "react";
import { AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ResourceState } from "@/components/ui/ResourceState";
import { ProductForm } from "@/components/domain/ProductForm";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS, endpoint } from "@/lib/api-client";

type ProductView = {
  id?: string;
  name?: string;
  description?: string | null;
  type?: string;
  amount_minor?: number;
  pricing_currency?: string;
  status?: string;
};

/**
 * 编辑商品：初始值只来自 GET /products/:id（服务端事实），不再读 lib/mock-data。
 * 真实商品不在本租户下 → 显示 404/错误态，绝不静默用示例数据填充。
 */
export default function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const detail = useApiDetail<ProductView>(endpoint(API_PATHS.product.products_id_get, { id }));
  const p = detail.data;

  const status = p?.status === "active" ? "published" : p?.status === "draft" ? "draft" : "archived";
  // ProductForm 的 price 是含税展示价（十进制主单位字符串），由整数 minor / 100 换算，
  // 与列表/详情页展示口径一致；提交仍由 ProductForm 以 priceAmount 交给服务端校验。
  const price = typeof p?.amount_minor === "number" ? (p.amount_minor / 100).toFixed(2) : "";

  return (
    <>
      <PageHeader
        title="编辑商品"
        desc="修改仅作用于草稿。已发布版本的快照不会被改变，历史订单继续引用其下单时版本。"
        breadcrumb={["商户后台", "商品管理", id, "编辑"]}
      />
      <ResourceState
        status={detail.status}
        error={detail.error}
        requestId={detail.requestId ?? undefined}
        onRetry={detail.reload}
        emptyLabel="服务端未返回该商品（可能不存在或不属于当前租户）"
      >
        {p && (
          <ProductForm
            mode="edit"
            initial={{
              id: p.id ?? id,
              name: p.name ?? "",
              type: p.type === "service" ? "service" : "digital",
              price,
              currency: p.pricing_currency ?? "USD",
              summary: p.description ?? "",
              status,
            }}
          />
        )}
      </ResourceState>
      <div className="mt-4 flex items-start gap-1.5 rounded-lg bg-slate-50 p-2.5 text-[11px] leading-5 text-slate-500">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
        <span>
          初始值来自 GET /products/:id 的真实字段（整数 minor 换算为展示价，提交仍交服务端校验）。
          服务端返回 404/错误时不使用任何示例商品填充。
        </span>
      </div>
    </>
  );
}
