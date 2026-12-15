"use client";

import { use } from "react";
import { AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { ResourceState, PermissionDeniedState } from "@/components/ui/ResourceState";
import { ProductForm } from "@/components/domain/ProductForm";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS, endpoint } from "@/lib/api-client";
import { minorToDecimalString } from "@gcos/shared";

type ProductView = {
  id?: string;
  name?: string;
  description?: string | null;
  type?: string;
  amount_minor?: number;
  pricing_currency?: string;
  /** 服务端统一货币合同字段（ProductView）。 */
  currency_exponent?: number | null;
  display_amount?: string | null;
  amount_status?: string | null;
  status?: string;
  updated_at?: string;
};

/** 区分 404 / 权限 / 服务错误，避免把「无权」或「不存在」都显示成同一句失败。 */
function classify(error: string | null): "notfound" | "permission" | "service" {
  const e = (error ?? "").toUpperCase();
  if (e.includes("NOT_FOUND") || e.includes("404")) return "notfound";
  if (
    e.includes("FORBIDDEN") ||
    e.includes("UNAUTHORIZED") ||
    e.includes("PERMISSION") ||
    e.includes("401") ||
    e.includes("403") ||
    e.includes("SESSION")
  ) {
    return "permission";
  }
  return "service";
}

/**
 * 编辑商品：初始值只来自 GET /products/:id（服务端事实），不再读 lib/mock-data。
 * 真实商品不在本租户下 → 显示 404/权限/错误态，绝不静默用示例数据填充。
 * 展示价由 `@gcos/shared` 的 minorToDecimalString 按币种小数位换算，
 * 绝不固定除以 100；服务端金额不可用时 price 留空并明确提示，不伪造 0。
 */
export default function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const detail = useApiDetail<ProductView>(endpoint(API_PATHS.product.products_id_get, { id }));
  const p = detail.data;

  const status = p?.status === "active" ? "published" : p?.status === "draft" ? "draft" : "archived";
  const price = minorToDecimalString(p?.amount_minor, p?.pricing_currency) ?? "";
  const priceUnavailable = Boolean(p) && price === "";

  const kind = classify(detail.error);

  return (
    <>
      <PageHeader
        title="编辑商品"
        desc="修改仅作用于草稿。已发布版本的快照不会被改变，历史订单继续引用其下单时版本。"
        breadcrumb={["商户后台", "商品管理", id, "编辑"]}
      />
      {detail.status === "error" && kind === "permission" ? (
        <PermissionDeniedState
          error={detail.error}
          requestId={detail.requestId ?? undefined}
          onRetry={detail.reload}
          hint="当前会话无权读取该商品（可能不属于当前租户，或商户权限不足）。这里不会用示例商品替代真实数据。"
        />
      ) : (
        <ResourceState
          status={detail.status}
          error={
            detail.status === "error"
              ? kind === "notfound"
                ? `商品不存在或不属于当前租户（${detail.error}）`
                : `服务不可用或返回异常（${detail.error}）`
              : detail.error
          }
          requestId={detail.requestId ?? undefined}
          onRetry={detail.reload}
          emptyLabel="服务端未返回该商品（可能不存在或不属于当前租户）"
        >
          {p && (
            <>
              {priceUnavailable && (
                <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11.5px] leading-6 text-amber-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <span>
                    服务端返回的金额（<code className="font-mono">amount_minor</code> /
                    <code className="font-mono">pricing_currency</code>）无法按该币种小数位换算为展示价，
                    价格已留空。请重新填写价格后保存；这里不会显示伪造的 0。
                  </span>
                </div>
              )}
              <ProductForm
                // 服务端权威数据变化（重新拉取后 updated_at 变化）时重新挂载表单，避免使用过期初值。
                key={p.updated_at ?? p.id ?? id}
                mode="edit"
                onSaved={detail.reload}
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
            </>
          )}
        </ResourceState>
      )}
      <div className="mt-4 flex items-start gap-1.5 rounded-lg bg-slate-50 p-2.5 text-[11px] leading-5 text-slate-500">
        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
        <span>
          初始值来自 GET /products/:id 的真实字段；金额换算由 @gcos/shared 按币种小数位完成，
          提交时以整数最小单位交服务端校验。保存后会重新拉取权威数据，不使用任何示例商品填充。
        </span>
      </div>
    </>
  );
}
