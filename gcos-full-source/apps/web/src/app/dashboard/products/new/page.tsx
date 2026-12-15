"use client";

import { PageHeader } from "@/components/layout/PageHeader";
import { ResourceState } from "@/components/ui/ResourceState";
import { ProductForm } from "@/components/domain/ProductForm";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS, endpoint } from "@/lib/api-client";

type StoreView = {
  id?: string;
  slug?: string;
  name?: string;
};

/**
 * 新建商品：storeId 必须来自 GET /store/（当前租户店铺事实）。
 * 店铺未创建 / 加载失败时明确阻断并给出真实原因，绝不伪造 storeId 去创建商品。
 */
export default function NewProductPage() {
  const store = useApiDetail<StoreView>(endpoint(API_PATHS.store.store_get));
  const storeId = store.data?.id ?? null;

  return (
    <>
      <PageHeader
        title="新建商品"
        desc="创建数字商品。保存为草稿后可随时继续编辑，发布时生成不可变版本。"
        breadcrumb={["商户后台", "商品管理", "新建商品"]}
      />
      <ResourceState
        status={store.status}
        error={store.error}
        requestId={store.requestId ?? undefined}
        onRetry={store.reload}
        emptyLabel="当前租户尚未创建店铺，无法创建商品。请先在店铺设置中创建店铺。"
      >
        <ProductForm mode="new" storeId={storeId} />
      </ResourceState>
    </>
  );
}
